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
  | 'delete_message'
  | 'list_product_reviews'
  | 'save_product_review'
  | 'delete_product_review'
  | 'reorder_product_reviews'
  | 'save_review_settings'
  | 'set_customer_review_unlock'
  | 'list_support_requests'
  | 'reply_support_request'
  | 'update_support_status';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCT_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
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
    // Admin Review Management & Per-Customer Unlock fields
    productId?: string;
    reviewId?: string;
    id?: string;
    author?: string;
    rating?: number;
    comment?: string;
    createdAt?: string;
    sortOrder?: number;
    orderedIds?: string[];
    visibleReviewCount?: number | null;
    displayReviewCount?: number | null;
    displayRating?: number | null;
    customerId?: string;
    unlocked?: boolean;
    // Admin Support Inbox fields
    requestId?: string;
    adminReply?: string;
    supportStatus?: 'open' | 'in_progress' | 'resolved';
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
        redemptions: (redemptions || []).map((r) => ({ ...r, upi_id: 'TEST-ONLY' })),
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

  if (action === 'list_product_reviews') {
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (productId && !PRODUCT_ID_RE.test(productId)) {
      return jsonResponse({ error: 'Invalid productId.' }, 400, {}, req);
    }

    let reviewsQuery = serviceClient
      .from('product_reviews')
      .select('id, product_id, customer_id, author, rating, comment, is_admin_curated, sort_order, created_at, updated_at')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(2000);

    let settingsQuery = serviceClient.from('product_review_settings').select('*').limit(1000);
    let unlocksQuery = serviceClient
      .from('customer_review_unlocks')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(2000);

    if (productId) {
      reviewsQuery = reviewsQuery.eq('product_id', productId);
      settingsQuery = settingsQuery.eq('product_id', productId);
      unlocksQuery = unlocksQuery.eq('product_id', productId);
    }

    const [
      { data: reviews, error: revErr },
      { data: settings, error: setErr },
      { data: unlocks, error: unlErr },
    ] = await Promise.all([reviewsQuery, settingsQuery, unlocksQuery]);

    if (revErr || setErr || unlErr) {
      return jsonResponse(
        { error: `Failed to fetch reviews workspace: ${revErr?.message || setErr?.message || unlErr?.message}` },
        500,
        {},
        req,
      );
    }

    return jsonResponse(
      {
        ok: true,
        reviews: reviews || [],
        settings: settings || [],
        unlocks: unlocks || [],
      },
      200,
      {},
      req,
    );
  }

  if (action === 'save_product_review') {
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const author = typeof body.author === 'string' ? body.author.trim() : '';
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    const rating = Math.round(Number(body.rating));

    if (!PRODUCT_ID_RE.test(productId)) {
      return jsonResponse({ error: 'Valid productId is required.' }, 400, {}, req);
    }
    if (!author || author.length > 120) {
      return jsonResponse({ error: 'Reviewer display name must be 1–120 characters.' }, 400, {}, req);
    }
    if (!comment || comment.length > 3000) {
      return jsonResponse({ error: 'Review comment must be 1–3000 characters.' }, 400, {}, req);
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return jsonResponse({ error: 'Rating must be between 1 and 5.' }, 400, {}, req);
    }

    let createdAtIso: string | undefined;
    if (typeof body.createdAt === 'string' && body.createdAt.trim()) {
      const parsedDate = new Date(body.createdAt.trim());
      if (Number.isNaN(parsedDate.getTime())) {
        return jsonResponse({ error: 'Invalid review date.' }, 400, {}, req);
      }
      createdAtIso = parsedDate.toISOString();
    }

    const reviewId =
      typeof body.reviewId === 'string' && body.reviewId.trim()
        ? body.reviewId.trim()
        : typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : '';
    if (reviewId) {
      const { data: existing } = await serviceClient
        .from('product_reviews')
        .select('id, sort_order')
        .eq('id', reviewId)
        .maybeSingle();

      if (existing) {
        const nextSort =
          typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
            ? Math.max(0, Math.floor(body.sortOrder))
            : existing.sort_order ?? 0;

        const { data: updated, error: updErr } = await serviceClient
          .from('product_reviews')
          .update({
            product_id: productId,
            author,
            rating,
            comment,
            sort_order: nextSort,
            ...(createdAtIso ? { created_at: createdAtIso } : {}),
          })
          .eq('id', reviewId)
          .select('*')
          .single();

        if (updErr) {
          return jsonResponse({ error: `Failed to update review: ${updErr.message}` }, 500, {}, req);
        }
        return jsonResponse({ ok: true, review: updated }, 200, {}, req);
      }
    }

    const { data: maxOrderRows } = await serviceClient
      .from('product_reviews')
      .select('sort_order')
      .eq('product_id', productId)
      .order('sort_order', { ascending: false })
      .limit(1);

    const nextSortOrder =
      typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
        ? Math.max(0, Math.floor(body.sortOrder))
        : ((maxOrderRows?.[0]?.sort_order ?? -1) + 1);

    const newId = reviewId || `rev-${crypto.randomUUID()}`;
    const { data: inserted, error: insErr } = await serviceClient
      .from('product_reviews')
      .insert({
        id: newId,
        product_id: productId,
        customer_id: null,
        author,
        rating,
        comment,
        is_admin_curated: true,
        sort_order: nextSortOrder,
        created_at: createdAtIso || new Date().toISOString(),
      })
      .select('*')
      .single();

    if (insErr) {
      return jsonResponse({ error: `Failed to save review: ${insErr.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, review: inserted }, 200, {}, req);
  }

  if (action === 'delete_product_review') {
    const reviewId =
      typeof body.reviewId === 'string' && body.reviewId.trim()
        ? body.reviewId.trim()
        : typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : '';
    if (!reviewId) {
      return jsonResponse({ error: 'reviewId is required.' }, 400, {}, req);
    }

    const { error: delErr } = await serviceClient.from('product_reviews').delete().eq('id', reviewId);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete review: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedId: reviewId }, 200, {}, req);
  }

  if (action === 'reorder_product_reviews') {
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const orderedIds = Array.isArray(body.orderedIds)
      ? body.orderedIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];

    if (!PRODUCT_ID_RE.test(productId) || orderedIds.length === 0) {
      return jsonResponse({ error: 'Valid productId and orderedIds are required.' }, 400, {}, req);
    }

    for (let i = 0; i < orderedIds.length; i += 1) {
      const { error } = await serviceClient
        .from('product_reviews')
        .update({ sort_order: i })
        .eq('id', orderedIds[i])
        .eq('product_id', productId);
      if (error) {
        return jsonResponse({ error: `Failed to reorder reviews: ${error.message}` }, 500, {}, req);
      }
    }

    return jsonResponse({ ok: true, productId, orderedIds }, 200, {}, req);
  }

  if (action === 'save_review_settings') {
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!PRODUCT_ID_RE.test(productId)) {
      return jsonResponse({ error: 'Valid productId is required.' }, 400, {}, req);
    }

    let visibleReviewCount: number | null = null;
    if (body.visibleReviewCount !== null && body.visibleReviewCount !== undefined) {
      const parsed = Number(body.visibleReviewCount);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10000) {
        return jsonResponse({ error: 'Visible review count must be blank or between 0 and 10,000.' }, 400, {}, req);
      }
      visibleReviewCount = parsed;
    }

    let displayReviewCount: number | null = null;
    if (body.displayReviewCount !== null && body.displayReviewCount !== undefined) {
      const parsed = Number(body.displayReviewCount);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return jsonResponse({ error: 'Display review count must be 0 or higher.' }, 400, {}, req);
      }
      displayReviewCount = parsed;
    }

    let displayRating: number | null = null;
    if (body.displayRating !== null && body.displayRating !== undefined) {
      const parsed = Number(body.displayRating);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 5) {
        return jsonResponse({ error: 'Display rating must be between 0 and 5.' }, 400, {}, req);
      }
      displayRating = Math.round(parsed * 100) / 100;
    }

    const { data: setting, error: setErr } = await serviceClient
      .from('product_review_settings')
      .upsert(
        {
          product_id: productId,
          visible_review_count: visibleReviewCount,
          display_review_count: displayReviewCount,
          display_rating: displayRating,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'product_id' },
      )
      .select('*')
      .single();

    if (setErr) {
      return jsonResponse({ error: `Failed to save review visibility settings: ${setErr.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, setting }, 200, {}, req);
  }

  if (action === 'set_customer_review_unlock') {
    const customerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const unlocked = body.unlocked === true;

    if (!UUID_RE.test(customerId) || !PRODUCT_ID_RE.test(productId)) {
      return jsonResponse({ error: 'Valid customerId and productId are required.' }, 400, {}, req);
    }

    const { data: userLookup, error: userErr } = await serviceClient.auth.admin.getUserById(customerId);
    if (userErr || !userLookup?.user) {
      return jsonResponse({ error: 'Customer account not found.' }, 404, {}, req);
    }

    const now = new Date().toISOString();
    const { data: row, error: unlErr } = await serviceClient
      .from('customer_review_unlocks')
      .upsert(
        {
          customer_id: customerId,
          product_id: productId,
          unlocked,
          unlocked_by: adminActor,
          unlocked_at: now,
          updated_at: now,
        },
        { onConflict: 'customer_id,product_id' },
      )
      .select('*')
      .single();

    if (unlErr) {
      return jsonResponse({ error: `Failed to update customer review unlock: ${unlErr.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, unlock: row }, 200, {}, req);
  }

  if (action === 'list_support_requests') {
    const { data, error } = await serviceClient
      .from('support_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error) {
      return jsonResponse({ error: `Failed to fetch support requests: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, requests: data || [] }, 200, {}, req);
  }

  if (action === 'reply_support_request') {
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const adminReply = typeof body.adminReply === 'string' ? body.adminReply.trim() : '';
    const nextStatus =
      body.supportStatus && ['open', 'in_progress', 'resolved'].includes(body.supportStatus)
        ? body.supportStatus
        : 'resolved';

    if (!UUID_RE.test(requestId)) {
      return jsonResponse({ error: 'Valid requestId is required.' }, 400, {}, req);
    }
    if (!adminReply || adminReply.length > 5000) {
      return jsonResponse({ error: 'Admin reply must be 1–5000 characters.' }, 400, {}, req);
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await serviceClient
      .from('support_requests')
      .update({
        admin_reply: adminReply,
        replied_by: adminActor,
        replied_at: now,
        customer_read_at: null,
        status: nextStatus,
      })
      .eq('id', requestId)
      .select('*')
      .single();

    if (error) {
      return jsonResponse({ error: `Failed to send support reply: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, request: updated }, 200, {}, req);
  }

  if (action === 'update_support_status') {
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const nextStatus = body.supportStatus;
    if (!UUID_RE.test(requestId) || !nextStatus || !['open', 'in_progress', 'resolved'].includes(nextStatus)) {
      return jsonResponse({ error: 'Valid requestId and supportStatus are required.' }, 400, {}, req);
    }

    const { data: updated, error } = await serviceClient
      .from('support_requests')
      .update({ status: nextStatus })
      .eq('id', requestId)
      .select('*')
      .single();

    if (error) {
      return jsonResponse({ error: `Failed to update support status: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, request: updated }, 200, {}, req);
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
    return jsonResponse(
      {
        ok: true,
        coupons: coupons || [],
        redemptions: (redemptions || []).map((r) => ({ ...r, upi_id: 'TEST-ONLY' })),
      },
      200,
      {},
      req,
    );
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
        { error: 'Confirm order payment as Paid before processing or completing this test cashback record.' },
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

    return jsonResponse(
      { ok: true, redemption: { ...updated, upi_id: 'TEST-ONLY' } },
      200,
      {},
      req,
    );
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
