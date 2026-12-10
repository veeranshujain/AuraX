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
  downloadPrimaryDeliverableFile,
  triggerSignedOrBinaryDownload,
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
  archived_at?: string | null;
  archived_by?: string | null;
  archive_reason?: string | null;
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
  description?: string;
  sortOrder?: number;
  fileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  storageBucket?: string | null;
  storagePath?: string | null;
  externalUrl?: string | null;
  hasFile?: boolean;
  clearFile?: boolean;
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
    archivedAt: row.archived_at || undefined,
    archiveReason: row.archive_reason || undefined,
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
  _customerName?: string,
): Promise<{
  ok: boolean;
  deliverableMissing?: boolean;
  fileName?: string | null;
  externalUrl?: string | null;
  error?: string;
}> {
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
    deliverableMissing?: boolean;
    hasActualFile?: boolean;
    hasExternalUrl?: boolean;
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
      deliverableMissing: Boolean(payload.deliverableMissing),
      error: error.message || 'Unable to verify paid entitlement for download.',
    };
  }

  if (payload.error || !payload.ok) {
    return {
      ok: false,
      deliverableMissing: Boolean(payload.deliverableMissing),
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
            : payload.deliverable?.fileDataUrl || undefined,
        deliverableExternalUrl: payload.deliverable?.externalUrl || undefined,
      }
    : undefined;

  const primaryRes = await downloadPrimaryDeliverableFile(edition, enrichedProduct, {
    signedDownloadUrl: payload.deliverable?.signedDownloadUrl ?? null,
    fileName: payload.deliverable?.fileName ?? null,
  });

  const externalUrl = payload.deliverable?.externalUrl ?? null;

  if (!primaryRes.downloaded && !externalUrl) {
    return {
      ok: false,
      deliverableMissing: true,
      error:
        'No downloadable PDF/ZIP file has been uploaded by Admin for this edition yet. You can still download your verified License (.txt) separately.',
    };
  }

  return {
    ok: true,
    deliverableMissing: false,
    fileName: primaryRes.downloaded ? primaryRes.fileName : null,
    externalUrl,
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
  isAdminAccount?: boolean;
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
        isAdminAccount: Boolean(c.isAdminAccount),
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

export async function uploadPrivateProductChapterFile(
  productId: string,
  chapterId: string,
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
  const safeChapterId = sanitizePathSegment(chapterId, 'chapter');
  const safeFileName = sanitizePathSegment(file.name, 'chapter.pdf');
  const storagePath = `products/${safeProdId}/chapters/${safeChapterId}/${Date.now()}-${safeFileName}`;

  const { error } = await client.storage
    .from(DELIVERABLES_BUCKET)
    .upload(storagePath, file, {
      upsert: true,
      contentType:
        file.type ||
        (safeFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    });

  if (error) {
    return {
      ok: false,
      error: `Failed to upload chapter file to private Storage: ${error.message}`,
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

export async function downloadProtectedChapterFile(
  productId: string,
  chapterId: string,
): Promise<{
  ok: boolean;
  deliverableMissing?: boolean;
  fileName?: string | null;
  externalUrl?: string | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: {
      action: 'download_chapter',
      productId,
      chapterId,
    },
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
    },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    deliverableMissing?: boolean;
    deliverable?: {
      fileName?: string | null;
      signedDownloadUrl?: string | null;
      externalUrl?: string | null;
    } | null;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Unable to download chapter file.' };
  }
  if (!payload.ok || payload.error) {
    return { ok: false, error: payload.error || 'Chapter download access denied.' };
  }

  if (payload.deliverableMissing || !payload.deliverable) {
    return {
      ok: false,
      deliverableMissing: true,
      error: 'No downloadable file has been attached to this chapter yet.',
    };
  }

  const fileName = payload.deliverable.fileName || `${chapterId}.pdf`;
  if (payload.deliverable.signedDownloadUrl) {
    await triggerSignedOrBinaryDownload(payload.deliverable.signedDownloadUrl, fileName);
    return {
      ok: true,
      fileName,
      externalUrl: payload.deliverable.externalUrl ?? null,
    };
  }

  return {
    ok: true,
    fileName,
    externalUrl: payload.deliverable.externalUrl ?? null,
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
      visibleBeforePurchase: 2,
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
      visibleBeforePurchase: 2,
      chapters: [],
      error: payload.error || error?.message || 'Unable to load chapter preview.',
    };
  }

  return {
    ok: true,
    hasChapterConfig: Boolean(payload.hasChapterConfig),
    unlocked: Boolean(payload.unlocked),
    totalCount: Number(payload.totalCount ?? 0),
    visibleBeforePurchase: Number(payload.visibleBeforePurchase ?? 2),
    chapters: Array.isArray(payload.chapters) ? payload.chapters : [],
  };
}

export async function adminUpsertProductChapters(input: {
  productId: string;
  chapters: ProductChapterItem[];
  visibleBeforePurchase: number;
}): Promise<{ ok: boolean; chapters?: ProductChapterItem[]; error?: string }> {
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
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    chapters?: ProductChapterItem[];
    error?: string;
  };

  if (error && !payload.error) {
    return { ok: false, error: error.message || 'Failed to save product chapters.' };
  }
  if (!payload.ok || payload.error) {
    return { ok: false, error: payload.error || 'Failed to save product chapters.' };
  }
  return { ok: true, chapters: Array.isArray(payload.chapters) ? payload.chapters : undefined };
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

export interface StorefrontReviewItem {
  id: string;
  productId: string;
  author: string;
  rating: number;
  comment: string;
  isAdminCurated: boolean;
  sortOrder: number;
  createdAt: string;
  isOwnReview?: boolean;
}

export interface StorefrontReviewsResult {
  ok: boolean;
  productId: string;
  totalCount: number;
  visibleCount: number;
  lockedCount: number;
  averageRating: number;
  displayReviewCount?: number | null;
  displayRating?: number | null;
  unlockedForCustomer: boolean;
  visibleReviewLimit: number | null;
  reviews: StorefrontReviewItem[];
  error?: string;
}

export interface AdminReviewRow {
  id: string;
  productId: string;
  customerId: string | null;
  author: string;
  rating: number;
  comment: string;
  isAdminCurated: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface ProductReviewSettingsRow {
  productId: string;
  visibleReviewCount: number | null;
  displayReviewCount: number | null;
  displayRating: number | null;
  updatedAt: string;
}

export interface CustomerReviewUnlockRow {
  id: string;
  customerId: string;
  productId: string;
  unlocked: boolean;
  unlockedBy: string | null;
  unlockedAt: string;
  updatedAt: string;
}

export async function fetchStorefrontProductReviews(
  productId: string,
): Promise<StorefrontReviewsResult> {
  const empty: StorefrontReviewsResult = {
    ok: false,
    productId,
    totalCount: 0,
    visibleCount: 0,
    lockedCount: 0,
    averageRating: 0,
    displayRating: null,
    unlockedForCustomer: false,
    visibleReviewLimit: null,
    reviews: [],
  };

  const client = getSupabaseClient();
  if (!client) return { ...empty, error: 'Supabase is not configured.' };

  let headers: Record<string, string> | undefined;
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.access_token) {
    headers = { Authorization: `Bearer ${sessionData.session.access_token}` };
  }

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'get_reviews', productId },
    headers,
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  if (errDetails.httpStatus === 404) {
    // Fallback to SECURITY DEFINER RPC when Edge Function is not deployed yet
    const { data: rpcData, error: rpcErr } = await client.rpc('get_storefront_product_reviews', {
      p_product_id: productId,
    });
    if (rpcErr || !rpcData) {
      return { ...empty, error: rpcErr?.message || 'Unable to load product reviews.' };
    }
    const rpcObj = rpcData as {
      ok?: boolean;
      totalCount?: number;
      visibleCount?: number;
      lockedCount?: number;
      averageRating?: number;
      displayReviewCount?: number | null;
      displayRating?: number | null;
      unlockedForCustomer?: boolean;
      visibleReviewLimit?: number | null;
      reviews?: Array<{
        id: string;
        product_id: string;
        author: string;
        rating: number;
        comment: string;
        is_admin_curated: boolean;
        sort_order: number;
        created_at: string;
        is_own_review?: boolean;
      }>;
    };
    const mapped: StorefrontReviewItem[] = (rpcObj.reviews || []).map((r) => ({
      id: r.id,
      productId: r.product_id,
      author: r.author,
      rating: Number(r.rating) || 5,
      comment: r.comment,
      isAdminCurated: Boolean(r.is_admin_curated),
      sortOrder: Number(r.sort_order || 0),
      createdAt: r.created_at,
      isOwnReview: Boolean(r.is_own_review),
    }));
    return {
      ok: true,
      productId,
      totalCount: Number(rpcObj.totalCount ?? mapped.length),
      visibleCount: mapped.length,
      lockedCount: Number(rpcObj.lockedCount ?? 0),
      averageRating: Number(rpcObj.averageRating ?? 0),
      displayReviewCount:
        typeof rpcObj.displayReviewCount === 'number' && Number.isFinite(rpcObj.displayReviewCount)
          ? rpcObj.displayReviewCount
          : null,
      displayRating:
        typeof rpcObj.displayRating === 'number' && Number.isFinite(rpcObj.displayRating)
          ? rpcObj.displayRating
          : null,
      unlockedForCustomer: Boolean(rpcObj.unlockedForCustomer),
      visibleReviewLimit:
        rpcObj.visibleReviewLimit === undefined ? null : rpcObj.visibleReviewLimit,
      reviews: mapped,
    };
  }

  const payload = (data || errDetails.payload || {}) as Partial<StorefrontReviewsResult> & {
    error?: string;
  };
  if (error || !payload.ok) {
    return { ...empty, error: payload.error || error?.message || 'Failed to load reviews.' };
  }

  return {
    ok: true,
    productId,
    totalCount: Number(payload.totalCount ?? 0),
    visibleCount: Number(payload.visibleCount ?? 0),
    lockedCount: Number(payload.lockedCount ?? 0),
    averageRating: Number(payload.averageRating ?? 0),
    displayReviewCount:
      typeof payload.displayReviewCount === 'number' && Number.isFinite(payload.displayReviewCount)
        ? payload.displayReviewCount
        : null,
    displayRating:
      typeof payload.displayRating === 'number' && Number.isFinite(payload.displayRating)
        ? payload.displayRating
        : null,
    unlockedForCustomer: Boolean(payload.unlockedForCustomer),
    visibleReviewLimit:
      payload.visibleReviewLimit === undefined ? null : payload.visibleReviewLimit,
    reviews: Array.isArray(payload.reviews) ? payload.reviews : [],
  };
}

function normalizeAdminActionError(raw: string | undefined, fallback: string): string {
  const msg = raw || fallback;
  if (msg === 'Unsupported admin action.') {
    return 'The deployed "admin-orders" Supabase Edge Function does not yet include review management actions. Deploy the updated "admin-orders" function to Supabase and retry.';
  }
  return msg;
}

export async function adminFetchReviewsWorkspace(productId?: string): Promise<{
  ok: boolean;
  reviews: AdminReviewRow[];
  settings: ProductReviewSettingsRow[];
  unlocks: CustomerReviewUnlockRow[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, reviews: [], settings: [], unlocks: [], error: 'Supabase is not configured.' };
  }
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) {
    return { ok: false, reviews: [], settings: [], unlocks: [], error: authCheck.error };
  }

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list_product_reviews', productId: productId || undefined },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    reviews?: Array<{
      id: string;
      product_id: string;
      customer_id: string | null;
      author: string;
      rating: number;
      comment: string;
      is_admin_curated: boolean;
      sort_order: number;
      created_at: string;
    }>;
    settings?: Array<{
      product_id: string;
      visible_review_count: number | null;
      display_review_count: number | null;
      display_rating: number | null;
      updated_at: string;
    }>;
    unlocks?: Array<{
      id: string;
      customer_id: string;
      product_id: string;
      unlocked: boolean;
      unlocked_by: string | null;
      unlocked_at: string;
      updated_at: string;
    }>;
  };

  if (error && !payload.error) {
    return { ok: false, reviews: [], settings: [], unlocks: [], error: error.message };
  }
  if (!payload.ok || payload.error) {
    return {
      ok: false,
      reviews: [],
      settings: [],
      unlocks: [],
      error: normalizeAdminActionError(payload.error, 'Failed to load reviews workspace.'),
    };
  }

  return {
    ok: true,
    reviews: (payload.reviews || []).map((r) => ({
      id: r.id,
      productId: r.product_id,
      customerId: r.customer_id,
      author: r.author,
      rating: Number(r.rating) || 5,
      comment: r.comment,
      isAdminCurated: Boolean(r.is_admin_curated),
      sortOrder: Number(r.sort_order || 0),
      createdAt: r.created_at,
    })),
    settings: (payload.settings || []).map((s) => ({
      productId: s.product_id,
      visibleReviewCount: s.visible_review_count,
      displayReviewCount: s.display_review_count,
      displayRating: s.display_rating !== null ? Number(s.display_rating) : null,
      updatedAt: s.updated_at,
    })),
    unlocks: (payload.unlocks || []).map((u) => ({
      id: u.id,
      customerId: u.customer_id,
      productId: u.product_id,
      unlocked: Boolean(u.unlocked),
      unlockedBy: u.unlocked_by,
      unlockedAt: u.unlocked_at,
      updatedAt: u.updated_at,
    })),
  };
}

export async function adminSaveManagedReview(input: {
  reviewId?: string;
  productId: string;
  author: string;
  rating: number;
  comment: string;
  createdAt?: string;
  sortOrder?: number;
}): Promise<{ ok: boolean; review?: AdminReviewRow; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'save_product_review', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    review?: {
      id: string;
      product_id: string;
      customer_id: string | null;
      author: string;
      rating: number;
      comment: string;
      is_admin_curated: boolean;
      sort_order: number;
      created_at: string;
    };
  };

  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok || !payload.review) {
    return { ok: false, error: normalizeAdminActionError(payload.error, 'Failed to save review.') };
  }

  const r = payload.review;
  return {
    ok: true,
    review: {
      id: r.id,
      productId: r.product_id,
      customerId: r.customer_id,
      author: r.author,
      rating: Number(r.rating) || 5,
      comment: r.comment,
      isAdminCurated: Boolean(r.is_admin_curated),
      sortOrder: Number(r.sort_order || 0),
      createdAt: r.created_at,
    },
  };
}

export async function adminDeleteManagedReview(
  reviewId: string,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'delete_product_review', reviewId },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as { ok?: boolean; error?: string };
  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok) {
    return { ok: false, error: normalizeAdminActionError(payload.error, 'Failed to delete review.') };
  }
  return { ok: true };
}

export async function adminReorderManagedReviews(
  productId: string,
  orderedIds: string[],
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'reorder_product_reviews', productId, orderedIds },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as { ok?: boolean; error?: string };
  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok) {
    return { ok: false, error: normalizeAdminActionError(payload.error, 'Failed to reorder reviews.') };
  }
  return { ok: true };
}

export async function adminSaveReviewVisibilitySettings(input: {
  productId: string;
  visibleReviewCount: number | null;
  displayReviewCount?: number | null;
  displayRating?: number | null;
}): Promise<{ ok: boolean; setting?: ProductReviewSettingsRow; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'save_review_settings', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    setting?: {
      product_id: string;
      visible_review_count: number | null;
      display_review_count: number | null;
      display_rating: number | null;
      updated_at: string;
    };
  };
  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok || !payload.setting) {
    return {
      ok: false,
      error: normalizeAdminActionError(payload.error, 'Failed to save review visibility settings.'),
    };
  }
  return {
    ok: true,
    setting: {
      productId: payload.setting.product_id,
      visibleReviewCount: payload.setting.visible_review_count,
      displayReviewCount: payload.setting.display_review_count,
      displayRating:
        payload.setting.display_rating !== null ? Number(payload.setting.display_rating) : null,
      updatedAt: payload.setting.updated_at,
    },
  };
}

export async function adminSetCustomerReviewUnlock(input: {
  customerId: string;
  productId: string;
  unlocked: boolean;
}): Promise<{ ok: boolean; unlock?: CustomerReviewUnlockRow; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'set_customer_review_unlock', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    unlock?: {
      id: string;
      customer_id: string;
      product_id: string;
      unlocked: boolean;
      unlocked_by: string | null;
      unlocked_at: string;
      updated_at: string;
    };
  };
  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok || !payload.unlock) {
    return {
      ok: false,
      error: normalizeAdminActionError(payload.error, 'Failed to update customer review unlock.'),
    };
  }
  return {
    ok: true,
    unlock: {
      id: payload.unlock.id,
      customerId: payload.unlock.customer_id,
      productId: payload.unlock.product_id,
      unlocked: Boolean(payload.unlock.unlocked),
      unlockedBy: payload.unlock.unlocked_by,
      unlockedAt: payload.unlock.unlocked_at,
      updatedAt: payload.unlock.updated_at,
    },
  };
}

export interface SupportRequestRecord {
  id: string;
  ticketCode: string;
  customerId: string | null;
  requesterName: string;
  requesterEmail: string;
  topic: string;
  message: string;
  productId: string | null;
  orderId: string | null;
  status: 'open' | 'in_progress' | 'resolved';
  adminReply: string | null;
  repliedBy: string | null;
  repliedAt: string | null;
  customerReadAt: string | null;
  createdAt: string;
}

interface DbSupportRequestApiRow {
  id: string;
  ticket_code: string;
  customer_id: string | null;
  requester_name: string;
  requester_email: string;
  topic: string;
  message: string;
  product_id?: string | null;
  order_id?: string | null;
  status: 'open' | 'in_progress' | 'resolved';
  admin_reply: string | null;
  replied_by?: string | null;
  replied_at: string | null;
  customer_read_at: string | null;
  created_at: string;
}

function mapDbSupportRequest(r: DbSupportRequestApiRow): SupportRequestRecord {
  return {
    id: r.id,
    ticketCode: r.ticket_code,
    customerId: r.customer_id ?? null,
    requesterName: r.requester_name,
    requesterEmail: r.requester_email,
    topic: r.topic,
    message: r.message,
    productId: r.product_id ?? null,
    orderId: r.order_id ?? null,
    status: r.status,
    adminReply: r.admin_reply ?? null,
    repliedBy: r.replied_by ?? null,
    repliedAt: r.replied_at ?? null,
    customerReadAt: r.customer_read_at ?? null,
    createdAt: r.created_at,
  };
}

export async function submitCustomerSupportRequest(input: {
  requesterName: string;
  requesterEmail: string;
  topic: string;
  message: string;
  productId?: string | null;
  orderId?: string | null;
}): Promise<{ ok: boolean; request?: SupportRequestRecord; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  let headers: Record<string, string> | undefined;
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.access_token) {
    headers = { Authorization: `Bearer ${sessionData.session.access_token}` };
  }

  const requestBody: Record<string, unknown> = {
    action: 'submit_support_request',
    requesterName: input.requesterName,
    requesterEmail: input.requesterEmail,
    topic: input.topic,
    message: input.message,
  };
  if (input.productId && input.productId.trim()) {
    requestBody.productId = input.productId.trim();
  }
  if (input.orderId && input.orderId.trim()) {
    requestBody.orderId = input.orderId.trim();
  }

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: requestBody,
    headers,
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    request?: DbSupportRequestApiRow;
  };

  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok || !payload.request) {
    const rawErr = payload.error || 'Unable to submit support request.';
    const friendlyErr =
      rawErr === 'productId and orderId are required.'
        ? 'Direct Assistance requires redeploying the updated "product-deliverable" Supabase Edge Function so general support actions are handled separately from product downloads.'
        : rawErr;
    return { ok: false, error: friendlyErr };
  }
  return { ok: true, request: mapDbSupportRequest(payload.request) };
}

export async function fetchMySupportRequests(): Promise<{
  ok: boolean;
  requests: SupportRequestRecord[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, requests: [], error: 'Supabase is not configured.' };
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session?.access_token) return { ok: true, requests: [] };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list_my_support_requests' },
    headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  if (errDetails.httpStatus === 404) {
    const { data: rows, error: tblErr } = await client
      .from('support_requests')
      .select('*')
      .eq('customer_id', sessionData.session.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (tblErr) return { ok: false, requests: [], error: tblErr.message };
    return { ok: true, requests: ((rows || []) as DbSupportRequestApiRow[]).map(mapDbSupportRequest) };
  }

  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    requests?: DbSupportRequestApiRow[];
  };
  if (error && !payload.error) return { ok: false, requests: [], error: error.message };
  if (!payload.ok) return { ok: false, requests: [], error: payload.error || 'Failed to load support requests.' };
  return { ok: true, requests: (payload.requests || []).map(mapDbSupportRequest) };
}

export async function markCustomerSupportReplyRead(requestId: string): Promise<{
  ok: boolean;
  customerReadAt?: string | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'product-deliverable';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'mark_support_reply_read', requestId },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  if (errDetails.httpStatus === 404) {
    const { data: rpcRes, error: rpcErr } = await client.rpc('mark_my_support_reply_read', {
      p_request_id: requestId,
    });
    if (rpcErr) return { ok: false, error: rpcErr.message };
    const r = (rpcRes || {}) as { ok?: boolean; customer_read_at?: string | null; error?: string };
    return {
      ok: Boolean(r.ok),
      customerReadAt: r.customer_read_at ?? new Date().toISOString(),
      error: r.error,
    };
  }

  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    request?: { id: string; customer_read_at: string | null } | null;
  };
  if (error && !payload.error) return { ok: false, error: error.message };
  return {
    ok: Boolean(payload.ok),
    customerReadAt: payload.request?.customer_read_at ?? new Date().toISOString(),
    error: payload.error,
  };
}

export async function adminFetchSupportRequests(): Promise<{
  ok: boolean;
  requests: SupportRequestRecord[];
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, requests: [], error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, requests: [], error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'list_support_requests' },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  if (errDetails.httpStatus === 404) {
    const { data: rows, error: tblErr } = await client
      .from('support_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (tblErr) return { ok: false, requests: [], error: tblErr.message };
    return { ok: true, requests: ((rows || []) as DbSupportRequestApiRow[]).map(mapDbSupportRequest) };
  }

  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    requests?: DbSupportRequestApiRow[];
  };
  if (error && !payload.error) return { ok: false, requests: [], error: error.message };
  if (!payload.ok) return { ok: false, requests: [], error: payload.error || 'Failed to load support inbox.' };
  return { ok: true, requests: (payload.requests || []).map(mapDbSupportRequest) };
}

export async function adminReplySupportRequest(input: {
  requestId: string;
  adminReply: string;
  supportStatus?: 'open' | 'in_progress' | 'resolved';
}): Promise<{ ok: boolean; request?: SupportRequestRecord; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'reply_support_request', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    request?: DbSupportRequestApiRow;
  };
  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok || !payload.request) {
    return { ok: false, error: payload.error || 'Failed to send reply.' };
  }
  return { ok: true, request: mapDbSupportRequest(payload.request) };
}

export async function adminUpdateSupportRequestStatus(input: {
  requestId: string;
  supportStatus: 'open' | 'in_progress' | 'resolved';
}): Promise<{ ok: boolean; request?: SupportRequestRecord; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const authCheck = await getAccessTokenOrError();
  if (!authCheck.token) return { ok: false, error: authCheck.error };

  const fnName = 'admin-orders';
  const { data, error } = await client.functions.invoke(fnName, {
    body: { action: 'update_support_status', ...input },
    headers: { Authorization: `Bearer ${authCheck.token}` },
  });

  const errDetails = error ? await parseFunctionErrorPayload(error, fnName) : { payload: null };
  const payload = (data || errDetails.payload || {}) as {
    ok?: boolean;
    error?: string;
    request?: DbSupportRequestApiRow;
  };
  if (error && !payload.error) return { ok: false, error: error.message };
  if (!payload.ok || !payload.request) {
    return { ok: false, error: payload.error || 'Failed to update ticket status.' };
  }
  return { ok: true, request: mapDbSupportRequest(payload.request) };
}


