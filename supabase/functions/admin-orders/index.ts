import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import { getServiceClient, requireVerifiedAdmin } from '../_shared/supabaseAdmin.ts';
import { loadLiveCmsProducts } from '../_shared/pricing.ts';

type AdminAction =
  | 'list'
  | 'confirm'
  | 'reject'
  | 'list_customers'
  | 'list_coupons'
  | 'upsert_coupon'
  | 'delete_coupon'
  | 'update_cashback_status'
  | 'list_messages'
  | 'send_message'
  | 'update_message'
  | 'delete_message';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUPON_CODE_RE = /^[A-Z0-9_-]{2,32}$/;

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  const adminAuth = await requireVerifiedAdmin(req);
  if ('error' in adminAuth) {
    return jsonResponse({ error: adminAuth.error }, adminAuth.status, {}, req);
  }

  let body: {
    action?: AdminAction;
    orderId?: string;
    transactionReference?: string;
    note?: string;
    // Coupon fields
    couponId?: string;
    code?: string;
    cashbackPercent?: number;
    maxRedemptions?: number;
    minPurchaseInr?: number;
    expiresAt?: string | null;
    onePerCustomer?: boolean;
    enabled?: boolean;
    description?: string | null;
    // Cashback status update
    cashbackStatus?: 'pending' | 'processing' | 'completed' | 'cancelled';
    payoutReference?: string | null;
    adminNote?: string | null;
    // Customer message fields
    messageId?: string;
    recipientUserId?: string;
    subject?: string;
    body?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const serviceClient = getServiceClient();
  const action = body.action || 'list';
  const adminActor = adminAuth.user.email || adminAuth.user.id;

  if (action === 'list') {
    const [
      { data: orders, error: ordersErr },
      { data: items },
      { data: logs },
      { data: redemptions },
      { data: coupons },
    ] = await Promise.all([
      serviceClient
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000),
      serviceClient
        .from('order_items')
        .select('*')
        .order('created_at', { ascending: true }),
      serviceClient
        .from('order_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000),
      serviceClient
        .from('order_cashback_redemptions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000),
      serviceClient
        .from('cashback_coupons')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    if (ordersErr) {
      return jsonResponse({ error: `Failed to fetch orders: ${ordersErr.message}` }, 500, {}, req);
    }

    return jsonResponse(
      {
        orders: orders || [],
        items: items || [],
        auditLogs: logs || [],
        redemptions: redemptions || [],
        coupons: coupons || [],
      },
      200,
      {},
      req,
    );
  }

  if (action === 'list_customers') {
    const allUsers: Array<{
      id: string;
      email?: string;
      user_metadata?: Record<string, unknown>;
      email_confirmed_at?: string;
      confirmed_at?: string;
      last_sign_in_at?: string;
      created_at: string;
    }> = [];
    const perPage = 500;
    for (let page = 1; page <= 20; page += 1) {
      const { data: usersPage, error: usersErr } = await serviceClient.auth.admin.listUsers({
        page,
        perPage,
      });
      if (usersErr) {
        return jsonResponse({ error: `Failed to fetch customer accounts: ${usersErr.message}` }, 500, {}, req);
      }
      const batch = usersPage?.users || [];
      allUsers.push(...batch);
      if (batch.length < perPage) break;
    }

    const [{ data: profileRows }, { data: orderRows }] = await Promise.all([
      serviceClient.from('customer_profiles').select('*'),
      serviceClient.from('orders').select('customer_id, payment_status').limit(5000),
    ]);

    const profileMap = new Map<
      string,
      {
        full_name?: string;
        status?: string;
        registered_at?: string;
        last_login_at?: string | null;
        login_count?: number;
      }
    >();
    for (const p of profileRows || []) {
      if (p && typeof p.user_id === 'string') {
        profileMap.set(p.user_id, p);
      }
    }

    const orderCountMap = new Map<string, { total: number; paid: number }>();
    for (const o of orderRows || []) {
      if (o && typeof o.customer_id === 'string') {
        const cur = orderCountMap.get(o.customer_id) || { total: 0, paid: 0 };
        cur.total += 1;
        if (o.payment_status === 'paid') cur.paid += 1;
        orderCountMap.set(o.customer_id, cur);
      }
    }

    const customers = allUsers
      .map((u) => {
        const profile = profileMap.get(u.id);
        const counts = orderCountMap.get(u.id) || { total: 0, paid: 0 };
        const email = u.email || '';
        const metaName =
          (typeof u.user_metadata?.full_name === 'string' && u.user_metadata.full_name.trim()) ||
          (typeof u.user_metadata?.name === 'string' && u.user_metadata.name.trim()) ||
          '';
        const status =
          profile?.status ||
          (u.email_confirmed_at || u.confirmed_at ? 'active' : 'pending_confirmation');
        const realLastLogin = profile?.last_login_at || u.last_sign_in_at || null;
        return {
          userId: u.id,
          email,
          name: profile?.full_name?.trim() || metaName || email.split('@')[0] || 'Customer',
          registeredAt: profile?.registered_at || u.created_at,
          status,
          lastLoginAt: realLastLogin,
          loginCount: typeof profile?.login_count === 'number' ? profile.login_count : realLastLogin ? 1 : 0,
          ordersCount: counts.total,
          paidOrdersCount: counts.paid,
        };
      })
      .sort((a, b) => new Date(b.registeredAt).getTime() - new Date(a.registeredAt).getTime());

    return jsonResponse({ ok: true, customers }, 200, {}, req);
  }

  if (action === 'list_coupons') {
    const [{ data: coupons, error: couponErr }, { data: redemptions, error: redErr }] = await Promise.all([
      serviceClient
        .from('cashback_coupons')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
      serviceClient
        .from('order_cashback_redemptions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000),
    ]);
    if (couponErr || redErr) {
      return jsonResponse(
        { error: `Failed to fetch coupons: ${couponErr?.message || redErr?.message}` },
        500,
        {},
        req,
      );
    }
    return jsonResponse({ ok: true, coupons: coupons || [], redemptions: redemptions || [] }, 200, {}, req);
  }

  if (action === 'upsert_coupon') {
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!COUPON_CODE_RE.test(code)) {
      return jsonResponse(
        { error: 'Coupon code must be 2–32 characters (letters, numbers, hyphen, or underscore).' },
        400,
        {},
        req,
      );
    }
    const cashbackPercent = Number(body.cashbackPercent);
    if (!Number.isFinite(cashbackPercent) || cashbackPercent <= 0 || cashbackPercent > 100) {
      return jsonResponse({ error: 'Cashback percentage must be greater than 0 and at most 100.' }, 400, {}, req);
    }
    const maxRedemptions = Number(body.maxRedemptions);
    if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 1000000) {
      return jsonResponse({ error: 'Maximum redemptions must be a positive integer.' }, 400, {}, req);
    }
    const minPurchaseInr = Number(body.minPurchaseInr ?? 0);
    if (!Number.isFinite(minPurchaseInr) || minPurchaseInr < 0) {
      return jsonResponse({ error: 'Minimum purchase amount cannot be negative.' }, 400, {}, req);
    }
    let expiresAt: string | null = null;
    if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
      const parsed = new Date(body.expiresAt.trim());
      if (Number.isNaN(parsed.getTime())) {
        return jsonResponse({ error: 'Invalid coupon expiry date.' }, 400, {}, req);
      }
      expiresAt = parsed.toISOString();
    }

    const onePerCustomer = body.onePerCustomer !== false;
    const enabled = body.enabled !== false;
    const description =
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 300)
        : null;

    if (body.couponId && UUID_RE.test(body.couponId.trim())) {
      const couponId = body.couponId.trim();
      const { data: existing } = await serviceClient
        .from('cashback_coupons')
        .select('*')
        .eq('id', couponId)
        .maybeSingle();

      if (!existing) {
        return jsonResponse({ error: 'Coupon not found.' }, 404, {}, req);
      }
      if (maxRedemptions < Number(existing.successful_redemptions || 0)) {
        return jsonResponse(
          {
            error: `Max redemptions cannot be less than successful redemptions (${existing.successful_redemptions}).`,
          },
          400,
          {},
          req,
        );
      }

      const { data: updated, error: updateErr } = await serviceClient
        .from('cashback_coupons')
        .update({
          code,
          cashback_percent: Math.round(cashbackPercent * 100) / 100,
          max_redemptions: maxRedemptions,
          min_purchase_inr: Math.round(minPurchaseInr * 100) / 100,
          expires_at: expiresAt,
          one_per_customer: onePerCustomer,
          enabled,
          description,
        })
        .eq('id', couponId)
        .select('*')
        .single();

      if (updateErr) {
        return jsonResponse({ error: `Failed to update coupon: ${updateErr.message}` }, 400, {}, req);
      }
      return jsonResponse({ ok: true, coupon: updated }, 200, {}, req);
    }

    const { data: created, error: createErr } = await serviceClient
      .from('cashback_coupons')
      .insert({
        code,
        cashback_percent: Math.round(cashbackPercent * 100) / 100,
        max_redemptions: maxRedemptions,
        min_purchase_inr: Math.round(minPurchaseInr * 100) / 100,
        expires_at: expiresAt,
        one_per_customer: onePerCustomer,
        enabled,
        description,
      })
      .select('*')
      .single();

    if (createErr) {
      return jsonResponse({ error: `Failed to create coupon: ${createErr.message}` }, 400, {}, req);
    }
    return jsonResponse({ ok: true, coupon: created }, 200, {}, req);
  }

  if (action === 'delete_coupon') {
    const couponId = typeof body.couponId === 'string' ? body.couponId.trim() : '';
    if (!UUID_RE.test(couponId)) {
      return jsonResponse({ error: 'Valid couponId is required.' }, 400, {}, req);
    }
    const { count } = await serviceClient
      .from('order_cashback_redemptions')
      .select('id', { count: 'exact', head: true })
      .eq('coupon_id', couponId);

    if ((count ?? 0) > 0) {
      return jsonResponse(
        {
          error:
            'This coupon has linked order redemptions and cannot be deleted. Disable it instead so audit records stay intact.',
        },
        409,
        {},
        req,
      );
    }

    const { error: delErr } = await serviceClient.from('cashback_coupons').delete().eq('id', couponId);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete coupon: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedId: couponId }, 200, {}, req);
  }

  if (action === 'update_cashback_status') {
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const nextStatus = body.cashbackStatus;
    if (!orderId || !nextStatus || !['pending', 'processing', 'completed', 'cancelled'].includes(nextStatus)) {
      return jsonResponse({ error: 'Valid orderId and cashbackStatus are required.' }, 400, {}, req);
    }

    const [{ data: order }, { data: existingRedemption }] = await Promise.all([
      serviceClient.from('orders').select('id, payment_status').eq('id', orderId).maybeSingle(),
      serviceClient
        .from('order_cashback_redemptions')
        .select('*')
        .eq('order_id', orderId)
        .maybeSingle(),
    ]);

    if (!order || !existingRedemption) {
      return jsonResponse({ error: 'Cashback redemption record not found for this order.' }, 404, {}, req);
    }

    if ((nextStatus === 'processing' || nextStatus === 'completed') && order.payment_status !== 'paid') {
      return jsonResponse(
        { error: 'Confirm order payment as Paid before processing or completing cashback payout.' },
        409,
        {},
        req,
      );
    }

    const payoutRef =
      typeof body.payoutReference === 'string' && body.payoutReference.trim()
        ? body.payoutReference.trim().slice(0, 160)
        : null;
    const adminNote =
      typeof body.adminNote === 'string' && body.adminNote.trim()
        ? body.adminNote.trim().slice(0, 500)
        : null;

    const { data: updated, error: updateErr } = await serviceClient
      .from('order_cashback_redemptions')
      .update({
        cashback_status: nextStatus,
        payout_reference: payoutRef,
        admin_note: adminNote,
        processed_at:
          nextStatus === 'completed' || nextStatus === 'cancelled'
            ? new Date().toISOString()
            : existingRedemption.processed_at,
      })
      .eq('id', existingRedemption.id)
      .select('*')
      .single();

    if (updateErr) {
      return jsonResponse({ error: `Failed to update cashback status: ${updateErr.message}` }, 500, {}, req);
    }

    await serviceClient.from('order_audit_logs').insert({
      order_id: orderId,
      actor_type: 'admin',
      actor_id: adminActor,
      action: 'admin_updated_cashback_status',
      previous_status: existingRedemption.cashback_status,
      new_status: nextStatus,
      details: {
        coupon_code: existingRedemption.coupon_code,
        cashback_amount_inr: existingRedemption.cashback_amount_inr,
        payout_reference: payoutRef,
        admin_note: adminNote,
      },
    });

    return jsonResponse({ ok: true, redemption: updated }, 200, {}, req);
  }

  if (action === 'list_messages') {
    const { data: messages, error: msgErr } = await serviceClient
      .from('customer_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (msgErr) {
      return jsonResponse({ error: `Failed to fetch customer messages: ${msgErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, messages: messages || [] }, 200, {}, req);
  }

  if (action === 'send_message') {
    const recipientUserId = typeof body.recipientUserId === 'string' ? body.recipientUserId.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const msgBody = typeof body.body === 'string' ? body.body.trim() : '';

    if (!UUID_RE.test(recipientUserId)) {
      return jsonResponse({ error: 'Please select a valid customer recipient.' }, 400, {}, req);
    }
    if (!subject || subject.length > 200) {
      return jsonResponse({ error: 'Message subject must be 1–200 characters.' }, 400, {}, req);
    }
    if (!msgBody || msgBody.length > 5000) {
      return jsonResponse({ error: 'Message body must be 1–5000 characters.' }, 400, {}, req);
    }

    const { data: userLookup, error: userErr } = await serviceClient.auth.admin.getUserById(recipientUserId);
    if (userErr || !userLookup?.user) {
      return jsonResponse({ error: 'Recipient customer account was not found.' }, 404, {}, req);
    }

    const { data: inserted, error: insertErr } = await serviceClient
      .from('customer_messages')
      .insert({
        recipient_user_id: recipientUserId,
        sender_admin_id: adminActor,
        subject,
        body: msgBody,
      })
      .select('*')
      .single();

    if (insertErr) {
      return jsonResponse({ error: `Failed to send message: ${insertErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, message: inserted }, 200, {}, req);
  }

  if (action === 'update_message') {
    const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const msgBody = typeof body.body === 'string' ? body.body.trim() : '';

    if (!UUID_RE.test(messageId)) {
      return jsonResponse({ error: 'Valid messageId is required.' }, 400, {}, req);
    }
    if (!subject || subject.length > 200 || !msgBody || msgBody.length > 5000) {
      return jsonResponse({ error: 'Valid subject and message body are required.' }, 400, {}, req);
    }

    const { data: updated, error: updateErr } = await serviceClient
      .from('customer_messages')
      .update({ subject, body: msgBody })
      .eq('id', messageId)
      .select('*')
      .single();

    if (updateErr) {
      return jsonResponse({ error: `Failed to update message: ${updateErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, message: updated }, 200, {}, req);
  }

  if (action === 'delete_message') {
    const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : '';
    if (!UUID_RE.test(messageId)) {
      return jsonResponse({ error: 'Valid messageId is required.' }, 400, {}, req);
    }
    const { error: delErr } = await serviceClient.from('customer_messages').delete().eq('id', messageId);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete message: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedId: messageId }, 200, {}, req);
  }

  if (action !== 'confirm' && action !== 'reject') {
    return jsonResponse({ error: 'Unsupported admin action.' }, 400, {}, req);
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) {
    return jsonResponse({ error: 'orderId is required.' }, 400, {}, req);
  }

  const rawTxRef = typeof body.transactionReference === 'string' ? body.transactionReference.trim() : '';
  if (rawTxRef.length > 160) {
    return jsonResponse({ error: 'Transaction reference must be 160 characters or fewer.' }, 400, {}, req);
  }
  const txRef = rawTxRef || null;

  const rawNote = typeof body.note === 'string' ? body.note.trim() : '';
  if (rawNote.length > 1000) {
    return jsonResponse({ error: 'Admin verification note must be 1000 characters or fewer.' }, 400, {}, req);
  }
  const cleanNote = rawNote || null;

  const catalogMeta: Record<string, { categoryLabel: string; shortFormat: string; version: string }> = {};
  if (action === 'confirm') {
    try {
      const products = await loadLiveCmsProducts(serviceClient);
      for (const p of products) {
        catalogMeta[p.id] = {
          categoryLabel: p.categoryLabel || p.category || 'Edition',
          shortFormat: p.shortFormat || 'Digital',
          version: p.version || 'v1.0',
        };
      }
    } catch {
      // Fallback to SQL defaults if catalog metadata lookup fails
    }
  }

  const { data: decision, error: rpcErr } = await serviceClient.rpc(
    'aurax_admin_decide_order_payment',
    {
      p_order_id: orderId,
      p_action: action,
      p_actor_id: adminActor,
      p_transaction_reference: txRef,
      p_note: cleanNote,
      p_catalog_meta: catalogMeta,
    },
  );

  if (rpcErr) {
    return jsonResponse(
      {
        error: `Transactional order update failed: ${rpcErr.message}`,
      },
      500,
      {},
      req,
    );
  }

  const resObj = (decision || {}) as {
    ok?: boolean;
    status?: number;
    code?: string;
    error?: string;
    order?: Record<string, unknown>;
    unlocked_count?: number;
  };

  if (!resObj.ok) {
    return jsonResponse(
      {
        ok: false,
        code: resObj.code || 'ORDER_STATUS_CONFLICT',
        error: resObj.error || 'Order could not be updated due to a status conflict.',
      },
      typeof resObj.status === 'number' ? resObj.status : 409,
      {},
      req,
    );
  }

  return jsonResponse(
    {
      ok: true,
      order: resObj.order,
      unlockedCount: resObj.unlocked_count ?? 0,
    },
    200,
    {},
    req,
  );
});
