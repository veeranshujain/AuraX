import {
  type Product,
  formatInrPrice,
} from '../data/products';
import {
  type CashbackStatus,
  type OrderCashbackSummary,
  type OrderItem,
  type OrderRecord,
  type OrderStatus,
  type OwnedEdition,
  type RegisteredUser,
  downloadEditionBundle,
} from './storage';
import { type CustomerMessage, getSupabaseClient } from './supabaseCms';

export interface OrderAuditEntry {
  id: string;
  order_id: string;
  actor_type: 'customer' | 'webhook' | 'admin' | 'system';
  actor_id: string | null;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface DbOrderRow {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  product_id: string;
  product_title: string;
  quantity: number;
  original_price: number;
  discount: number;
  final_amount: number;
  currency: 'INR' | 'USD' | 'EUR';
  provider_transaction_id: string | null;
  payment_status: 'pending' | 'paid' | 'failed' | 'rejected' | 'refunded';
  created_at: string;
  paid_at: string | null;
  updated_at: string;
}

export interface DbOrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  product_title: string;
  quantity: number;
  original_unit_price: number;
  discount_percent: number;
  final_unit_price: number;
  line_total: number;
}

export interface DbCustomerLibraryRow {
  id: string;
  customer_id: string;
  order_id: string;
  product_id: string;
  title: string;
  category_label: string;
  short_format: string;
  version: string;
  license_key: string;
  unlocked_at: string;
}

export interface DbCashbackCouponRow {
  id: string;
  code: string;
  cashback_percent: number;
  max_redemptions: number;
  successful_redemptions: number;
  min_purchase_inr: number;
  expires_at: string | null;
  one_per_customer: boolean;
  enabled: boolean;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface CashbackCoupon {
  id: string;
  code: string;
  cashbackPercent: number;
  maxRedemptions: number;
  successfulRedemptions: number;
  minPurchaseInr: number;
  expiresAt: string | null;
  onePerCustomer: boolean;
  enabled: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbOrderCashbackRedemptionRow {
  id: string;
  order_id: string;
  coupon_id: string;
  coupon_code: string;
  customer_id: string;
  upi_id: string;
  paid_amount_inr: number;
  cashback_percent: number;
  cashback_amount_inr: number;
  cashback_status: CashbackStatus;
  payout_reference: string | null;
  admin_note: string | null;
  processed_at: string | null;
  created_at: string;
}

export interface AdminCashbackRedemption extends OrderCashbackSummary {
  orderId: string;
  customerId: string;
}

export interface ProductChapterItem {
  id: string;
  title: string;
}

function mapDbCoupon(row: DbCashbackCouponRow): CashbackCoupon {
  return {
    id: row.id,
    code: row.code,
    cashbackPercent: Number(row.cashback_percent) || 0,
    maxRedemptions: Number(row.max_redemptions) || 1,
    successfulRedemptions: Number(row.successful_redemptions) || 0,
    minPurchaseInr: Number(row.min_purchase_inr) || 0,
    expiresAt: row.expires_at,
    onePerCustomer: Boolean(row.one_per_customer),
    enabled: Boolean(row.enabled),
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDbRedemptionSummary(row: DbOrderCashbackRedemptionRow): OrderCashbackSummary {
  return {
    id: row.id,
    couponId: row.coupon_id,
    couponCode: row.coupon_code,
    upiId: row.upi_id,
    paidAmountInr: Number(row.paid_amount_inr) || 0,
    cashbackPercent: Number(row.cashback_percent) || 0,
    cashbackAmountInr: Number(row.cashback_amount_inr) || 0,
    cashbackStatus: row.cashback_status,
    payoutReference: row.payout_reference || undefined,
    adminNote: row.admin_note || undefined,
    processedAt: row.processed_at || undefined,
    createdAt: row.created_at,
  };
}

export function mapDbStatusToOrderStatus(status: DbOrderRow['payment_status']): OrderStatus {
  switch (status) {
    case 'paid':
      return 'Paid';
    case 'failed':
      return 'Failed';
    case 'rejected':
      return 'Rejected';
    case 'refunded':
      return 'Refunded';
    case 'pending':
    default:
      return 'Pending';
  }
}

async function parseFunctionErrorPayload(
  error: unknown,
  fnName: string,
): Promise<{ payload: Record<string, unknown> | null; httpStatus?: number }> {
  if (!error || typeof error !== 'object') return { payload: null };
  const errName = (error as { name?: string }).name || '';
  const errMessage = (error as { message?: string }).message || '';
  const ctx = (error as { context?: unknown }).context;
  if (ctx && typeof (ctx as Response).clone === 'function') {
    const res = ctx as Response;
    const httpStatus = typeof res.status === 'number' ? res.status : undefined;
    try {
      const parsed = await res.clone().json();
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (httpStatus === 404 && !obj.error) {
          return {
            httpStatus: 404,
            payload: {
              error: `Supabase Edge Function "${fnName}" is not deployed yet on this Supabase project (HTTP 404). Deploy "${fnName}" with --no-verify-jwt before checkout.`,
            },
          };
        }
        return { payload: obj, httpStatus };
      }
    } catch {
      // Fallback if response wasn't JSON
    }
    if (httpStatus === 404) {
      return {
        httpStatus: 404,
        payload: {
          error: `Supabase Edge Function "${fnName}" is not deployed yet on this Supabase project (HTTP 404). Deploy "${fnName}" with --no-verify-jwt before checkout.`,
        },
      };
    }
    if (httpStatus === 502 || httpStatus === 503 || httpStatus === 504) {
      return {
        httpStatus,
        payload: {
          error: `Edge Function "${fnName}" returned gateway error HTTP ${httpStatus}. Verify Edge Function deployment and server secrets in your Supabase project settings.`,
        },
      };
    }
    return { payload: null, httpStatus };
  }
  if (
    errName === 'FunctionsFetchError' ||
    errMessage.toLowerCase().includes('failed to send a request to the edge function')
  ) {
    return {
      httpStatus: 404,
      payload: {
        error: `Could not reach Edge Function "${fnName}". Ensure "${fnName}" is deployed on Supabase (with --no-verify-jwt) and your network connection is active.`,
      },
    };
  }
  return { payload: null };
}

function formatPostgrestTableError(
  err: { code?: string; message?: string },
  tableName: string,
): string {
  const msg = err.message || '';
  if (
    err.code === 'PGRST205' ||
    err.code === '42P01' ||
    msg.toLowerCase().includes('could not find the table') ||
    msg.toLowerCase().includes('does not exist')
  ) {
    return `Database table public.${tableName} is missing (${err.code || 'PGRST205'}).`;
  }
  return `Failed to load ${tableName}: ${msg}`;
}

export function formatInrAmount(amountInr: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(Number(amountInr) || 0));
}

export function mapDbOrderToOrderRecord(
  row: DbOrderRow,
  items: DbOrderItemRow[],
  auditMeta?: { transactionReference?: string; verificationNote?: string },
  redemption?: DbOrderCashbackRedemptionRow | null,
): OrderRecord {
  const mappedItems: OrderItem[] =
    items.length > 0
      ? items.map((it) => ({
          productId: it.product_id,
          title: it.product_title,
          quantity: it.quantity,
          unitPriceUsd: Math.max(1, Math.round(Number(it.final_unit_price) / 85)),
          originalUnitPriceInr: Number(it.original_unit_price),
          finalUnitPriceInr: Number(it.final_unit_price),
          lineTotalInr: Number(it.line_total),
          discountPercent: Number(it.discount_percent),
        }))
      : [
          {
            productId: row.product_id,
            title: row.product_title,
            quantity: row.quantity,
            unitPriceUsd: Math.max(
              1,
              Math.round(Number(row.final_amount) / Math.max(1, row.quantity) / 85),
            ),
            originalUnitPriceInr: Number(row.original_price),
            finalUnitPriceInr: Number(row.final_amount),
            lineTotalInr: Number(row.final_amount),
            discountPercent: 0,
          },
        ];

  return {
    id: row.id,
    createdAt: row.created_at,
    paidAt: row.paid_at || undefined,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    currency: row.currency || 'INR',
    totalFormatted:
      row.currency === 'INR'
        ? formatInrAmount(Number(row.final_amount))
        : formatInrPrice(Number(row.final_amount)),
    originalPriceInr: Number(row.original_price),
    discountInr: Number(row.discount),
    finalAmountInr: Number(row.final_amount),
    status: mapDbStatusToOrderStatus(row.payment_status),
    transactionReference: row.provider_transaction_id || auditMeta?.transactionReference || undefined,
    verificationNote: auditMeta?.verificationNote || undefined,
    cashback: redemption ? mapDbRedemptionSummary(redemption) : undefined,
    items: mappedItems,
  };
}

export function mapDbLibraryToOwnedEdition(row: DbCustomerLibraryRow): OwnedEdition {
  return {
    productId: row.product_id,
    title: row.title,
    categoryLabel: row.category_label || 'Digital Edition',
    shortFormat: row.short_format || 'Digital',
    version: row.version || 'v1.0',
    licenseKey: row.license_key,
    orderId: row.order_id,
    purchasedAt: row.unlocked_at,
  };
}

async function getAccessTokenOrError(): Promise<{ token?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase client is not configured.' };
  }
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) {
    return { error: 'Please sign in to your AuraX account first.' };
  }
  const expiresAtMs = (data.session.expires_at ?? 0) * 1000;
  if (expiresAtMs > 0 && expiresAtMs < Date.now() + 45_000) {
    const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
    if (!refreshErr && refreshed.session?.access_token) {
      return { token: refreshed.session.access_token };
    }
  }
  if (!data.session.access_token) {
    return { error: 'Your session expired. Please sign in again.' };
  }
  return { token: data.session.access_token };
}

export async function fetchCustomerOrdersAndLibrary(): Promise<{
  ok: boolean;
  orders: OrderRecord[];
  library: OwnedEdition[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, orders: [], library: [], error: 'Supabase is not configured.' };
  }

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    return { ok: true, orders: [], library: [] };
  }

  const customerId = sessionData.session.user.id;
  const [{ data: orderRows, error: ordersErr }, { data: libRows, error: libErr }] =
    await Promise.all([
      client
        .from('orders')
        .select('*')
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false }),
      client
        .from('customer_library')
        .select('*')
        .eq('customer_id', customerId)
        .order('unlocked_at', { ascending: false }),
    ]);

  if (ordersErr) {
    return {
      ok: false,
      orders: [],
      library: [],
      error: formatPostgrestTableError(ordersErr, 'orders'),
    };
  }
  if (libErr) {
    return {
      ok: false,
      orders: [],
      library: [],
      error: formatPostgrestTableError(libErr, 'customer_library'),
    };
  }

  const typedOrderRows = (orderRows || []) as DbOrderRow[];
  const orderIds = typedOrderRows.map((o) => o.id);
  const itemsByOrder = new Map<string, DbOrderItemRow[]>();

  const redemptionsByOrder = new Map<string, DbOrderCashbackRedemptionRow>();

  if (orderIds.length > 0) {
    const [{ data: itemRows, error: itemsErr }, { data: redemptionRows }] = await Promise.all([
      client.from('order_items').select('*').in('order_id', orderIds),
      client
        .from('order_cashback_redemptions')
        .select('*')
        .eq('customer_id', customerId)
        .in('order_id', orderIds),
    ]);

    if (itemsErr) {
      return {
        ok: false,
        orders: [],
        library: [],
        error: formatPostgrestTableError(itemsErr, 'order_items'),
      };
    }

    for (const it of (itemRows || []) as DbOrderItemRow[]) {
      const arr = itemsByOrder.get(it.order_id) || [];
      arr.push(it);
      itemsByOrder.set(it.order_id, arr);
    }

    for (const red of (redemptionRows || []) as DbOrderCashbackRedemptionRow[]) {
      redemptionsByOrder.set(red.order_id, red);
    }
  }

  const orders = typedOrderRows.map((row) =>
    mapDbOrderToOrderRecord(
      row,
      itemsByOrder.get(row.id) || [],
      undefined,
      redemptionsByOrder.get(row.id) || null,
    ),
  );
  const library = ((libRows || []) as DbCustomerLibraryRow[]).map(
    mapDbLibraryToOwnedEdition,
  );

  return { ok: true, orders, library };
}

export async function validateCheckoutCoupon(input: {
  items: { productId: string; quantity: number }[];
  couponCode: string;
}): Promise<{
  ok: boolean;
  valid: boolean;
  reason?: string;
  coupon?: {
    id: string;
    code: string;
    cashbackPercent: number;
    minPurchaseInr: number;
    expiresAt: string | null;
    description: string | null;
    expectedCashbackInr: number;
    finalAmountInr: number;
  };
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, valid: false, error: 'Supabase is not configured.' };
  }
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) {
    return { ok: false, valid: false, error: authCheck.error };
  }

  const fnName = 'create-order';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'validate_coupon',
      items: input.items,
      couponCode: input.couponCode.trim().toUpperCase(),
    },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    valid?: boolean;
    reason?: string;
    error?: string;
    coupon?: {
      id: string;
      code: string;
      cashbackPercent: number;
      minPurchaseInr: number;
      expiresAt: string | null;
      description: string | null;
      expectedCashbackInr: number;
      finalAmountInr: number;
    };
  };

  if (error && !payload.reason && !payload.error) {
    return { ok: false, valid: false, error: error.message || 'Unable to validate coupon.' };
  }
  return {
    ok: Boolean(payload.ok),
    valid: Boolean(payload.valid),
    reason: payload.reason || payload.error,
    coupon: payload.coupon,
    error: payload.error,
  };
}

export async function createCheckoutOrder(input: {
  items: { productId: string; quantity: number }[];
  customerName: string;
  customerEmail: string;
  idempotencyKey?: string;
  couponCode?: string;
  upiId?: string;
}): Promise<{
  ok: boolean;
  order?: OrderRecord;
  paymentUrl?: string | null;
  paymentUrlError?: string | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase is not configured.' };
  }

  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) {
    return { ok: false, error: authCheck.error };
  }

  const fnName = 'create-order';
  const { data, error } = await client.functions.invoke(fnName, {
    body: input,
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    order?: DbOrderRow;
    items?: DbOrderItemRow[];
    cashbackRedemption?: DbOrderCashbackRedemptionRow | null;
    paymentUrl?: string | null;
    paymentUrlError?: string | null;
    error?: string;
  };

  if (error && !payload.error) {
    return {
      ok: false,
      error: error.message || 'Failed to record order.',
    };
  }

  if (payload.error || !payload.order) {
    return {
      ok: false,
      error: payload.error || 'Failed to record order.',
    };
  }

  return {
    ok: true,
    order: mapDbOrderToOrderRecord(
      payload.order,
      payload.items || [],
      undefined,
      payload.cashbackRedemption || null,
    ),
    paymentUrl: typeof payload.paymentUrl === 'string' ? payload.paymentUrl : null,
    paymentUrlError:
      typeof payload.paymentUrlError === 'string' ? payload.paymentUrlError : null,
  };
}

export const DELIVERABLES_BUCKET = 'aurax-deliverables';
export const MAX_DELIVERABLE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

const DISALLOWED_DELIVERABLE_EXT_RE = /\.(html?|xhtml|svg|js|mjs|cjs|ts|php|sh|bat|cmd|ps1|vbs)$/i;
const ALLOWED_DELIVERABLE_EXT_RE =
  /\.(pdf|epub|zip|tar\.gz|tgz|txt|md|csv|json|fig|psd|docx|xlsx|pptx|mp3|wav|mp4|dmg|pkg|msi)$/i;

export function formatFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

export function validateDeliverableFile(file: File): { valid: boolean; error?: string } {
  if (!file || !file.name) {
    return { valid: false, error: 'Please select a valid file.' };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Selected file is empty (0 bytes).' };
  }
  if (file.size > MAX_DELIVERABLE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File "${file.name}" (${formatFileSizeLabel(file.size)}) exceeds the 50 MB maximum upload limit. Use an external HTTPS download link for larger archives.`,
    };
  }
  const lowerName = file.name.trim().toLowerCase();
  if (DISALLOWED_DELIVERABLE_EXT_RE.test(lowerName) || !ALLOWED_DELIVERABLE_EXT_RE.test(lowerName)) {
    return {
      valid: false,
      error:
        'Unsupported deliverable file type. Allowed formats: PDF, EPUB, ZIP, TXT, MD, CSV, JSON, FIG, audio/video, or desktop installers.',
    };
  }
  return { valid: true };
}

function sanitizePathSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return cleaned || fallback;
}

export async function uploadPrivateProductDeliverableFile(
  productId: string,
  file: File,
): Promise<{
  ok: boolean;
  bucket?: string;
  path?: string;
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  error?: string;
}> {
  const check = validateDeliverableFile(file);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const safeProdId = sanitizePathSegment(productId, 'edition');
  const safeFileName = sanitizePathSegment(file.name, 'deliverable.pdf');
  const storagePath = `products/${safeProdId}/${Date.now()}-${safeFileName}`;

  const { error } = await client.storage
    .from(DELIVERABLES_BUCKET)
    .upload(storagePath, file, {
      upsert: true,
      contentType: file.type || (safeFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    });

  if (error) {
    const msg = (error.message || '').toLowerCase();
    if (msg.includes('bucket not found') || msg.includes('not found')) {
      return {
        ok: false,
        error:
          'Private Storage bucket "aurax-deliverables" is missing in Supabase. Run migration 20261204000002_private_storage_and_security_hardening.sql first.',
      };
    }
    return {
      ok: false,
      error: `Failed to upload deliverable to private Storage: ${error.message}`,
    };
  }

  return {
    ok: true,
    bucket: DELIVERABLES_BUCKET,
    path: storagePath,
    fileName: file.name,
    mimeType:
      file.type ||
      (safeFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    fileSizeBytes: file.size,
  };
}

export async function adminFetchDeliverableMeta(productId: string): Promise<{
  ok: boolean;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  storagePath?: string | null;
  externalUrl?: string | null;
  hasBinary?: boolean;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'get_meta',
      productId,
    },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    deliverable?: {
      fileName?: string | null;
      fileSizeBytes?: number | null;
      storagePath?: string | null;
      externalUrl?: string | null;
      hasBinary?: boolean;
    } | null;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to load deliverable metadata.' };
  }
  if (payload.error || !payload.ok) {
    return { ok: false, error: payload.error || 'Failed to load deliverable metadata.' };
  }
  return {
    ok: true,
    fileName: payload.deliverable?.fileName ?? null,
    fileSizeBytes: payload.deliverable?.fileSizeBytes ?? null,
    storagePath: payload.deliverable?.storagePath ?? null,
    externalUrl: payload.deliverable?.externalUrl ?? null,
    hasBinary: Boolean(payload.deliverable?.hasBinary),
  };
}

export async function upsertProtectedProductDeliverable(input: {
  productId: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  storageBucket?: string | null;
  storagePath?: string | null;
  externalUrl?: string | null;
  clearFile?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'upsert',
      productId: input.productId,
      fileName: input.fileName === undefined ? undefined : input.fileName,
      mimeType: input.mimeType === undefined ? undefined : input.mimeType,
      fileSizeBytes: input.fileSizeBytes === undefined ? undefined : input.fileSizeBytes,
      storageBucket: input.storageBucket === undefined ? undefined : input.storageBucket,
      storagePath: input.storagePath === undefined ? undefined : input.storagePath,
      externalUrl: input.externalUrl === undefined ? undefined : input.externalUrl,
      clearFile: Boolean(input.clearFile),
    },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as { ok?: boolean; error?: string };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to store protected deliverable.' };
  }
  if (payload.error || !payload.ok) {
    return { ok: false, error: payload.error || 'Failed to save protected product deliverable.' };
  }
  return { ok: true };
}

export async function downloadProtectedEdition(
  edition: OwnedEdition,
  product?: Product,
  customerName?: string,
): Promise<{ ok: boolean; externalUrl?: string | null; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'download',
      productId: edition.productId,
      orderId: edition.orderId,
    },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    deliverable?: {
      fileName?: string | null;
      signedDownloadUrl?: string | null;
      fileDataUrl?: string | null;
      externalUrl?: string | null;
    } | null;
  };

  if (error && !payload.error) {
    return {
      ok: false,
      error: error.message || 'Unable to verify paid entitlement for download.',
    };
  }

  if (payload.error || !payload.ok) {
    return {
      ok: false,
      error: payload.error || 'Order confirmation is required before downloading.',
    };
  }

  const enrichedProduct: Product | undefined = product
    ? {
        ...product,
        digitalFileName: payload.deliverable?.fileName || product.digitalFileName,
        digitalFileDataUrl:
          payload.deliverable?.signedDownloadUrl
            ? undefined
            : payload.deliverable?.fileDataUrl || product.digitalFileDataUrl,
        deliverableExternalUrl: payload.deliverable?.externalUrl || undefined,
      }
    : undefined;

  await downloadEditionBundle(edition, enrichedProduct, customerName, {
    signedDownloadUrl: payload.deliverable?.signedDownloadUrl ?? null,
    fileName: payload.deliverable?.fileName ?? null,
  });
  return {
    ok: true,
    externalUrl: payload.deliverable?.externalUrl ?? null,
  };
}

export async function adminFetchAllOrders(): Promise<{
  ok: boolean;
  orders: OrderRecord[];
  auditLogs: OrderAuditEntry[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, orders: [], auditLogs: [], error: 'Supabase is not configured.' };
  }
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) {
    return { ok: false, orders: [], auditLogs: [], error: authCheck.error };
  }

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list' },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    orders?: DbOrderRow[];
    items?: DbOrderItemRow[];
    auditLogs?: OrderAuditEntry[];
    redemptions?: DbOrderCashbackRedemptionRow[];
    error?: string;
  };

  // Fallback to direct RLS-protected admin queries if admin-orders function returns 404
  if (errDetails.httpStatus === 404) {
    const [
      { data: rlsOrders, error: rlsOrdersErr },
      { data: rlsItems },
      { data: rlsLogs },
      { data: rlsRedemptions },
    ] = await Promise.all([
      client.from('orders').select('*').order('created_at', { ascending: false }).limit(250),
      client.from('order_items').select('*').order('created_at', { ascending: true }),
      client
        .from('order_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
      client.from('order_cashback_redemptions').select('*').limit(500),
    ]);
    if (rlsOrdersErr) {
      return {
        ok: false,
        orders: [],
        auditLogs: [],
        error: formatPostgrestTableError(rlsOrdersErr, 'orders'),
      };
    }
    const itemsMap = new Map<string, DbOrderItemRow[]>();
    for (const it of (rlsItems || []) as DbOrderItemRow[]) {
      const arr = itemsMap.get(it.order_id) || [];
      arr.push(it);
      itemsMap.set(it.order_id, arr);
    }
    const rlsRedMap = new Map<string, DbOrderCashbackRedemptionRow>();
    for (const red of (rlsRedemptions || []) as DbOrderCashbackRedemptionRow[]) {
      rlsRedMap.set(red.order_id, red);
    }
    const rlsAuditMeta = new Map<string, { transactionReference?: string; verificationNote?: string }>();
    for (const log of (rlsLogs || []) as OrderAuditEntry[]) {
      if (log.action !== 'payment_confirmed_unlocked' && log.action !== 'admin_rejected_payment') {
        continue;
      }
      const existingMeta = rlsAuditMeta.get(log.order_id) || {};
      const det = (log.details || {}) as Record<string, unknown>;
      if (!existingMeta.verificationNote && typeof det.note === 'string' && det.note.trim()) {
        existingMeta.verificationNote = det.note.trim();
      }
      if (
        !existingMeta.transactionReference &&
        typeof det.transaction_reference === 'string' &&
        det.transaction_reference.trim()
      ) {
        existingMeta.transactionReference = det.transaction_reference.trim();
      }
      rlsAuditMeta.set(log.order_id, existingMeta);
    }
    return {
      ok: true,
      orders: ((rlsOrders || []) as DbOrderRow[]).map((row) =>
        mapDbOrderToOrderRecord(
          row,
          itemsMap.get(row.id) || [],
          rlsAuditMeta.get(row.id),
          rlsRedMap.get(row.id) || null,
        ),
      ),
      auditLogs: (rlsLogs || []) as OrderAuditEntry[],
    };
  }

  if (error && !payload.error) {
    return {
      ok: false,
      orders: [],
      auditLogs: [],
      error: error.message || 'Failed to load orders from Supabase.',
    };
  }

  if (payload.error) {
    return {
      ok: false,
      orders: [],
      auditLogs: [],
      error: payload.error,
    };
  }

  const itemsByOrder = new Map<string, DbOrderItemRow[]>();
  for (const it of payload.items || []) {
    const arr = itemsByOrder.get(it.order_id) || [];
    arr.push(it);
    itemsByOrder.set(it.order_id, arr);
  }

  const redemptionsByOrder = new Map<string, DbOrderCashbackRedemptionRow>();
  for (const red of payload.redemptions || []) {
    redemptionsByOrder.set(red.order_id, red);
  }

  const auditMetaByOrder = new Map<
    string,
    { transactionReference?: string; verificationNote?: string }
  >();
  for (const log of payload.auditLogs || []) {
    if (log.action !== 'payment_confirmed_unlocked' && log.action !== 'admin_rejected_payment') {
      continue;
    }
    const existingMeta = auditMetaByOrder.get(log.order_id) || {};
    const det = (log.details || {}) as Record<string, unknown>;
    if (!existingMeta.verificationNote && typeof det.note === 'string' && det.note.trim()) {
      existingMeta.verificationNote = det.note.trim();
    }
    if (
      !existingMeta.transactionReference &&
      typeof det.transaction_reference === 'string' &&
      det.transaction_reference.trim()
    ) {
      existingMeta.transactionReference = det.transaction_reference.trim();
    }
    auditMetaByOrder.set(log.order_id, existingMeta);
  }

  return {
    ok: true,
    orders: (payload.orders || []).map((row) =>
      mapDbOrderToOrderRecord(
        row,
        itemsByOrder.get(row.id) || [],
        auditMetaByOrder.get(row.id),
        redemptionsByOrder.get(row.id) || null,
      ),
    ),
    auditLogs: payload.auditLogs || [],
  };
}

export async function adminDecideOrderPayment(input: {
  orderId: string;
  action: 'confirm' | 'reject';
  transactionReference?: string;
  note?: string;
}): Promise<{
  ok: boolean;
  order?: OrderRecord;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: input,
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    order?: DbOrderRow;
    error?: string;
  };

  if (error && !payload.error) {
    return {
      ok: false,
      error: error.message || 'Admin order confirmation failed.',
    };
  }

  if (payload.error || !payload.ok) {
    return {
      ok: false,
      error: payload.error || 'Admin order confirmation rejected.',
    };
  }

  return {
    ok: true,
    order: payload.order ? mapDbOrderToOrderRecord(payload.order, []) : undefined,
  };
}

interface AdminCustomerApiItem {
  userId: string;
  email: string;
  name: string;
  registeredAt: string;
  status: string;
  lastLoginAt: string | null;
  loginCount: number;
  ordersCount: number;
  paidOrdersCount: number;
}

export async function adminFetchRegisteredCustomers(): Promise<{
  ok: boolean;
  customers: RegisteredUser[];
  source: 'edge' | 'rls_fallback';
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, customers: [], source: 'edge', error: 'Supabase is not configured.' };
  }
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) {
    return { ok: false, customers: [], source: 'edge', error: authCheck.error };
  }

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list_customers' },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    customers?: AdminCustomerApiItem[];
    error?: string;
  };

  if (payload.ok && Array.isArray(payload.customers)) {
    return {
      ok: true,
      source: 'edge',
      customers: payload.customers.map((c) => ({
        userId: c.userId,
        name: c.name || c.email.split('@')[0] || 'Customer',
        email: c.email,
        joinedAt: c.registeredAt,
        lastLoginAt: c.lastLoginAt || null,
        loginCount: c.loginCount || 0,
        status: c.status || 'active',
        ordersCount: c.ordersCount || 0,
        paidOrdersCount: c.paidOrdersCount || 0,
        wishlistCount: 0,
      })),
    };
  }

  // Fallback when admin-orders Edge Function hasn't been deployed yet: query customer_profiles + orders via Admin RLS
  if (errDetails.httpStatus === 404) {
    const [{ data: profiles, error: profErr }, { data: orders }] = await Promise.all([
      client
        .from('customer_profiles')
        .select('user_id, email, full_name, status, registered_at, last_login_at, login_count')
        .order('registered_at', { ascending: false }),
      client.from('orders').select('customer_id, customer_email, customer_name, payment_status, created_at'),
    ]);

    const orderStats = new Map<string, { total: number; paid: number; name?: string; email?: string; firstAt: string }>();
    for (const o of orders || []) {
      const cid = String(o.customer_id || o.customer_email || '');
      if (!cid) continue;
      const prev = orderStats.get(cid) || {
        total: 0,
        paid: 0,
        name: o.customer_name || undefined,
        email: o.customer_email || undefined,
        firstAt: o.created_at,
      };
      prev.total += 1;
      if (o.payment_status === 'paid') prev.paid += 1;
      if (o.created_at && o.created_at < prev.firstAt) prev.firstAt = o.created_at;
      orderStats.set(cid, prev);
    }

    if (!profErr && Array.isArray(profiles) && profiles.length > 0) {
      const seen = new Set<string>();
      const combined: RegisteredUser[] = profiles.map((p) => {
        seen.add(p.user_id);
        const st = orderStats.get(p.user_id);
        return {
          userId: p.user_id,
          name: p.full_name || p.email.split('@')[0],
          email: p.email,
          joinedAt: p.registered_at,
          lastLoginAt: p.last_login_at || null,
          loginCount: p.login_count || 0,
          status: p.status || 'active',
          ordersCount: st?.total || 0,
          paidOrdersCount: st?.paid || 0,
          wishlistCount: 0,
        };
      });
      for (const [cid, st] of orderStats.entries()) {
        if (!seen.has(cid) && st.email) {
          combined.push({
            userId: cid,
            name: st.name || st.email.split('@')[0],
            email: st.email,
            joinedAt: st.firstAt,
            lastLoginAt: null,
            loginCount: 0,
            status: 'active',
            ordersCount: st.total,
            paidOrdersCount: st.paid,
            wishlistCount: 0,
          });
        }
      }
      return { ok: true, customers: combined, source: 'rls_fallback' };
    }

    // Derive from existing orders at minimum if customer_profiles table isn't created yet
    const derivedFromOrders: RegisteredUser[] = Array.from(orderStats.entries())
      .filter(([, st]) => Boolean(st.email))
      .map(([cid, st]) => ({
        userId: cid,
        name: st.name || (st.email || 'Customer').split('@')[0],
        email: st.email || '',
        joinedAt: st.firstAt,
        lastLoginAt: null,
        loginCount: 0,
        status: 'active',
        ordersCount: st.total,
        paidOrdersCount: st.paid,
        wishlistCount: 0,
      }));
    return {
      ok: true,
      customers: derivedFromOrders,
      source: 'rls_fallback',
      error: profErr
        ? 'Deploy admin-orders & run the SQL migration to see all registered accounts beyond order history.'
        : undefined,
    };
  }

  return {
    ok: false,
    customers: [],
    source: 'edge',
    error: payload.error || error?.message || 'Failed to load registered customer accounts.',
  };
}

export async function fetchProductChapters(productId: string): Promise<{
  ok: boolean;
  hasChapterConfig: boolean;
  unlocked: boolean;
  totalCount: number;
  visibleBeforePurchase: number;
  chapters: ProductChapterItem[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      hasChapterConfig: false,
      unlocked: false,
      totalCount: 0,
      visibleBeforePurchase: 3,
      chapters: [],
      error: 'Supabase is not configured.',
    };
  }

  let headers: Record<string, string> | undefined;
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.access_token) {
    headers = { Authorization: `Bearer ${sessionData.session.access_token}` };
  }

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'get_chapters', productId },
    headers,
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    hasChapterConfig?: boolean;
    unlocked?: boolean;
    totalCount?: number;
    visibleBeforePurchase?: number;
    chapters?: ProductChapterItem[];
    error?: string;
  };

  if (error || !payload.ok) {
    return {
      ok: false,
      hasChapterConfig: false,
      unlocked: false,
      totalCount: 0,
      visibleBeforePurchase: 3,
      chapters: [],
      error: payload.error || error?.message || 'Unable to load chapter preview.',
    };
  }

  return {
    ok: true,
    hasChapterConfig: Boolean(payload.hasChapterConfig),
    unlocked: Boolean(payload.unlocked),
    totalCount: Number(payload.totalCount ?? 0),
    visibleBeforePurchase: Number(payload.visibleBeforePurchase ?? 3),
    chapters: Array.isArray(payload.chapters) ? payload.chapters : [],
  };
}

export async function adminUpsertProductChapters(input: {
  productId: string;
  chapters: ProductChapterItem[];
  visibleBeforePurchase: number;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'upsert_chapters',
      productId: input.productId,
      chapters: input.chapters,
      visibleBeforePurchase: input.visibleBeforePurchase,
    },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as { ok?: boolean; error?: string };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to save product chapters.' };
  }
  if (!payload.ok || payload.error) {
    return { ok: false, error: payload.error || 'Failed to save product chapters.' };
  }
  return { ok: true };
}

export async function adminFetchCoupons(): Promise<{
  ok: boolean;
  coupons: CashbackCoupon[];
  redemptions: AdminCashbackRedemption[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, coupons: [], redemptions: [], error: 'Supabase is not configured.' };
  }
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) {
    return { ok: false, coupons: [], redemptions: [], error: authCheck.error };
  }

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list_coupons' },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    coupons?: DbCashbackCouponRow[];
    redemptions?: DbOrderCashbackRedemptionRow[];
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, coupons: [], redemptions: [], error: error.message || 'Failed to load coupons.' };
  }
  if (payload.error || !payload.ok) {
    return { ok: false, coupons: [], redemptions: [], error: payload.error || 'Failed to load coupons.' };
  }

  return {
    ok: true,
    coupons: (payload.coupons || []).map(mapDbCoupon),
    redemptions: (payload.redemptions || []).map((r) => ({
      ...mapDbRedemptionSummary(r),
      orderId: r.order_id,
      customerId: r.customer_id,
    })),
  };
}

export async function adminUpsertCoupon(input: {
  couponId?: string;
  code: string;
  cashbackPercent: number;
  maxRedemptions: number;
  minPurchaseInr: number;
  expiresAt?: string | null;
  onePerCustomer: boolean;
  enabled: boolean;
  description?: string | null;
}): Promise<{ ok: boolean; coupon?: CashbackCoupon; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'upsert_coupon',
      ...input,
    },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    coupon?: DbCashbackCouponRow;
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to save coupon.' };
  }
  if (payload.error || !payload.ok || !payload.coupon) {
    return { ok: false, error: payload.error || 'Failed to save coupon.' };
  }
  return { ok: true, coupon: mapDbCoupon(payload.coupon) };
}

export async function adminDeleteCoupon(couponId: string): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'delete_coupon', couponId },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as { ok?: boolean; error?: string };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to delete coupon.' };
  }
  if (payload.error || !payload.ok) {
    return { ok: false, error: payload.error || 'Failed to delete coupon.' };
  }
  return { ok: true };
}

export async function adminUpdateOrderCashbackStatus(input: {
  orderId: string;
  cashbackStatus: CashbackStatus;
  payoutReference?: string;
  adminNote?: string;
}): Promise<{ ok: boolean; redemption?: OrderCashbackSummary; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'update_cashback_status',
      orderId: input.orderId,
      cashbackStatus: input.cashbackStatus,
      payoutReference: input.payoutReference,
      adminNote: input.adminNote,
    },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    redemption?: DbOrderCashbackRedemptionRow;
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to update cashback status.' };
  }
  if (payload.error || !payload.ok || !payload.redemption) {
    return { ok: false, error: payload.error || 'Failed to update cashback status.' };
  }
  return { ok: true, redemption: mapDbRedemptionSummary(payload.redemption) };
}

interface DbCustomerMessageApiRow {
  id: string;
  recipient_user_id: string;
  sender_admin_id: string | null;
  subject: string;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

function mapDbCustomerMessage(r: DbCustomerMessageApiRow): CustomerMessage {
  return {
    id: r.id,
    recipientUserId: r.recipient_user_id,
    senderAdminId: r.sender_admin_id,
    subject: r.subject,
    body: r.body,
    isRead: Boolean(r.is_read),
    readAt: r.read_at,
    createdAt: r.created_at,
  };
}

export async function adminFetchCustomerMessages(): Promise<{
  ok: boolean;
  messages: CustomerMessage[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, messages: [], error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, messages: [], error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list_messages' },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    messages?: DbCustomerMessageApiRow[];
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, messages: [], error: error.message || 'Failed to load messages.' };
  }
  if (payload.error || !payload.ok) {
    return { ok: false, messages: [], error: payload.error || 'Failed to load messages.' };
  }
  return {
    ok: true,
    messages: (payload.messages || []).map(mapDbCustomerMessage),
  };
}

export async function adminSendCustomerMessage(input: {
  recipientUserId: string;
  subject: string;
  body: string;
}): Promise<{ ok: boolean; message?: CustomerMessage; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'send_message', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    message?: DbCustomerMessageApiRow;
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to send message.' };
  }
  if (payload.error || !payload.ok || !payload.message) {
    return { ok: false, error: payload.error || 'Failed to send message.' };
  }
  return { ok: true, message: mapDbCustomerMessage(payload.message) };
}

export async function adminUpdateCustomerMessage(input: {
  messageId: string;
  subject: string;
  body: string;
}): Promise<{ ok: boolean; message?: CustomerMessage; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'update_message', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    message?: DbCustomerMessageApiRow;
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to update message.' };
  }
  if (payload.error || !payload.ok || !payload.message) {
    return { ok: false, error: payload.error || 'Failed to update message.' };
  }
  return { ok: true, message: mapDbCustomerMessage(payload.message) };
}

export async function adminDeleteCustomerMessage(messageId: string): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'delete_message', messageId },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as { ok?: boolean; error?: string };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to delete message.' };
  }
  if (payload.error || !payload.ok) {
    return { ok: false, error: payload.error || 'Failed to delete message.' };
  }
  return { ok: true };
}

