import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { loadLiveCmsProducts } from './pricing.ts';

function generateLicenseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const part1 = Array.from(bytes.slice(0, 4), (b) => chars[b % chars.length]).join('');
  const part2 = Array.from(bytes.slice(4, 8), (b) => chars[b % chars.length]).join('');
  return `AX-${part1}-${part2}`;
}

export interface FulfillOrderInput {
  orderId: string;
  actorType: 'admin' | 'system';
  actorId: string;
  transactionReference?: string | null;
  details?: Record<string, unknown>;
}

export async function fulfillPaidOrder(
  serviceClient: SupabaseClient,
  input: FulfillOrderInput,
): Promise<{ alreadyPaid: boolean; unlockedCount: number }> {
  const { data: order, error: orderErr } = await serviceClient
    .from('orders')
    .select('id, customer_id, payment_status, paid_at, provider_transaction_id')
    .eq('id', input.orderId)
    .single();

  if (orderErr || !order) {
    throw new Error(`Order ${input.orderId} not found for fulfillment.`);
  }

  const nowIso = new Date().toISOString();
  const alreadyPaid = order.payment_status === 'paid';

  if (!alreadyPaid) {
    if (order.payment_status !== 'pending') {
      throw new Error(
        `Order ${order.id} has status "${order.payment_status}" and cannot be confirmed without an explicit recovery flow.`,
      );
    }
    const updatePatch: Record<string, unknown> = {
      payment_status: 'paid',
      paid_at: order.paid_at || nowIso,
    };
    if (input.transactionReference && !order.provider_transaction_id) {
      updatePatch.provider_transaction_id = input.transactionReference;
    }

    const { data: updatedRow, error: updErr } = await serviceClient
      .from('orders')
      .update(updatePatch)
      .eq('id', order.id)
      .eq('payment_status', 'pending')
      .select('id')
      .maybeSingle();

    if (updErr) {
      throw new Error(`Failed to mark order ${order.id} paid: ${updErr.message}`);
    }
    if (!updatedRow) {
      throw new Error(`Order ${order.id} status changed concurrently.`);
    }
  }

  // Fetch order items to unlock purchased editions in customer_library idempotently
  const { data: orderItems, error: itemsErr } = await serviceClient
    .from('order_items')
    .select('product_id, product_title')
    .eq('order_id', order.id);

  if (itemsErr) {
    throw new Error(`Failed to load items for order ${order.id}: ${itemsErr.message}`);
  }

  let catalogMap = new Map<string, { categoryLabel: string; shortFormat: string; version: string }>();
  try {
    const products = await loadLiveCmsProducts(serviceClient);
    for (const p of products) {
      catalogMap.set(p.id, {
        categoryLabel: p.categoryLabel || p.category || 'Edition',
        shortFormat: p.shortFormat || 'Digital',
        version: p.version || 'v1.0',
      });
    }
  } catch {
    // Non-fatal: fallback to item defaults if catalog lookup fails during fulfillment
  }

  let unlockedCount = 0;
  for (const item of orderItems || []) {
    const meta = catalogMap.get(item.product_id);
    const { error: libErr } = await serviceClient
      .from('customer_library')
      .upsert(
        {
          customer_id: order.customer_id,
          order_id: order.id,
          product_id: item.product_id,
          title: item.product_title,
          category_label: meta?.categoryLabel || 'Digital Edition',
          short_format: meta?.shortFormat || 'Digital',
          version: meta?.version || 'v1.0',
          license_key: generateLicenseKey(),
          unlocked_at: nowIso,
        },
        { onConflict: 'order_id,product_id', ignoreDuplicates: true },
      );

    if (libErr) {
      throw new Error(`Failed to unlock product ${item.product_id} for order ${order.id}: ${libErr.message}`);
    }
    unlockedCount += 1;
  }

  await serviceClient.from('order_audit_logs').insert({
    order_id: order.id,
    actor_type: input.actorType,
    actor_id: input.actorId,
    action: alreadyPaid ? 'duplicate_paid_confirmation_ignored' : 'payment_confirmed_unlocked',
    previous_status: order.payment_status,
    new_status: 'paid',
    details: {
      transaction_reference: input.transactionReference || order.provider_transaction_id || null,
      unlocked_items: unlockedCount,
      ...(input.details || {}),
    },
  });

  return { alreadyPaid, unlockedCount };
}
