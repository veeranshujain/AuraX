import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import {
  getServiceClient,
  requireAuthenticatedUser,
  requireVerifiedAdmin,
} from '../_shared/supabaseAdmin.ts';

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
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  let body: {
    action?: 'upsert' | 'download' | 'get_meta';
    productId?: string;
    orderId?: string;
    fileName?: string | null;
    mimeType?: string | null;
    fileDataUrl?: string | null;
    externalUrl?: string | null;
    clearFile?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const serviceClient = getServiceClient();

  if (body.action === 'get_meta') {
    const adminAuth = await requireVerifiedAdmin(req);
    if ('error' in adminAuth) {
      return jsonResponse({ error: adminAuth.error }, adminAuth.status);
    }
    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId) {
      return jsonResponse({ error: 'productId is required.' }, 400);
    }
    const { data, error } = await serviceClient
      .from('product_deliverables')
      .select('file_name, mime_type, external_url, file_data_url')
      .eq('product_id', productId)
      .maybeSingle();

    if (error) {
      return jsonResponse({ error: `Failed to read deliverable metadata: ${error.message}` }, 500);
    }

    return jsonResponse({
      ok: true,
      deliverable: data
        ? {
            fileName: data.file_name,
            mimeType: data.mime_type,
            externalUrl: data.external_url,
            hasBinary: Boolean(data.file_data_url),
          }
        : null,
    });
  }

  if (body.action === 'upsert') {
    const adminAuth = await requireVerifiedAdmin(req);
    if ('error' in adminAuth) {
      return jsonResponse({ error: adminAuth.error }, adminAuth.status);
    }

    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    if (!productId) {
      return jsonResponse({ error: 'productId is required.' }, 400);
    }

    const safeExternalUrl = sanitizeExternalDeliverableUrl(body.externalUrl);
    if (body.externalUrl && !safeExternalUrl) {
      return jsonResponse({ error: 'Deliverable externalUrl must be a valid HTTPS URL.' }, 400);
    }

    const { data: existing } = await serviceClient
      .from('product_deliverables')
      .select('file_name, mime_type, file_data_url, external_url')
      .eq('product_id', productId)
      .maybeSingle();

    const nextFileDataUrl = body.clearFile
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

    const nextExternalUrl =
      body.externalUrl === undefined
        ? existing?.external_url ?? null
        : safeExternalUrl;

    const { error } = await serviceClient.from('product_deliverables').upsert(
      {
        product_id: productId,
        file_name: nextFileName,
        mime_type: nextMimeType,
        file_data_url: nextFileDataUrl,
        external_url: nextExternalUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'product_id' },
    );

    if (error) {
      console.error('[product-deliverable] db_upsert_deliverable', error.code || error.message);
      return jsonResponse({ error: `Failed to save deliverable: ${error.message}` }, 500);
    }

    return jsonResponse({ ok: true, productId });
  }

  // Customer download: strictly require authenticated user + verified paid entitlement
  const auth = await requireAuthenticatedUser(req);
  if ('error' in auth) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!productId || !orderId) {
    return jsonResponse({ error: 'productId and orderId are required.' }, 400);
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
    );
  }

  const { data: deliverable } = await serviceClient
    .from('product_deliverables')
    .select('file_name, mime_type, file_data_url, external_url')
    .eq('product_id', productId)
    .maybeSingle();

  return jsonResponse({
    ok: true,
    edition: lib,
    deliverable: deliverable
      ? {
          fileName: deliverable.file_name,
          mimeType: deliverable.mime_type,
          fileDataUrl: deliverable.file_data_url,
          externalUrl: deliverable.external_url,
        }
      : null,
  });
});
