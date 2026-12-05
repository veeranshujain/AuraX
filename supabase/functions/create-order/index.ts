import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import { getServiceClient, requireAuthenticatedUser } from '../_shared/supabaseAdmin.ts';
import {
  computeAuthoritativeOrderPricing,
  loadLiveCmsProducts,
  resolveSafePaymentUrl,
  type RequestedCartItem,
} from '../_shared/pricing.ts';

function generateOrderId(): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  const rnd = String(((bytes[0] << 8) | bytes[1]) % 9000 + 1000);
  return `ORD-${ts}${rnd}`;
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  const auth = await requireAuthenticatedUser(req);
  if ('error' in auth) {
    return jsonResponse({ error: auth.error }, auth.status, {}, req);
  }

  let body: {
    items?: RequestedCartItem[];
    customerName?: string;
    customerEmail?: string;
    idempotencyKey?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const customerName =
    typeof body.customerName === 'string' && body.customerName.trim().length >= 2
      ? body.customerName.trim()
      : (auth.user.user_metadata?.full_name as string | undefined)?.trim() ||
        auth.user.email?.split('@')[0] ||
        'AuraX Customer';

  const customerEmail =
    typeof body.customerEmail === 'string' && body.customerEmail.includes('@')
      ? body.customerEmail.trim()
      : auth.user.email || '';

  if (!customerEmail || !customerEmail.includes('@')) {
    return jsonResponse({ error: 'A valid customer email is required for checkout.' }, 400, {}, req);
  }

  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(body.idempotencyKey.trim())
      ? body.idempotencyKey.trim()
      : null;

  try {
    const serviceClient = getServiceClient();

    if (idempotencyKey) {
      const { data: matchingAudits } = await serviceClient
        .from('order_audit_logs')
        .select('order_id')
        .eq('actor_type', 'customer')
        .contains('details', { idempotency_key: idempotencyKey })
        .order('created_at', { ascending: false })
        .limit(10);

      const candidateOrderIds = Array.from(
        new Set(
          (matchingAudits || [])
            .map((row) => row.order_id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0),
        ),
      );

      if (candidateOrderIds.length > 0) {
        const { data: existingOrder } = await serviceClient
          .from('orders')
          .select('*')
          .in('id', candidateOrderIds)
          .eq('customer_id', auth.user.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (existingOrder) {
          const { data: existingItems } = await serviceClient
            .from('order_items')
            .select('*')
            .eq('order_id', existingOrder.id);

          let paymentUrl: string | null = null;
          let paymentUrlError: string | null = null;
          if (existingOrder.payment_status === 'pending') {
            try {
              const cmsProducts = await loadLiveCmsProducts(serviceClient);
              const prod = cmsProducts.find((p) => p.id === existingOrder.product_id);
              const resolved = resolveSafePaymentUrl(prod?.toropayPaymentLink);
              paymentUrl = resolved.paymentUrl;
              paymentUrlError = resolved.paymentUrlError;
            } catch {
              paymentUrl = null;
              paymentUrlError =
                'Payment link status could not be verified right now. Your order remains saved as Pending and has not been paid.';
            }
          } else if (existingOrder.payment_status !== 'paid') {
            paymentUrlError = `This order is currently "${existingOrder.payment_status}" and is not awaiting payment.`;
          }

          return jsonResponse(
            {
              ok: true,
              idempotent: true,
              order: existingOrder,
              items: existingItems || [],
              paymentUrl,
              paymentUrlError,
            },
            200,
            {},
            req,
          );
        }
      }
    }

    const cmsProducts = await loadLiveCmsProducts(serviceClient);
    const pricing = computeAuthoritativeOrderPricing(cmsProducts, body.items || []);

    // Best-effort ensure customer_profiles row exists (without inventing historical login timestamps)
    try {
      await serviceClient
        .from('customer_profiles')
        .upsert(
          {
            user_id: auth.user.id,
            email: customerEmail.toLowerCase(),
            full_name: customerName,
            status: auth.user.email_confirmed_at ? 'active' : 'pending_confirmation',
            registered_at: auth.user.created_at || new Date().toISOString(),
          },
          { onConflict: 'user_id', ignoreDuplicates: true },
        );
    } catch {
      // Non-fatal if migration hasn't run yet
    }

    const orderId = generateOrderId();

    const { data: insertedOrder, error: insertOrderErr } = await serviceClient
      .from('orders')
      .insert({
        id: orderId,
        customer_id: auth.user.id,
        customer_name: customerName,
        customer_email: customerEmail,
        product_id: pricing.primaryProductId,
        product_title: pricing.primaryProductTitle,
        quantity: pricing.totalQuantity,
        original_price: pricing.originalPriceInr,
        discount: pricing.discountInr,
        final_amount: pricing.finalAmountInr,
        currency: pricing.currency,
        payment_provider: pricing.paymentUrl ? 'toropay' : 'manual',
        payment_mode: 'test',
        checkout_url: pricing.paymentUrl,
        payment_status: 'pending',
      })
      .select('*')
      .single();

    if (insertOrderErr || !insertedOrder) {
      return jsonResponse(
        { ok: false, error: `Failed to save order: ${insertOrderErr?.message || 'Unknown error'}` },
        500,
        {},
        req,
      );
    }

    const { data: insertedItems, error: itemsErr } = await serviceClient
      .from('order_items')
      .insert(
        pricing.items.map((item) => ({
          order_id: orderId,
          product_id: item.productId,
          product_title: item.productTitle,
          quantity: item.quantity,
          original_unit_price: item.originalUnitPriceInr,
          discount_percent: item.discountPercent,
          final_unit_price: item.finalUnitPriceInr,
          line_total: item.lineTotalInr,
        })),
      )
      .select('*');

    if (itemsErr || !insertedItems || insertedItems.length !== pricing.items.length) {
      await serviceClient.from('order_items').delete().eq('order_id', orderId);
      await serviceClient.from('orders').delete().eq('id', orderId);
      return jsonResponse(
        {
          ok: false,
          error: `Failed to save order line items: ${itemsErr?.message || 'Incomplete item write.'}`,
        },
        500,
        {},
        req,
      );
    }

    const { error: auditErr } = await serviceClient.from('order_audit_logs').insert({
      order_id: orderId,
      actor_type: 'customer',
      actor_id: auth.user.email || auth.user.id,
      action: 'order_created_pending_confirmation',
      previous_status: null,
      new_status: 'pending',
      details: {
        customer_id: auth.user.id,
        idempotency_key: idempotencyKey,
        original_price_inr: pricing.originalPriceInr,
        discount_inr: pricing.discountInr,
        final_amount_inr: pricing.finalAmountInr,
        item_count: pricing.items.length,
        has_payment_link: Boolean(pricing.paymentUrl),
        payment_url_error: pricing.paymentUrlError,
      },
    });

    if (auditErr) {
      await serviceClient.from('order_items').delete().eq('order_id', orderId);
      await serviceClient.from('orders').delete().eq('id', orderId);
      return jsonResponse(
        { ok: false, error: `Failed to record order audit log: ${auditErr.message}` },
        500,
        {},
        req,
      );
    }

    return jsonResponse(
      {
        ok: true,
        order: insertedOrder,
        items: insertedItems,
        paymentUrl: pricing.paymentUrl,
        paymentUrlError: pricing.paymentUrlError,
      },
      200,
      {},
      req,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected checkout error.';
    return jsonResponse({ ok: false, error: message }, 400, {}, req);
  }
});
