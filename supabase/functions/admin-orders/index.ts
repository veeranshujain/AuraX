import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import { getServiceClient, requireVerifiedAdmin } from '../_shared/supabaseAdmin.ts';
import { loadLiveCmsProducts } from '../_shared/pricing.ts';
import { DELIVERABLES_BUCKET, isSafeConsultancyPath } from '../_shared/deliverablePolicy.ts';

type AdminAction =
  | 'list'
  | 'confirm'
  | 'reject'
  | 'list_customers'
  | 'delete_customer'
  | 'archive_order'
  | 'unarchive_order'
  | 'delete_test_order'
  | 'delete_support_request'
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
  | 'update_support_status'
  | 'list_consultancy'
  | 'update_consultancy_enquiry'
  | 'update_consultancy_booking'
  | 'attach_consultancy_ebook'
  | 'list_deletion_requests'
  | 'update_deletion_request'
  | 'get_analytics'
  | 'sync_live_counters';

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
    // Data Management / Consultancy / Compliance / Analytics / Counters
    userId?: string;
    archived?: boolean;
    archiveReason?: string;
    enquiryId?: string;
    enquiryStatus?: 'open' | 'reviewed' | 'scheduled' | 'archived';
    adminNotes?: string | null;
    bookingId?: string;
    paymentStatus?: 'pending' | 'paid' | 'cancelled';
    paymentReference?: string | null;
    sessionStatus?: 'pending' | 'confirmed' | 'completed' | 'cancelled';
    sessionInstructions?: string | null;
    ebookDeliveryStatus?: 'pending' | 'ready' | 'delivered';
    storageBucket?: string;
    storagePath?: string;
    fileName?: string;
    mimeType?: string;
    fileSizeBytes?: number;
    deletionRequestId?: string;
    deletionStatus?: 'pending' | 'in_review' | 'completed' | 'rejected';
    fromDate?: string | null;
    toDate?: string | null;
    counterKey?: 'online_visitors' | 'purchased_today';
    currentValue?: number;
    baselineValue?: number;
    updateIntervalSeconds?: number;
    timezone?: string;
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

    const [{ data: profileRows }, { data: orderRows }, { data: adminRows }] = await Promise.all([
      serviceClient.from('customer_profiles').select('*'),
      serviceClient.from('orders').select('customer_id, payment_status').limit(5000),
      serviceClient.from('admin_users').select('user_id, email, active'),
    ]);

    const adminUserIds = new Set<string>();
    const adminEmails = new Set<string>();
    for (const a of adminRows || []) {
      if (a && a.active !== false) {
        if (typeof a.user_id === 'string' && a.user_id) adminUserIds.add(a.user_id);
        if (typeof a.email === 'string' && a.email) adminEmails.add(a.email.toLowerCase());
      }
    }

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
        const isAdminAccount =
          adminUserIds.has(u.id) || (email ? adminEmails.has(email.toLowerCase()) : false);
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
          isAdminAccount,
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

  // Data Management: Delete non-admin customer account cleanly (NEVER delete verified admins)
  if (action === 'delete_customer') {
    const targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!UUID_RE.test(targetUserId)) {
      return jsonResponse({ error: 'Valid customer userId is required.' }, 400, {}, req);
    }
    if (targetUserId === adminAuth.user.id) {
      return jsonResponse({ error: 'You cannot delete your own active administrator account.' }, 403, {}, req);
    }

    const { data: userLookup, error: lookupErr } = await serviceClient.auth.admin.getUserById(targetUserId);
    if (lookupErr || !userLookup?.user) {
      return jsonResponse({ error: 'Customer account not found.' }, 404, {}, req);
    }
    const targetEmail = (userLookup.user.email || '').trim().toLowerCase();

    const { data: adminRows } = await serviceClient.from('admin_users').select('*');
    const isProtectedAdmin = (adminRows || []).some((row) => {
      const r = row as Record<string, unknown>;
      const uidMatch = typeof r.user_id === 'string' && r.user_id === targetUserId;
      const emailMatch =
        typeof r.email === 'string' && targetEmail && r.email.trim().toLowerCase() === targetEmail;
      return (uidMatch || emailMatch) && r.active !== false;
    });

    if (isProtectedAdmin) {
      return jsonResponse(
        { error: 'Protected verified administrator accounts cannot be deleted.' },
        403,
        {},
        req,
      );
    }

    const { error: delErr } = await serviceClient.auth.admin.deleteUser(targetUserId);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete customer account: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedUserId: targetUserId }, 200, {}, req);
  }

  // Data Management: Soft-archive / restore orders cleanly without losing audit history
  if (action === 'archive_order' || action === 'unarchive_order') {
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    if (!orderId) {
      return jsonResponse({ error: 'orderId is required.' }, 400, {}, req);
    }
    const isArchive = action === 'archive_order';
    const reason =
      typeof body.archiveReason === 'string' && body.archiveReason.trim()
        ? body.archiveReason.trim().slice(0, 300)
        : null;

    const { data: updated, error: updErr } = await serviceClient
      .from('orders')
      .update({
        archived_at: isArchive ? new Date().toISOString() : null,
        archived_by: isArchive ? adminActor : null,
        archive_reason: isArchive ? reason : null,
      })
      .eq('id', orderId)
      .select('*')
      .maybeSingle();

    if (updErr || !updated) {
      return jsonResponse(
        { error: updErr ? `Failed to update order archive state: ${updErr.message}` : 'Order not found.' },
        updErr ? 500 : 404,
        {},
        req,
      );
    }

    await serviceClient.from('order_audit_logs').insert({
      order_id: orderId,
      actor_type: 'admin',
      actor_id: adminActor,
      action: isArchive ? 'admin_archived_order' : 'admin_unarchived_order',
      previous_status: updated.payment_status,
      new_status: updated.payment_status,
      details: { archived: isArchive, reason },
    });

    return jsonResponse({ ok: true, order: updated }, 200, {}, req);
  }

  // Data Management: Delete only unpaid/test/rejected orders (protect verified financial Paid orders)
  if (action === 'delete_test_order') {
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    if (!orderId) {
      return jsonResponse({ error: 'orderId is required.' }, 400, {}, req);
    }

    const { data: order, error: fetchErr } = await serviceClient
      .from('orders')
      .select('id, payment_status')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchErr || !order) {
      return jsonResponse({ error: 'Order not found.' }, 404, {}, req);
    }

    if (order.payment_status === 'paid' || order.payment_status === 'refunded') {
      return jsonResponse(
        {
          error:
            'Paid or refunded financial orders cannot be permanently deleted. Use Archive instead to preserve accounting & customer library integrity.',
        },
        409,
        {},
        req,
      );
    }

    const { error: delErr } = await serviceClient.from('orders').delete().eq('id', orderId);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete test order: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedOrderId: orderId }, 200, {}, req);
  }

  // Data Management: Delete individual support request
  if (action === 'delete_support_request') {
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    if (!UUID_RE.test(requestId)) {
      return jsonResponse({ error: 'Valid support requestId is required.' }, 400, {}, req);
    }
    const { error: delErr } = await serviceClient.from('support_requests').delete().eq('id', requestId);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete support request: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedId: requestId }, 200, {}, req);
  }

  // 1:1 Personal Consultancy Admin APIs
  if (action === 'list_consultancy') {
    const [{ data: enquiries, error: enqErr }, { data: bookings, error: bookErr }] = await Promise.all([
      serviceClient
        .from('consultancy_enquiries')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
      serviceClient
        .from('consultancy_bookings')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    if (enqErr || bookErr) {
      return jsonResponse(
        { error: enqErr?.message || bookErr?.message || 'Failed to load consultancy records.' },
        500,
        {},
        req,
      );
    }
    return jsonResponse({ ok: true, enquiries: enquiries || [], bookings: bookings || [] }, 200, {}, req);
  }

  if (action === 'update_consultancy_enquiry') {
    const enquiryId = typeof body.enquiryId === 'string' ? body.enquiryId.trim() : '';
    if (!UUID_RE.test(enquiryId)) {
      return jsonResponse({ error: 'Valid enquiryId is required.' }, 400, {}, req);
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.enquiryStatus && ['open', 'reviewed', 'scheduled', 'archived'].includes(body.enquiryStatus)) {
      patch.status = body.enquiryStatus;
    }
    if (body.adminNotes !== undefined) {
      patch.admin_notes =
        typeof body.adminNotes === 'string' && body.adminNotes.trim()
          ? body.adminNotes.trim().slice(0, 2000)
          : null;
    }
    const { data, error } = await serviceClient
      .from('consultancy_enquiries')
      .update(patch)
      .eq('id', enquiryId)
      .select('*')
      .single();
    if (error) {
      return jsonResponse({ error: `Failed to update consultancy enquiry: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, enquiry: data }, 200, {}, req);
  }

  if (action === 'update_consultancy_booking') {
    const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    if (!UUID_RE.test(bookingId)) {
      return jsonResponse({ error: 'Valid bookingId is required.' }, 400, {}, req);
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.paymentStatus && ['pending', 'paid', 'cancelled'].includes(body.paymentStatus)) {
      patch.payment_status = body.paymentStatus;
    }
    if (body.paymentReference !== undefined) {
      patch.payment_reference =
        typeof body.paymentReference === 'string' && body.paymentReference.trim()
          ? body.paymentReference.trim().slice(0, 120)
          : null;
    }
    if (body.sessionStatus && ['pending', 'confirmed', 'completed', 'cancelled'].includes(body.sessionStatus)) {
      patch.session_status = body.sessionStatus;
    }
    if (body.sessionInstructions !== undefined) {
      patch.session_instructions =
        typeof body.sessionInstructions === 'string' && body.sessionInstructions.trim()
          ? body.sessionInstructions.trim().slice(0, 2000)
          : null;
    }
    if (body.ebookDeliveryStatus && ['pending', 'ready', 'delivered'].includes(body.ebookDeliveryStatus)) {
      patch.ebook_delivery_status = body.ebookDeliveryStatus;
    }

    const { data, error } = await serviceClient
      .from('consultancy_bookings')
      .update(patch)
      .eq('id', bookingId)
      .select('*')
      .single();
    if (error) {
      return jsonResponse({ error: `Failed to update consultancy booking: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, booking: data }, 200, {}, req);
  }

  if (action === 'attach_consultancy_ebook') {
    const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : '';
    const storageBucket =
      typeof body.storageBucket === 'string' && body.storageBucket.trim()
        ? body.storageBucket.trim()
        : DELIVERABLES_BUCKET;

    if (!UUID_RE.test(bookingId)) {
      return jsonResponse({ error: 'Valid bookingId is required.' }, 400, {}, req);
    }
    if (storageBucket !== DELIVERABLES_BUCKET || !isSafeConsultancyPath(storagePath)) {
      return jsonResponse({ error: 'Invalid private consultancy storage path.' }, 400, {}, req);
    }

    const fileName =
      typeof body.fileName === 'string' && body.fileName.trim()
        ? body.fileName.trim().slice(0, 200)
        : 'Personalized-Ebook.pdf';
    const mimeType =
      typeof body.mimeType === 'string' && body.mimeType.trim()
        ? body.mimeType.trim().slice(0, 120)
        : 'application/pdf';
    const fileSizeBytes = Number.isFinite(Number(body.fileSizeBytes))
      ? Math.max(0, Math.round(Number(body.fileSizeBytes)))
      : null;

    const { data, error } = await serviceClient
      .from('consultancy_bookings')
      .update({
        ebook_storage_bucket: storageBucket,
        ebook_storage_path: storagePath,
        ebook_file_name: fileName,
        ebook_mime_type: mimeType,
        ebook_file_size_bytes: fileSizeBytes,
        ebook_delivery_status: 'ready',
        updated_at: new Date().toISOString(),
      })
      .eq('id', bookingId)
      .select('*')
      .single();

    if (error) {
      return jsonResponse({ error: `Failed to attach personalized ebook: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, booking: data }, 200, {}, req);
  }

  // Compliance: Data Deletion Requests Admin Management
  if (action === 'list_deletion_requests') {
    const { data, error } = await serviceClient
      .from('data_deletion_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) {
      return jsonResponse({ error: `Failed to fetch deletion requests: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, requests: data || [] }, 200, {}, req);
  }

  if (action === 'update_deletion_request') {
    const requestId = typeof body.deletionRequestId === 'string' ? body.deletionRequestId.trim() : '';
    const nextStatus = body.deletionStatus;
    if (!UUID_RE.test(requestId) || !nextStatus || !['pending', 'in_review', 'completed', 'rejected'].includes(nextStatus)) {
      return jsonResponse({ error: 'Valid deletionRequestId and deletionStatus are required.' }, 400, {}, req);
    }
    const adminNote =
      typeof body.adminNote === 'string' && body.adminNote.trim()
        ? body.adminNote.trim().slice(0, 1000)
        : null;
    const { data, error } = await serviceClient
      .from('data_deletion_requests')
      .update({
        status: nextStatus,
        admin_note: adminNote,
        processed_at: nextStatus === 'completed' || nextStatus === 'rejected' ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .select('*')
      .single();
    if (error) {
      return jsonResponse({ error: `Failed to update deletion request: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, request: data }, 200, {}, req);
  }

  // Real Website Analytics Aggregation (Strictly separated from simulated promotional counters)
  if (action === 'get_analytics') {
    const now = new Date();
    const fromIso =
      typeof body.fromDate === 'string' && body.fromDate.trim()
        ? new Date(`${body.fromDate.trim()}T00:00:00.000Z`).toISOString()
        : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const toIso =
      typeof body.toDate === 'string' && body.toDate.trim()
        ? new Date(`${body.toDate.trim()}T23:59:59.999Z`).toISOString()
        : now.toISOString();

    const thirtyDaysAgoIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const sevenDaysAgoIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const oneDayAgoIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

    const [{ data: rangeEvents, error: evErr }, { data: recentEvents }, { data: rangeOrders }] =
      await Promise.all([
        serviceClient
          .from('analytics_events')
          .select('session_hash, event_type, product_id, created_at')
          .gte('created_at', fromIso)
          .lte('created_at', toIso)
          .limit(20000),
        serviceClient
          .from('analytics_events')
          .select('session_hash, event_type, created_at')
          .gte('created_at', thirtyDaysAgoIso)
          .limit(20000),
        serviceClient
          .from('orders')
          .select('id, product_id, payment_status, final_amount, created_at, archived_at')
          .gte('created_at', fromIso)
          .lte('created_at', toIso)
          .limit(5000),
      ]);

    if (evErr) {
      return jsonResponse({ error: `Failed to compute analytics: ${evErr.message}` }, 500, {}, req);
    }

    const events = rangeEvents || [];
    const allSessions = new Set<string>();
    const productStats = new Map<string, { views: number; addToCart: number; paidOrders: number; revenueInr: number }>();

    let pageViews = 0;
    let productViews = 0;
    let addToCartCount = 0;
    let checkoutInitiatedCount = 0;

    for (const ev of events) {
      if (ev.session_hash) allSessions.add(ev.session_hash);
      if (ev.event_type === 'page_view') pageViews += 1;
      if (ev.event_type === 'product_view') {
        productViews += 1;
        if (ev.product_id) {
          const cur = productStats.get(ev.product_id) || { views: 0, addToCart: 0, paidOrders: 0, revenueInr: 0 };
          cur.views += 1;
          productStats.set(ev.product_id, cur);
        }
      }
      if (ev.event_type === 'add_to_cart') {
        addToCartCount += 1;
        if (ev.product_id) {
          const cur = productStats.get(ev.product_id) || { views: 0, addToCart: 0, paidOrders: 0, revenueInr: 0 };
          cur.addToCart += 1;
          productStats.set(ev.product_id, cur);
        }
      }
      if (ev.event_type === 'checkout_initiated') checkoutInitiatedCount += 1;
    }

    const dailySessions = new Set<string>();
    const weeklySessions = new Set<string>();
    const monthlySessions = new Set<string>();
    for (const ev of recentEvents || []) {
      if (!ev.session_hash) continue;
      monthlySessions.add(ev.session_hash);
      if (ev.created_at >= sevenDaysAgoIso) weeklySessions.add(ev.session_hash);
      if (ev.created_at >= oneDayAgoIso) dailySessions.add(ev.session_hash);
    }

    let paidPurchasesCount = 0;
    let paidRevenueInr = 0;
    for (const ord of rangeOrders || []) {
      if (ord.payment_status === 'paid' && !ord.archived_at) {
        paidPurchasesCount += 1;
        paidRevenueInr += Number(ord.final_amount || 0);
        if (ord.product_id) {
          const cur = productStats.get(ord.product_id) || { views: 0, addToCart: 0, paidOrders: 0, revenueInr: 0 };
          cur.paidOrders += 1;
          cur.revenueInr += Number(ord.final_amount || 0);
          productStats.set(ord.product_id, cur);
        }
      }
    }

    const uniqueVisitors = allSessions.size;
    const conversionRatePercent =
      uniqueVisitors > 0
        ? Math.round((paidPurchasesCount / uniqueVisitors) * 10000) / 100
        : 0;

    const mostViewedProducts = Array.from(productStats.entries())
      .map(([productId, s]) => ({ productId, ...s }))
      .sort((a, b) => b.views - a.views || b.paidOrders - a.paidOrders)
      .slice(0, 12);

    return jsonResponse(
      {
        ok: true,
        analytics: {
          fromDate: fromIso,
          toDate: toIso,
          totalPageViews: pageViews,
          uniqueVisitors,
          dailyVisitors: dailySessions.size,
          weeklyVisitors: weeklySessions.size,
          monthlyVisitors: monthlySessions.size,
          productViews,
          addToCartCount,
          checkoutInitiatedCount,
          paidPurchasesCount,
          paidRevenueInr,
          conversionRatePercent,
          mostViewedProducts,
        },
      },
      200,
      {},
      req,
    );
  }

  // Admin Live Counters Sync RPC wrapper
  if (action === 'sync_live_counters') {
    const key = body.counterKey;
    if (key !== 'online_visitors' && key !== 'purchased_today') {
      return jsonResponse({ error: 'Valid counterKey ("online_visitors" | "purchased_today") is required.' }, 400, {}, req);
    }
    const rawMin = typeof body.minValue === 'number' && Number.isFinite(body.minValue)
      ? Math.round(body.minValue)
      : null;
    const rawMax = typeof body.maxValue === 'number' && Number.isFinite(body.maxValue)
      ? Math.round(body.maxValue)
      : null;
    const rawMode =
      typeof body.movementMode === 'string' &&
      ['static', 'increasing', 'decreasing', 'both'].includes(body.movementMode.trim())
        ? body.movementMode.trim()
        : null;

    let { data, error } = await serviceClient.rpc('aurax_admin_configure_counter', {
      p_counter_key: key,
      p_current_value: typeof body.currentValue === 'number' ? Math.round(body.currentValue) : null,
      p_baseline_value: typeof body.baselineValue === 'number' ? Math.round(body.baselineValue) : null,
      p_update_interval_seconds:
        typeof body.updateIntervalSeconds === 'number' ? Math.round(body.updateIntervalSeconds) : null,
      p_enabled: typeof body.enabled === 'boolean' ? body.enabled : null,
      p_timezone: typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : null,
      p_min_value: rawMin,
      p_max_value: rawMax,
      p_movement_mode: rawMode,
    });

    // Graceful fallback if remote DB hasn't applied 20261209000001 yet
    if (error && (error.code === 'PGRST202' || String(error.message || '').includes('aurax_admin_configure_counter'))) {
      const legacyRes = await serviceClient.rpc('aurax_admin_configure_counter', {
        p_counter_key: key,
        p_current_value: typeof body.currentValue === 'number' ? Math.round(body.currentValue) : null,
        p_baseline_value: typeof body.baselineValue === 'number' ? Math.round(body.baselineValue) : null,
        p_update_interval_seconds:
          typeof body.updateIntervalSeconds === 'number' ? Math.round(body.updateIntervalSeconds) : null,
        p_enabled: typeof body.enabled === 'boolean' ? body.enabled : null,
        p_timezone: typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : null,
      });
      data = legacyRes.data;
      error = legacyRes.error;
    }

    if (error || !data?.ok) {
      return jsonResponse(
        { error: error?.message || (data as { error?: string })?.error || 'Failed to update counter configuration.' },
        500,
        {},
        req,
      );
    }
    return jsonResponse({ ok: true, counter: (data as { counter?: unknown }).counter }, 200, {}, req);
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
