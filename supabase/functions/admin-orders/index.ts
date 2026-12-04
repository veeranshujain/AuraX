import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import { getServiceClient, requireVerifiedAdmin } from '../_shared/supabaseAdmin.ts';
import { fulfillPaidOrder } from '../_shared/fulfillment.ts';

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const adminAuth = await requireVerifiedAdmin(req);
  if ('error' in adminAuth) {
    return jsonResponse({ error: adminAuth.error }, adminAuth.status);
  }

  let body: {
    action?: 'list' | 'confirm' | 'reject';
    orderId?: string;
    transactionReference?: string;
    note?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const serviceClient = getServiceClient();
  const action = body.action || 'list';

  if (action === 'list') {
    const [{ data: orders, error: ordersErr }, { data: items }, { data: logs }] = await Promise.all([
      serviceClient
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(250),
      serviceClient
        .from('order_items')
        .select('*')
        .order('created_at', { ascending: true }),
      serviceClient
        .from('order_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    if (ordersErr) {
      return jsonResponse({ error: `Failed to fetch orders: ${ordersErr.message}` }, 500);
    }

    return jsonResponse({
      orders: orders || [],
      items: items || [],
      auditLogs: logs || [],
    });
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) {
    return jsonResponse({ error: 'orderId is required.' }, 400);
  }

  const { data: order, error: fetchErr } = await serviceClient
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (fetchErr || !order) {
    return jsonResponse({ error: 'Order not found.' }, 404);
  }

  if (order.payment_status === 'paid') {
    return jsonResponse(
      { error: 'This order is already confirmed as Paid and cannot be modified.' },
      409,
    );
  }

  const adminActor = adminAuth.user.email || adminAuth.user.id;
  const txRef =
    typeof body.transactionReference === 'string' && body.transactionReference.trim()
      ? body.transactionReference.trim()
      : order.provider_transaction_id;

  if (action === 'confirm') {
    await fulfillPaidOrder(serviceClient, {
      orderId: order.id,
      actorType: 'admin',
      actorId: adminActor,
      transactionReference: txRef,
      details: {
        manual_confirmation: true,
        note: body.note || null,
      },
    });
  } else if (action === 'reject') {
    const { error: updErr } = await serviceClient
      .from('orders')
      .update({
        payment_status: 'rejected',
        ...(txRef ? { provider_transaction_id: txRef } : {}),
      })
      .eq('id', order.id);

    if (updErr) {
      return jsonResponse({ error: `Failed to reject order: ${updErr.message}` }, 500);
    }

    await serviceClient.from('order_audit_logs').insert({
      order_id: order.id,
      actor_type: 'admin',
      actor_id: adminActor,
      action: 'admin_rejected_payment',
      previous_status: order.payment_status,
      new_status: 'rejected',
      details: {
        manual_rejection: true,
        transaction_reference: txRef || null,
        note: body.note || null,
      },
    });
  } else {
    return jsonResponse({ error: 'Unsupported admin action.' }, 400);
  }

  const { data: updatedOrder } = await serviceClient
    .from('orders')
    .select('*')
    .eq('id', order.id)
    .single();

  return jsonResponse({
    ok: true,
    order: updatedOrder,
  });
});
