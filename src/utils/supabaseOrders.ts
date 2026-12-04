import {
  type Product,
  formatPrice,
} from '../data/products';
import {
  type OrderItem,
  type OrderRecord,
  type OrderStatus,
  type OwnedEdition,
  downloadEditionBundle,
} from './storage';
import { getSupabaseClient } from './supabaseCms';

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
  const ctx = (error as { context?: unknown }).context;
  if (ctx && typeof (ctx as Response).clone === 'function') {
    const res = ctx as Response;
    const httpStatus = typeof res.status === 'number' ? res.status : undefined;
    try {
      const parsed = await res.clone().json();
      if (parsed && typeof parsed === 'object') {
        return { payload: parsed as Record<string, unknown>, httpStatus };
      }
    } catch {
      // Fallback if response wasn't JSON
    }
    if (httpStatus === 404) {
      return {
        httpStatus: 404,
        payload: {
          error: `Supabase Edge Function "${fnName}" is not deployed yet (HTTP 404).`,
        },
      };
    }
    return { payload: null, httpStatus };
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
        : formatPrice(Number(row.final_amount) / 85, row.currency),
    originalPriceInr: Number(row.original_price),
    discountInr: Number(row.discount),
    finalAmountInr: Number(row.final_amount),
    status: mapDbStatusToOrderStatus(row.payment_status),
    transactionReference: row.provider_transaction_id || undefined,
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
  if (error || !data.session?.access_token) {
    return { error: 'Please sign in to your AuraX account first.' };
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

  if (orderIds.length > 0) {
    const { data: itemRows, error: itemsErr } = await client
      .from('order_items')
      .select('*')
      .in('order_id', orderIds);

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
  }

  const orders = typedOrderRows.map((row) =>
    mapDbOrderToOrderRecord(row, itemsByOrder.get(row.id) || []),
  );
  const library = ((libRows || []) as DbCustomerLibraryRow[]).map(
    mapDbLibraryToOwnedEdition,
  );

  return { ok: true, orders, library };
}

export async function createCheckoutOrder(input: {
  items: { productId: string; quantity: number }[];
  customerName: string;
  customerEmail: string;
  idempotencyKey?: string;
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
    order: mapDbOrderToOrderRecord(payload.order, payload.items || []),
    paymentUrl: typeof payload.paymentUrl === 'string' ? payload.paymentUrl : null,
    paymentUrlError:
      typeof payload.paymentUrlError === 'string' ? payload.paymentUrlError : null,
  };
}

export async function adminFetchDeliverableMeta(productId: string): Promise<{
  ok: boolean;
  fileName?: string | null;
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
    externalUrl: payload.deliverable?.externalUrl ?? null,
    hasBinary: Boolean(payload.deliverable?.hasBinary),
  };
}

export async function upsertProtectedProductDeliverable(input: {
  productId: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileDataUrl?: string | null;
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
      fileDataUrl: input.fileDataUrl ?? undefined,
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
          payload.deliverable?.fileDataUrl || product.digitalFileDataUrl,
        deliverableExternalUrl: payload.deliverable?.externalUrl || undefined,
      }
    : undefined;

  downloadEditionBundle(edition, enrichedProduct, customerName);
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
    error?: string;
  };

  // Fallback to direct RLS-protected admin queries if admin-orders function returns 404
  if (errDetails.httpStatus === 404) {
    const [{ data: rlsOrders, error: rlsOrdersErr }, { data: rlsItems }, { data: rlsLogs }] =
      await Promise.all([
        client.from('orders').select('*').order('created_at', { ascending: false }).limit(250),
        client.from('order_items').select('*').order('created_at', { ascending: true }),
        client
          .from('order_audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500),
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
    return {
      ok: true,
      orders: ((rlsOrders || []) as DbOrderRow[]).map((row) =>
        mapDbOrderToOrderRecord(row, itemsMap.get(row.id) || []),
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

  return {
    ok: true,
    orders: (payload.orders || []).map((row) =>
      mapDbOrderToOrderRecord(row, itemsByOrder.get(row.id) || []),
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
