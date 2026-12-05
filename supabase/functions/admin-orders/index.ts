import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import { getServiceClient, requireVerifiedAdmin } from '../_shared/supabaseAdmin.ts';
import { loadLiveCmsProducts } from '../_shared/pricing.ts';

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
    action?: 'list' | 'confirm' | 'reject' | 'list_customers';
    orderId?: string;
    transactionReference?: string;
    note?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const serviceClient = getServiceClient();
  const action = body.action || 'list';

  if (action === 'list') {
    const [{ data: orders, error: ordersErr }, { data: items }, { data: logs }] = await Promise.all([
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
    ]);

    if (ordersErr) {
      return jsonResponse({ error: `Failed to fetch orders: ${ordersErr.message}` }, 500, {}, req);
    }

    return jsonResponse(
      {
        orders: orders || [],
        items: items || [],
        auditLogs: logs || [],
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

  if (action !== 'confirm' && action !== 'reject') {
    return jsonResponse({ error: 'Unsupported admin action.' }, 400, {}, req);
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) {
    return jsonResponse({ error: 'orderId is required.' }, 400, {}, req);
  }

  const adminActor = adminAuth.user.email || adminAuth.user.id;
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
