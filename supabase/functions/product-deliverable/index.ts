import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import {
  getServiceClient,
  requireAuthenticatedUser,
  requireVerifiedAdmin,
} from '../_shared/supabaseAdmin.ts';

const DELIVERABLES_BUCKET = 'aurax-deliverables';
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_LEGACY_DATA_URL_CHARS = 2_000_000;
const SAFE_STORAGE_PATH_RE = /^products\/[a-zA-Z0-9_-]{1,80}\/[a-zA-Z0-9._-]{1,180}$/;

function isSafeStoragePath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//')) return false;
  return SAFE_STORAGE_PATH_RE.test(trimmed);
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

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  let body: {
    action?: 'upsert' | 'download' | 'get_meta';
    productId?: string;
    orderId?: string;
    fileName?: string | null;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    storageBucket?: string | null;
    storagePath?: string | null;
    fileDataUrl?: string | null;
    externalUrl?: string | null;
    clearFile?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const serviceClient = getServiceClient();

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

    // Clean up replaced or cleared private Storage object if different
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

  // Customer download: strictly require authenticated user + verified paid entitlement
  const auth = await requireAuthenticatedUser(req);
  if ('error' in auth) {
    return jsonResponse({ error: auth.error }, auth.status, {}, req);
  }

  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!productId || !orderId) {
    return jsonResponse({ error: 'productId and orderId are required.' }, 400, {}, req);
  }

  const [{ data: order }, { data: lib }] = await Promise.all([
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
  ]);

  if (!order || order.payment_status !== 'paid' || !lib) {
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

  const { data: deliverable } = await serviceClient
    .from('product_deliverables')
    .select('file_name, mime_type, file_size_bytes, storage_bucket, storage_path, file_data_url, external_url')
    .eq('product_id', productId)
    .maybeSingle();

  let signedDownloadUrl: string | null = null;
  if (
    deliverable?.storage_bucket === DELIVERABLES_BUCKET &&
    isSafeStoragePath(deliverable.storage_path)
  ) {
    const { data: signed, error: signErr } = await serviceClient.storage
      .from(deliverable.storage_bucket)
      .createSignedUrl(deliverable.storage_path, 120, {
        download: deliverable.file_name || true,
      });

    if (signErr || !signed?.signedUrl) {
      return jsonResponse(
        { error: `Unable to generate protected download link: ${signErr?.message || 'Storage error'}` },
        500,
        {},
        req,
      );
    }
    signedDownloadUrl = signed.signedUrl;
  }

  return jsonResponse(
    {
      ok: true,
      edition: lib,
      deliverable: deliverable
        ? {
            fileName: deliverable.file_name,
            mimeType: deliverable.mime_type,
            fileSizeBytes: deliverable.file_size_bytes ?? null,
            signedDownloadUrl,
            fileDataUrl: signedDownloadUrl ? null : deliverable.file_data_url,
            externalUrl: deliverable.external_url,
          }
        : null,
    },
    200,
    {},
    req,
  );
});
