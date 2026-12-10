import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import {
  buildSupportRateLimitBuckets,
  DELIVERABLES_BUCKET,
  isSafeStoragePath,
  normalizeSupportEmail,
  resolveDeliverableDownload,
} from '../_shared/deliverablePolicy.ts';
import {
  getServiceClient,
  getUserScopedClient,
  requireAuthenticatedUser,
  requireVerifiedAdmin,
  tryGetAuthenticatedUser,
} from '../_shared/supabaseAdmin.ts';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_LEGACY_DATA_URL_CHARS = 2_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface ChapterItem {
  id: string;
  title: string;
  description?: string;
  sortOrder?: number;
  fileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  storageBucket?: string | null;
  storagePath?: string | null;
  externalUrl?: string | null;
}

function sanitizeExternalDeliverableUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      !host.includes('.') ||
      host.includes(':') ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^0\./.test(host)
    ) {
      return null;
    }
    const m172 = host.match(/^172\.(\d+)\./);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return null;
    const m100 = host.match(/^100\.(\d+)\./);
    if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeChapterItems(raw: unknown, productId?: string): ChapterItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ChapterItem[] = [];
  for (let i = 0; i < raw.length && items.length < 300; i += 1) {
    const entry = raw[i];
    if (typeof entry === 'string') {
      const title = entry.trim().slice(0, 200);
      if (title) {
        items.push({ id: `ch-${i + 1}`, title, description: '', sortOrder: i });
      }
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 200) : '';
    if (!title) continue;

    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : `ch-${i + 1}`;
    const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '-') || `ch-${i + 1}`;
    const description = typeof rec.description === 'string' ? rec.description.trim().slice(0, 4000) : '';
    const clearFile = rec.clearFile === true;

    const storagePathRaw =
      !clearFile &&
      typeof rec.storagePath === 'string' &&
      isSafeStoragePath(rec.storagePath) &&
      (!productId || rec.storagePath.startsWith(`products/${productId}/`))
        ? rec.storagePath.trim()
        : null;

    const storageBucketRaw =
      !clearFile && storagePathRaw && rec.storageBucket === DELIVERABLES_BUCKET
        ? DELIVERABLES_BUCKET
        : storagePathRaw
          ? DELIVERABLES_BUCKET
          : null;

    const fileName =
      !clearFile && typeof rec.fileName === 'string' && rec.fileName.trim()
        ? rec.fileName.trim().slice(0, 180)
        : null;
    const mimeType =
      !clearFile && typeof rec.mimeType === 'string' && rec.mimeType.trim()
        ? rec.mimeType.trim().slice(0, 120)
        : null;
    const rawSize = !clearFile && rec.fileSizeBytes != null ? Number(rec.fileSizeBytes) : null;
    const fileSizeBytes =
      rawSize !== null && Number.isFinite(rawSize) && rawSize > 0 && rawSize <= MAX_FILE_SIZE_BYTES
        ? Math.floor(rawSize)
        : null;
    const externalUrl = !clearFile ? sanitizeExternalDeliverableUrl(rec.externalUrl) : null;

    items.push({
      id: safeId,
      title,
      description,
      sortOrder: items.length,
      fileName: storagePathRaw || externalUrl ? fileName : null,
      mimeType: storagePathRaw ? mimeType : null,
      fileSizeBytes: storagePathRaw ? fileSizeBytes : null,
      storageBucket: storageBucketRaw,
      storagePath: storagePathRaw,
      externalUrl,
    });
  }
  return items;
}

function isMissingRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

async function verifyPaidProductEntitlement(
  serviceClient: ReturnType<typeof getServiceClient>,
  userId: string,
  productId: string,
): Promise<boolean> {
  const { data: libRows } = await serviceClient
    .from('customer_library')
    .select('order_id')
    .eq('customer_id', userId)
    .eq('product_id', productId)
    .limit(25);

  const libOrderIds = (libRows || [])
    .map((r) => r.order_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  if (libOrderIds.length > 0) {
    const { data: paidOrders } = await serviceClient
      .from('orders')
      .select('id')
      .in('id', libOrderIds)
      .eq('customer_id', userId)
      .eq('payment_status', 'paid')
      .limit(1);
    if (paidOrders && paidOrders.length > 0) return true;
  }

  // Fallback check via verified paid orders + order_items in case customer_library sync lagged
  const { data: userPaidOrders } = await serviceClient
    .from('orders')
    .select('id')
    .eq('customer_id', userId)
    .eq('payment_status', 'paid')
    .limit(50);

  const paidOrderIds = (userPaidOrders || [])
    .map((r) => r.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  if (paidOrderIds.length === 0) return false;

  const { data: matchedItems } = await serviceClient
    .from('order_items')
    .select('id')
    .in('order_id', paidOrderIds)
    .eq('product_id', productId)
    .limit(1);

  return Boolean(matchedItems && matchedItems.length > 0);
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  try {

  let body: {
    action?:
      | 'upsert'
      | 'download'
      | 'get_meta'
      | 'get_chapters'
      | 'upsert_chapters'
      | 'download_chapter'
      | 'get_reviews'
      | 'submit_support_request'
      | 'list_my_support_requests'
      | 'mark_support_reply_read';
    productId?: string | null;
    orderId?: string | null;
    chapterId?: string;
    fileName?: string | null;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    storageBucket?: string | null;
    storagePath?: string | null;
    fileDataUrl?: string | null;
    externalUrl?: string | null;
    clearFile?: boolean;
    chapters?: Array<Record<string, unknown> | string>;
    visibleBeforePurchase?: number;
    // Support request fields (optional productId / orderId for general vs product/order inquiries)
    requesterName?: string;
    requesterEmail?: string;
    topic?: string;
    message?: string;
    requestId?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const serviceClient = getServiceClient();

  if (body.action === 'get_chapters') {
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
      return jsonResponse({ error: 'Valid productId is required.' }, 400, {}, req);
    }

    const { data: chapterRow, error: chErr } = await serviceClient
      .from('product_chapters')
      .select('chapters, visible_before_purchase')
      .eq('product_id', productId)
      .maybeSingle();

    if (chErr) {
      if (isMissingRelationError(chErr)) {
        return jsonResponse(
          {
            ok: true,
            hasChapterConfig: false,
            unlocked: false,
            totalCount: 0,
            visibleBeforePurchase: 2,
            chapters: [],
          },
          200,
          {},
          req,
        );
      }
      return jsonResponse({ error: `Failed to load product chapters: ${chErr.message}` }, 500, {}, req);
    }

    let isAdmin = false;
    let unlocked = false;
    const authUser = await tryGetAuthenticatedUser(req);
    if (authUser) {
      const userClient = getUserScopedClient(authUser.authHeader);
      const { data: isAdminFlag } = await userClient.rpc('is_admin');
      if (isAdminFlag === true) {
        isAdmin = true;
        unlocked = true;
      } else {
        unlocked = await verifyPaidProductEntitlement(serviceClient, authUser.user.id, productId);
      }
    }

    if (!chapterRow) {
      return jsonResponse(
        {
          ok: true,
          hasChapterConfig: false,
          unlocked,
          totalCount: 0,
          visibleBeforePurchase: 2,
          chapters: [],
        },
        200,
        {},
        req,
      );
    }

    const allChapters = normalizeChapterItems(chapterRow.chapters, productId);
    const visibleBeforePurchase = Math.max(
      0,
      Math.min(allChapters.length, Number(chapterRow.visible_before_purchase ?? 2)),
    );

    const formatted = (unlocked ? allChapters : allChapters.slice(0, visibleBeforePurchase)).map((c, idx) => {
      if (!unlocked) {
        // Strict pre-purchase view: ONLY expose chapter id and visible name
        return {
          id: c.id,
          title: c.title,
          sortOrder: idx,
        };
      }
      return {
        id: c.id,
        title: c.title,
        description: c.description || '',
        sortOrder: idx,
        fileName: c.fileName || null,
        mimeType: c.mimeType || null,
        fileSizeBytes: c.fileSizeBytes ?? null,
        externalUrl: c.externalUrl || null,
        hasFile: Boolean(c.storagePath || c.externalUrl),
        ...(isAdmin
          ? {
              storageBucket: c.storageBucket || null,
              storagePath: c.storagePath || null,
            }
          : {}),
      };
    });

    return jsonResponse(
      {
        ok: true,
        hasChapterConfig: true,
        unlocked,
        totalCount: unlocked ? allChapters.length : formatted.length,
        visibleBeforePurchase,
        chapters: formatted,
      },
      200,
      {},
      req,
    );
  }

  if (body.action === 'upsert_chapters') {
    const adminAuth = await requireVerifiedAdmin(req);
    if ('error' in adminAuth) {
      return jsonResponse({ error: adminAuth.error }, adminAuth.status, {}, req);
    }

    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
      return jsonResponse({ error: 'Valid productId is required.' }, 400, {}, req);
    }

    // Read existing chapters to remove orphaned storage objects cleanly
    const { data: existingRow } = await serviceClient
      .from('product_chapters')
      .select('chapters')
      .eq('product_id', productId)
      .maybeSingle();

    const existingChapters = normalizeChapterItems(existingRow?.chapters, productId);
    const normalizedChapters = normalizeChapterItems(body.chapters, productId);

    const keptPaths = new Set(
      normalizedChapters
        .map((c) => c.storagePath)
        .filter((p): p is string => Boolean(p && isSafeStoragePath(p))),
    );
    const orphanPaths = existingChapters
      .map((c) => c.storagePath)
      .filter((p): p is string => Boolean(p && isSafeStoragePath(p) && !keptPaths.has(p)));

    if (orphanPaths.length > 0) {
      try {
        await serviceClient.storage.from(DELIVERABLES_BUCKET).remove(orphanPaths);
      } catch {
        // Best-effort cleanup of replaced or removed chapter files
      }
    }

    const rawVisible = Number(body.visibleBeforePurchase ?? 2);
    const visibleBeforePurchase = Number.isFinite(rawVisible)
      ? Math.max(0, Math.min(500, Math.floor(rawVisible)))
      : 2;

    const { error: upsertErr } = await serviceClient.from('product_chapters').upsert(
      {
        product_id: productId,
        chapters: normalizedChapters,
        visible_before_purchase: visibleBeforePurchase,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'product_id' },
    );

    if (upsertErr) {
      return jsonResponse({ error: `Failed to save chapters: ${upsertErr.message}` }, 500, {}, req);
    }

    return jsonResponse(
      {
        ok: true,
        productId,
        totalCount: normalizedChapters.length,
        visibleBeforePurchase,
        chapters: normalizedChapters.map((c, idx) => ({
          ...c,
          sortOrder: idx,
          hasFile: Boolean(c.storagePath || c.externalUrl),
        })),
      },
      200,
      {},
      req,
    );
  }

  if (body.action === 'download_chapter') {
    const auth = await requireAuthenticatedUser(req);
    if ('error' in auth) {
      return jsonResponse({ error: auth.error }, auth.status, {}, req);
    }

    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const chapterId = typeof body.chapterId === 'string' ? body.chapterId.trim() : '';
    if (!productId || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId) || !chapterId) {
      return jsonResponse({ error: 'Valid productId and chapterId are required.' }, 400, {}, req);
    }

    const userClient = getUserScopedClient(auth.authHeader);
    const { data: isAdminFlag } = await userClient.rpc('is_admin');
    const isAdmin = isAdminFlag === true;
    const isPaid = isAdmin || (await verifyPaidProductEntitlement(serviceClient, auth.user.id, productId));

    if (!isPaid) {
      return jsonResponse(
        { error: 'Confirmed paid purchase required before downloading chapter files.' },
        403,
        {},
        req,
      );
    }

    const { data: chapterRow, error: chErr } = await serviceClient
      .from('product_chapters')
      .select('chapters')
      .eq('product_id', productId)
      .maybeSingle();

    if (chErr) {
      return jsonResponse({ error: `Failed to load chapters: ${chErr.message}` }, 500, {}, req);
    }

    const chapters = normalizeChapterItems(chapterRow?.chapters, productId);
    const target = chapters.find((c) => c.id === chapterId);
    if (!target) {
      return jsonResponse({ error: 'Chapter not found.' }, 404, {}, req);
    }

    let signedDownloadUrl: string | null = null;
    const rawChapterPath =
      typeof target.storagePath === 'string' ? target.storagePath.trim().replace(/^\/+/, '') : '';
    if (rawChapterPath) {
      const effectiveChapterBucket =
        typeof target.storageBucket === 'string' && target.storageBucket.trim()
          ? target.storageBucket.trim()
          : DELIVERABLES_BUCKET;
      if (effectiveChapterBucket !== DELIVERABLES_BUCKET || !isSafeStoragePath(rawChapterPath)) {
        return jsonResponse(
          { error: 'Configured private storage path for this chapter is invalid.' },
          500,
          {},
          req,
        );
      }
      const { data: signed, error: signErr } = await serviceClient.storage
        .from(effectiveChapterBucket)
        .createSignedUrl(rawChapterPath, 120, {
          download: target.fileName || true,
        });
      if (signErr || !signed?.signedUrl) {
        return jsonResponse(
          { error: `Unable to generate protected chapter download link: ${signErr?.message || 'Storage error'}` },
          500,
          {},
          req,
        );
      }
      signedDownloadUrl = signed.signedUrl;
    }

    const hasDeliverable = Boolean(signedDownloadUrl || (!rawChapterPath && target.externalUrl));
    return jsonResponse(
      {
        ok: true,
        chapter: {
          id: target.id,
          title: target.title,
        },
        deliverableMissing: !hasDeliverable,
        deliverable: hasDeliverable
          ? {
              fileName: target.fileName || `${target.title}.pdf`,
              mimeType: target.mimeType || null,
              fileSizeBytes: target.fileSizeBytes ?? null,
              signedDownloadUrl,
              externalUrl: target.externalUrl || null,
            }
          : null,
      },
      200,
      {},
      req,
    );
  }

  if (body.action === 'get_reviews') {
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
      return jsonResponse({ error: 'Valid productId is required.' }, 400, {}, req);
    }

    const authUser = await tryGetAuthenticatedUser(req);
    let isAdmin = false;
    let unlockedForCustomer = false;

    if (authUser) {
      const userClient = getUserScopedClient(authUser.authHeader);
      const { data: isAdminFlag } = await userClient.rpc('is_admin');
      if (isAdminFlag === true) {
        isAdmin = true;
        unlockedForCustomer = true;
      } else {
        // Strictly check explicit Admin per-customer unlock ONLY (never auto-unlock on purchase)
        const { data: unlockRow } = await serviceClient
          .from('customer_review_unlocks')
          .select('unlocked')
          .eq('customer_id', authUser.user.id)
          .eq('product_id', productId)
          .maybeSingle();
        unlockedForCustomer = unlockRow?.unlocked === true;
      }
    }

    const [{ data: settingRow }, { data: allReviews, error: revErr }] = await Promise.all([
      serviceClient
        .from('product_review_settings')
        .select('visible_review_count, display_review_count, display_rating')
        .eq('product_id', productId)
        .maybeSingle(),
      serviceClient
        .from('product_reviews')
        .select('id, product_id, customer_id, author, rating, comment, is_admin_curated, sort_order, created_at')
        .eq('product_id', productId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true }),
    ]);

    if (revErr) {
      if (isMissingRelationError(revErr)) {
        return jsonResponse(
          {
            ok: true,
            productId,
            totalCount: 0,
            visibleCount: 0,
            lockedCount: 0,
            averageRating: 0,
            displayReviewCount: null,
            displayRating: null,
            unlockedForCustomer: isAdmin || unlockedForCustomer,
            visibleReviewLimit: null,
            reviews: [],
          },
          200,
          {},
          req,
        );
      }
      return jsonResponse({ error: `Failed to fetch product reviews: ${revErr.message}` }, 500, {}, req);
    }

    const rows = allReviews || [];
    const totalCount = rows.length;
    const sumRating = rows.reduce((acc, row) => acc + Number(row.rating || 0), 0);
    const averageRating = totalCount > 0 ? Math.round((sumRating / totalCount) * 100) / 100 : 0;

    const visibleLimit =
      settingRow && typeof settingRow.visible_review_count === 'number'
        ? Math.max(0, Math.min(10000, settingRow.visible_review_count))
        : null;

    const sliceCount =
      unlockedForCustomer || visibleLimit === null
        ? totalCount
        : Math.max(0, Math.min(totalCount, visibleLimit));

    const permitted = rows.slice(0, sliceCount).map((row) => ({
      id: row.id,
      productId: row.product_id,
      author: row.author,
      rating: row.rating,
      comment: row.comment,
      isAdminCurated: Boolean(row.is_admin_curated),
      sortOrder: Number(row.sort_order || 0),
      createdAt: row.created_at,
      isOwnReview: Boolean(authUser && row.customer_id === authUser.user.id),
    }));

    return jsonResponse(
      {
        ok: true,
        productId,
        totalCount,
        visibleCount: permitted.length,
        lockedCount: Math.max(0, totalCount - permitted.length),
        averageRating,
        displayReviewCount:
          settingRow && typeof settingRow.display_review_count === 'number'
            ? settingRow.display_review_count
            : null,
        displayRating:
          settingRow && typeof settingRow.display_rating === 'number'
            ? settingRow.display_rating
            : null,
        unlockedForCustomer: isAdmin || unlockedForCustomer,
        visibleReviewLimit: visibleLimit,
        reviews: permitted,
      },
      200,
      {},
      req,
    );
  }

  if (body.action === 'submit_support_request') {
    const requesterName = typeof body.requesterName === 'string' ? body.requesterName.trim() : '';
    const requesterEmail = normalizeSupportEmail(body.requesterEmail);
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const rawProductId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const rawOrderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';

    if (!requesterName || requesterName.length > 160) {
      return jsonResponse({ error: 'Please enter your name (1–160 characters).' }, 400, {}, req);
    }
    if (!EMAIL_RE.test(requesterEmail) || requesterEmail.length > 254) {
      return jsonResponse({ error: 'Please provide a valid email address.' }, 400, {}, req);
    }
    if (!topic || topic.length > 160) {
      return jsonResponse({ error: 'Please provide a support topic (1–160 characters).' }, 400, {}, req);
    }
    if (!message || message.length > 5000) {
      return jsonResponse({ error: 'Please describe how we can help (1–5000 characters).' }, 400, {}, req);
    }
    if (rawProductId && !/^[a-zA-Z0-9_-]{1,80}$/.test(rawProductId)) {
      return jsonResponse({ error: 'Invalid optional productId format.' }, 400, {}, req);
    }
    if (rawOrderId && rawOrderId.length > 120) {
      return jsonResponse({ error: 'Optional orderId must be 120 characters or fewer.' }, 400, {}, req);
    }

    const authUser = await tryGetAuthenticatedUser(req);
    let verifiedOrderId: string | null = null;
    if (rawOrderId) {
      if (!authUser) {
        return jsonResponse(
          { error: 'Please sign in to attach a specific order to a support request.' },
          401,
          {},
          req,
        );
      }
      const { data: ownOrder, error: ownOrderErr } = await serviceClient
        .from('orders')
        .select('id')
        .eq('id', rawOrderId)
        .eq('customer_id', authUser.user.id)
        .maybeSingle();
      if (ownOrderErr || !ownOrder) {
        return jsonResponse(
          { error: 'The selected order could not be verified for your account.' },
          403,
          {},
          req,
        );
      }
      verifiedOrderId = ownOrder.id;
    }

    const rateBuckets = await buildSupportRateLimitBuckets({
      normalizedEmail: requesterEmail,
      userId: authUser?.user.id ?? null,
      headers: req.headers,
      getEnv: (name) => Deno.env.get(name),
    });

    const { data: rateRes, error: rateErr } = await serviceClient.rpc(
      'aurax_consume_support_rate_limit',
      {
        p_buckets: rateBuckets,
        p_window_seconds: 600,
        p_max_requests: 3,
      },
    );

    if (rateErr) {
      console.error('[product-deliverable] support_rate_limit_rpc', rateErr.code || rateErr.message);
      return jsonResponse(
        {
          error:
            'Support request protection is temporarily unavailable. Please ensure the latest security migration is applied and try again.',
        },
        503,
        {},
        req,
      );
    }

    const rateObj = (rateRes || {}) as {
      ok?: boolean;
      allowed?: boolean;
      status?: number;
      retry_after_seconds?: number;
      error?: string;
    };

    if (!rateObj.ok) {
      return jsonResponse(
        { error: rateObj.error || 'Unable to validate support request quota.' },
        typeof rateObj.status === 'number' ? rateObj.status : 500,
        {},
        req,
      );
    }

    if (rateObj.allowed !== true) {
      const retryAfterSeconds = Math.max(1, Number(rateObj.retry_after_seconds || 600));
      const waitMinutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
      return jsonResponse(
        {
          ok: false,
          code: 'RATE_LIMITED',
          retryAfterSeconds,
          error: `Too many support requests submitted recently. Please wait about ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'} before trying again.`,
        },
        429,
        { 'Retry-After': String(retryAfterSeconds) },
        req,
      );
    }

    const ticketCode = `AX-SUP-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const insertPayload: Record<string, unknown> = {
      ticket_code: ticketCode,
      customer_id: authUser ? authUser.user.id : null,
      requester_name: requesterName,
      requester_email: requesterEmail,
      topic,
      message,
      product_id: rawProductId || null,
      order_id: verifiedOrderId,
      status: 'open',
    };

    let { data: created, error: createErr } = await serviceClient
      .from('support_requests')
      .insert(insertPayload)
      .select('id, ticket_code, customer_id, requester_name, requester_email, topic, message, product_id, order_id, status, admin_reply, replied_by, replied_at, customer_read_at, created_at')
      .single();

    // Backward-compatible fallback if live DB hasn't applied 20261207000002 optional columns yet
    if (createErr && String(createErr.message || '').toLowerCase().includes('column')) {
      const legacyPayload = {
        ticket_code: ticketCode,
        customer_id: authUser ? authUser.user.id : null,
        requester_name: requesterName,
        requester_email: requesterEmail,
        topic,
        message: [
          rawProductId ? `Product: ${rawProductId}` : '',
          verifiedOrderId ? `Order: ${verifiedOrderId}` : '',
          message,
        ]
          .filter(Boolean)
          .join('\n'),
        status: 'open',
      };
      const retryRes = await serviceClient
        .from('support_requests')
        .insert(legacyPayload)
        .select('id, ticket_code, customer_id, requester_name, requester_email, topic, message, status, admin_reply, replied_at, customer_read_at, created_at')
        .single();
      created = retryRes.data;
      createErr = retryRes.error;
    }

    if (createErr) {
      return jsonResponse({ error: `Failed to submit assistance request: ${createErr.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, request: created }, 200, {}, req);
  }

  if (body.action === 'list_my_support_requests') {
    const auth = await requireAuthenticatedUser(req);
    if ('error' in auth) {
      return jsonResponse({ error: auth.error }, auth.status, {}, req);
    }

    const { data, error } = await serviceClient
      .from('support_requests')
      .select('*')
      .eq('customer_id', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      if (isMissingRelationError(error)) {
        return jsonResponse({ ok: true, requests: [] }, 200, {}, req);
      }
      return jsonResponse({ error: `Failed to load support requests: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, requests: data || [] }, 200, {}, req);
  }

  if (body.action === 'mark_support_reply_read') {
    const auth = await requireAuthenticatedUser(req);
    if ('error' in auth) {
      return jsonResponse({ error: auth.error }, auth.status, {}, req);
    }

    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    if (!UUID_RE.test(requestId)) {
      return jsonResponse({ error: 'Valid requestId is required.' }, 400, {}, req);
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await serviceClient
      .from('support_requests')
      .update({ customer_read_at: now })
      .eq('id', requestId)
      .eq('customer_id', auth.user.id)
      .not('admin_reply', 'is', null)
      .select('id, customer_read_at')
      .maybeSingle();

    if (error) {
      return jsonResponse({ error: `Failed to update read status: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: Boolean(updated), request: updated || null }, 200, {}, req);
  }

  if (body.action === 'get_meta') {
    const adminAuth = await requireVerifiedAdmin(req);
    if ('error' in adminAuth) {
      return jsonResponse({ error: adminAuth.error }, adminAuth.status, {}, req);
    }
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId) {
      return jsonResponse({ error: 'productId is required.' }, 400, {}, req);
    }
    const { data, error } = await serviceClient
      .from('product_deliverables')
      .select('file_name, mime_type, file_size_bytes, storage_bucket, storage_path, external_url, file_data_url')
      .eq('product_id', productId)
      .maybeSingle();

    if (error) {
      return jsonResponse({ error: `Failed to read deliverable metadata: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse(
      {
        ok: true,
        deliverable: data
          ? {
              fileName: data.file_name,
              mimeType: data.mime_type,
              fileSizeBytes: data.file_size_bytes ?? null,
              storageBucket: data.storage_bucket ?? null,
              storagePath: data.storage_path ?? null,
              externalUrl: data.external_url,
              hasBinary: Boolean(data.storage_path || data.file_data_url),
            }
          : null,
      },
      200,
      {},
      req,
    );
  }

  if (body.action === 'upsert') {
    const adminAuth = await requireVerifiedAdmin(req);
    if ('error' in adminAuth) {
      return jsonResponse({ error: adminAuth.error }, adminAuth.status, {}, req);
    }

    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
      return jsonResponse({ error: 'Valid productId is required.' }, 400, {}, req);
    }

    const safeExternalUrl = sanitizeExternalDeliverableUrl(body.externalUrl);
    if (body.externalUrl && !safeExternalUrl) {
      return jsonResponse({ error: 'Deliverable externalUrl must be a valid public HTTPS URL.' }, 400, {}, req);
    }

    let incomingStorageBucket: string | null | undefined = undefined;
    let incomingStoragePath: string | null | undefined = undefined;
    if (body.storagePath !== undefined && body.storagePath !== null) {
      const bucket = typeof body.storageBucket === 'string' ? body.storageBucket.trim() : DELIVERABLES_BUCKET;
      if (bucket !== DELIVERABLES_BUCKET) {
        return jsonResponse({ error: 'Invalid storage bucket.' }, 400, {}, req);
      }
      if (!isSafeStoragePath(body.storagePath) || !body.storagePath.startsWith(`products/${productId}/`)) {
        return jsonResponse({ error: 'Invalid storage file path.' }, 400, {}, req);
      }
      incomingStorageBucket = bucket;
      incomingStoragePath = body.storagePath.trim();
    } else if (body.storagePath === null) {
      incomingStorageBucket = null;
      incomingStoragePath = null;
    }

    if (body.fileSizeBytes !== undefined && body.fileSizeBytes !== null) {
      const size = Number(body.fileSizeBytes);
      if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE_BYTES) {
        return jsonResponse({ error: 'Deliverable file size must be between 1 byte and 50 MB.' }, 400, {}, req);
      }
    }

    if (typeof body.fileDataUrl === 'string' && body.fileDataUrl.length > MAX_LEGACY_DATA_URL_CHARS) {
      return jsonResponse(
        { error: 'Large files must be uploaded via private Supabase Storage rather than inline JSON.' },
        413,
        {},
        req,
      );
    }

    const { data: existing } = await serviceClient
      .from('product_deliverables')
      .select('file_name, mime_type, file_size_bytes, storage_bucket, storage_path, file_data_url, external_url')
      .eq('product_id', productId)
      .maybeSingle();

    if (existing?.storage_bucket && existing?.storage_path) {
      const shouldRemoveOld =
        Boolean(body.clearFile) ||
        (incomingStoragePath !== undefined && incomingStoragePath !== existing.storage_path);
      if (shouldRemoveOld && isSafeStoragePath(existing.storage_path)) {
        try {
          await serviceClient.storage.from(existing.storage_bucket).remove([existing.storage_path]);
        } catch {
          // Best-effort old object cleanup
        }
      }
    }

    const nextStorageBucket = body.clearFile
      ? null
      : incomingStorageBucket !== undefined
        ? incomingStorageBucket
        : existing?.storage_bucket ?? null;

    const nextStoragePath = body.clearFile
      ? null
      : incomingStoragePath !== undefined
        ? incomingStoragePath
        : existing?.storage_path ?? null;

    const nextFileDataUrl = body.clearFile
      ? null
      : nextStoragePath
        ? null
        : body.fileDataUrl !== undefined
          ? body.fileDataUrl
          : existing?.file_data_url ?? null;

    const nextFileName = body.clearFile
      ? null
      : body.fileName !== undefined
        ? body.fileName
        : existing?.file_name ?? null;

    const nextMimeType = body.clearFile
      ? null
      : body.mimeType !== undefined
        ? body.mimeType
        : existing?.mime_type ?? null;

    const nextFileSizeBytes = body.clearFile
      ? null
      : body.fileSizeBytes !== undefined
        ? body.fileSizeBytes
        : existing?.file_size_bytes ?? null;

    const nextExternalUrl =
      body.externalUrl === undefined
        ? existing?.external_url ?? null
        : safeExternalUrl;

    const { error } = await serviceClient.from('product_deliverables').upsert(
      {
        product_id: productId,
        file_name: nextFileName,
        mime_type: nextMimeType,
        file_size_bytes: nextFileSizeBytes,
        storage_bucket: nextStorageBucket,
        storage_path: nextStoragePath,
        file_data_url: nextFileDataUrl,
        external_url: nextExternalUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'product_id' },
    );

    if (error) {
      console.error('[product-deliverable] db_upsert_deliverable', error.code || error.message);
      return jsonResponse({ error: `Failed to save deliverable: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, productId }, 200, {}, req);
  }

  // Guard: never allow named non-download actions to fall through into productId/orderId validation
  if (body.action !== undefined && body.action !== 'download') {
    return jsonResponse(
      { error: `Unsupported deliverable action "${String(body.action)}".` },
      400,
      {},
      req,
    );
  }

  // Customer product download: strictly require authenticated user + verified paid entitlement
  const auth = await requireAuthenticatedUser(req);
  if ('error' in auth) {
    return jsonResponse({ error: auth.error }, auth.status, {}, req);
  }

  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!productId || !orderId) {
    return jsonResponse({ error: 'productId and orderId are required.' }, 400, {}, req);
  }

  const [{ data: order }, { data: lib }, { data: orderItemMatch }] = await Promise.all([
    serviceClient
      .from('orders')
      .select('id, customer_id, payment_status')
      .eq('id', orderId)
      .eq('customer_id', auth.user.id)
      .maybeSingle(),
    serviceClient
      .from('customer_library')
      .select('*')
      .eq('order_id', orderId)
      .eq('product_id', productId)
      .eq('customer_id', auth.user.id)
      .maybeSingle(),
    serviceClient
      .from('order_items')
      .select('id, product_id, product_title')
      .eq('order_id', orderId)
      .eq('product_id', productId)
      .maybeSingle(),
  ]);

  if (!order || order.payment_status !== 'paid' || (!lib && !orderItemMatch)) {
    return jsonResponse(
      {
        error:
          'Confirmed paid order required. This digital edition stays locked until payment is verified.',
      },
      403,
      {},
      req,
    );
  }

  const { data: deliverable, error: delivErr } = await serviceClient
    .from('product_deliverables')
    .select('file_name, mime_type, file_size_bytes, storage_bucket, storage_path, file_data_url, external_url')
    .eq('product_id', productId)
    .maybeSingle();

  if (delivErr) {
    console.error('[product-deliverable] fetch_deliverable', delivErr.code || delivErr.message);
    return jsonResponse(
      { error: `Unable to load deliverable metadata: ${delivErr.message}` },
      500,
      {},
      req,
    );
  }

  const resolution = await resolveDeliverableDownload(
    deliverable,
    productId,
    async (bucket, path, downloadFileName) => {
      const { data: signed, error: signErr } = await serviceClient.storage
        .from(bucket)
        .createSignedUrl(path, 120, {
          download: downloadFileName || true,
        });

      if (signErr || !signed?.signedUrl) {
        const message = signErr?.message || 'Storage file not found';
        const statusCode = (signErr as { statusCode?: unknown } | null)?.statusCode;
        console.error('[product-deliverable] createSignedUrl', {
          productId,
          path,
          message,
        });
        return {
          ok: false,
          message,
          notFound:
            Number(statusCode) === 404 ||
            message.toLowerCase().includes('not found') ||
            message.toLowerCase().includes('object not found'),
        };
      }
      return { ok: true, signedUrl: signed.signedUrl };
    },
  );

  if (resolution.kind === 'storage_error') {
    return jsonResponse(
      {
        ok: false,
        deliverableMissing: true,
        error: resolution.error,
      },
      resolution.status,
      {},
      req,
    );
  }

  return jsonResponse(
    {
      ok: true,
      edition: lib || {
        order_id: order.id,
        product_id: productId,
        customer_id: auth.user.id,
        title: orderItemMatch?.product_title || productId,
      },
      deliverableMissing: resolution.deliverableMissing,
      hasActualFile: resolution.hasActualFile,
      hasExternalUrl: resolution.hasExternalUrl,
      deliverable: deliverable
        ? {
            fileName: resolution.fileName,
            mimeType: resolution.mimeType,
            fileSizeBytes: resolution.fileSizeBytes,
            signedDownloadUrl: resolution.signedDownloadUrl,
            fileDataUrl: resolution.fileDataUrl,
            externalUrl: resolution.externalUrl,
          }
        : null,
    },
    200,
    {},
    req,
  );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected deliverable function error.';
    console.error('[product-deliverable] unhandled', message);
    return jsonResponse({ error: message }, 500, {}, req);
  }
});
