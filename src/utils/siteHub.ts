import { triggerSignedOrBinaryDownload } from './storage';
import { getSupabaseClient } from './supabaseCms';

export interface LiveCounterSnapshot {
  counter_key: 'online_visitors' | 'purchased_today';
  current_value: number;
  baseline_value: number;
  min_value?: number;
  max_value?: number;
  movement_mode?: 'static' | 'increasing' | 'decreasing' | 'both';
  update_interval_seconds: number;
  enabled: boolean;
  timezone: string;
  last_reset_date: string;
  last_tick_at: string;
}

export interface PrivacyConsentPreferences {
  essential: true;
  analytics: boolean;
  marketing: boolean;
  consentVersion: string;
  decidedAt?: string;
}

export interface ConsultancyEnquiryRecord {
  id: string;
  customer_id: string | null;
  full_name: string;
  email: string;
  phone_optional: string | null;
  topic: string;
  problem_statement: string;
  preferred_date: string | null;
  preferred_slot: string | null;
  status: 'open' | 'reviewed' | 'scheduled' | 'archived';
  admin_notes?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ConsultancyBookingRecord {
  id: string;
  booking_code: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  topic: string;
  problem_statement: string;
  session_date: string;
  session_slot: string;
  duration_minutes: number;
  fee_inr: number;
  payment_status: 'pending' | 'paid' | 'cancelled';
  payment_reference: string | null;
  session_status: 'pending' | 'confirmed' | 'completed' | 'cancelled';
  session_instructions: string | null;
  ebook_storage_bucket?: string | null;
  ebook_storage_path?: string | null;
  ebook_file_name: string | null;
  ebook_mime_type: string | null;
  ebook_file_size_bytes: number | null;
  ebook_delivery_status: 'pending' | 'ready' | 'delivered';
  created_at: string;
  updated_at?: string;
}

export interface DataDeletionRequestRecord {
  id: string;
  request_code: string;
  customer_id: string | null;
  requester_email: string;
  requester_name: string;
  reason: string | null;
  status: 'pending' | 'in_review' | 'completed' | 'rejected';
  admin_note: string | null;
  processed_at: string | null;
  created_at: string;
}

export interface WebsiteAnalyticsSummary {
  fromDate: string;
  toDate: string;
  totalPageViews: number;
  uniqueVisitors: number;
  dailyVisitors: number;
  weeklyVisitors: number;
  monthlyVisitors: number;
  productViews: number;
  addToCartCount: number;
  checkoutInitiatedCount: number;
  paidPurchasesCount: number;
  paidRevenueInr: number;
  conversionRatePercent: number;
  mostViewedProducts: Array<{
    productId: string;
    views: number;
    addToCart: number;
    paidOrders: number;
    revenueInr: number;
  }>;
}

const CONSENT_STORAGE_KEY = 'aurax_privacy_consent_v1';
const VISITOR_ID_STORAGE_KEY = 'aurax_analytics_visitor_id_v1';

export function getOrCreateVisitorSessionId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const fresh =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `axv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return `axv-ephemeral-${Date.now()}`;
  }
}

export function loadStoredPrivacyConsent(): PrivacyConsentPreferences | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PrivacyConsentPreferences>;
    return {
      essential: true,
      analytics: parsed.analytics === true,
      marketing: parsed.marketing === true,
      consentVersion: typeof parsed.consentVersion === 'string' ? parsed.consentVersion : '2026-12-08',
      decidedAt: parsed.decidedAt,
    };
  } catch {
    return null;
  }
}

export function saveStoredPrivacyConsent(prefs: PrivacyConsentPreferences): void {
  try {
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ ...prefs, essential: true, decidedAt: new Date().toISOString() }),
    );
  } catch {
    // ignore storage errors
  }
}

async function invokeEdge<T>(
  fnName: string,
  body: Record<string, unknown>,
): Promise<T & { ok?: boolean; code?: string; status?: number; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      code: 'EDGE_FUNCTION_UNREACHABLE',
      error: 'Supabase client is not configured.',
    } as T & { ok?: boolean; code?: string; status?: number; error?: string };
  }

  const headers: Record<string, string> = {};
  try {
    const { data: sessionData } = await client.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Allow anonymous endpoints (get_counters, public enquiries) cleanly
  }

  try {
    const { data, error } = await client.functions.invoke(fnName, {
      body,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    });
    if (error) {
      const errObj = error as { name?: string; message?: string; context?: Response };
      const ctx = errObj.context;
      const status = typeof ctx?.status === 'number' ? ctx.status : undefined;
      if (ctx && typeof ctx.clone === 'function') {
        try {
          const parsed = (await ctx.clone().json()) as { error?: unknown; code?: unknown };
          if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
            return {
              ok: false,
              code: typeof parsed.code === 'string' ? parsed.code : undefined,
              status,
              error: parsed.error.trim(),
            } as T & { ok?: boolean; code?: string; status?: number; error?: string };
          }
        } catch {
          try {
            const text = (await ctx.clone().text()).trim();
            if (text && !text.startsWith('<')) {
              return { ok: false, status, error: text.slice(0, 240) } as T & {
                ok?: boolean;
                code?: string;
                status?: number;
                error?: string;
              };
            }
          } catch {
            // ignore text fallback
          }
        }
      }

      if (status === 404) {
        return {
          ok: false,
          code: 'EDGE_FUNCTION_NOT_FOUND',
          status: 404,
          error: `Edge Function "${fnName}" is not deployed on Supabase yet (HTTP 404).`,
        } as T & { ok?: boolean; code?: string; status?: number; error?: string };
      }

      const rawMsg = (errObj.message || '').trim();
      const isFetchFailure =
        errObj.name === 'FunctionsFetchError' ||
        /failed to send a request to the edge function/i.test(rawMsg) ||
        /failed to fetch/i.test(rawMsg);
      if (isFetchFailure) {
        return {
          ok: false,
          code: 'EDGE_FUNCTION_UNREACHABLE',
          status,
          error: `Could not reach Supabase Edge Function "${fnName}" (not deployed or network/CORS blocked).`,
        } as T & { ok?: boolean; code?: string; status?: number; error?: string };
      }
      return { ok: false, status, error: rawMsg || `Request to "${fnName}" failed.` } as T & {
        ok?: boolean;
        code?: string;
        status?: number;
        error?: string;
      };
    }
    if (data && typeof data === 'object' && (data as { ok?: boolean }).ok === false) {
      return data as T & { ok?: boolean; code?: string; status?: number; error?: string };
    }
    return (data || { ok: true }) as T & { ok?: boolean; code?: string; status?: number; error?: string };
  } catch (err) {
    return {
      ok: false,
      code: 'EDGE_FUNCTION_UNREACHABLE',
      error: err instanceof Error ? err.message : `Unexpected error invoking "${fnName}".`,
    } as T & { ok?: boolean; code?: string; status?: number; error?: string };
  }
}

export async function fetchLiveCounters(): Promise<{
  ok: boolean;
  onlineVisitors?: LiveCounterSnapshot;
  purchasedToday?: LiveCounterSnapshot;
  error?: string;
}> {
  return invokeEdge('site-hub', { action: 'get_counters' });
}

export async function trackConsentedAnalyticsEvent(input: {
  eventType: 'page_view' | 'product_view' | 'add_to_cart' | 'checkout_initiated';
  productId?: string;
  path?: string;
}): Promise<void> {
  const consent = loadStoredPrivacyConsent();
  if (!consent?.analytics) return;
  const sessionId = getOrCreateVisitorSessionId();
  await invokeEdge('site-hub', {
    action: 'track_event',
    analyticsConsent: true,
    sessionId,
    eventType: input.eventType,
    productId: input.productId || null,
    path: input.path || (typeof window !== 'undefined' ? window.location.pathname : '/'),
  });
}

export async function persistPrivacyConsent(prefs: {
  analytics: boolean;
  marketing: boolean;
  consentVersion: string;
}): Promise<{ ok: boolean; error?: string }> {
  saveStoredPrivacyConsent({
    essential: true,
    analytics: prefs.analytics,
    marketing: prefs.marketing,
    consentVersion: prefs.consentVersion,
  });
  const visitorId = getOrCreateVisitorSessionId();
  return invokeEdge('site-hub', {
    action: 'record_consent',
    visitorId,
    analytics: prefs.analytics,
    marketing: prefs.marketing,
    consentVersion: prefs.consentVersion,
  });
}

export async function submitDataDeletionRequest(input: {
  requesterName: string;
  requesterEmail: string;
  reason?: string;
}): Promise<{ ok: boolean; request?: DataDeletionRequestRecord; error?: string }> {
  return invokeEdge('site-hub', {
    action: 'submit_deletion_request',
    requesterName: input.requesterName,
    requesterEmail: input.requesterEmail,
    reason: input.reason || '',
  });
}

export async function fetchMyDataDeletionRequests(): Promise<{
  ok: boolean;
  requests?: DataDeletionRequestRecord[];
  error?: string;
}> {
  return invokeEdge('site-hub', { action: 'list_my_deletion_requests' });
}

export async function submitConsultancyEnquiry(input: {
  fullName: string;
  email: string;
  phoneOptional?: string;
  topic: string;
  problemStatement: string;
  preferredDate?: string;
  preferredSlot?: string;
}): Promise<{ ok: boolean; enquiry?: ConsultancyEnquiryRecord; error?: string }> {
  return invokeEdge('site-hub', {
    action: 'submit_consultancy_enquiry',
    ...input,
  });
}

export async function createConsultancyBooking(input: {
  customerName: string;
  customerEmail: string;
  topic: string;
  problemStatement: string;
  sessionDate: string;
  sessionSlot: string;
  paymentReference?: string;
}): Promise<{ ok: boolean; booking?: ConsultancyBookingRecord; error?: string }> {
  return invokeEdge('site-hub', {
    action: 'create_consultancy_booking',
    ...input,
  });
}

export async function fetchMyConsultancyBookings(): Promise<{
  ok: boolean;
  bookings?: ConsultancyBookingRecord[];
  enquiries?: ConsultancyEnquiryRecord[];
  error?: string;
}> {
  return invokeEdge('site-hub', { action: 'list_my_consultancy_bookings' });
}

export async function downloadConsultancyPersonalizedEbook(
  bookingId: string,
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  const res = await invokeEdge<{
    signedDownloadUrl?: string;
    fileName?: string;
  }>('site-hub', { action: 'download_consultancy_ebook', bookingId });

  if (!res.ok || !res.signedDownloadUrl) {
    return { ok: false, error: res.error || 'Personalized ebook link unavailable.' };
  }
  const downloaded = await triggerSignedOrBinaryDownload(
    res.signedDownloadUrl,
    res.fileName || 'AuraX-Personalized-Ebook.pdf',
  );
  if (!downloaded) {
    return { ok: false, error: 'Failed to download personalized ebook from private storage.' };
  }
  return { ok: true, fileName: res.fileName };
}

// Verified Admin Management Helpers (via admin-orders Edge Function)
export async function adminDeleteCustomerAccount(userId: string): Promise<{ ok: boolean; error?: string }> {
  return invokeEdge('admin-orders', { action: 'delete_customer', userId });
}

export async function adminArchiveOrder(orderId: string, archive: boolean, reason?: string): Promise<{ ok: boolean; error?: string }> {
  return invokeEdge('admin-orders', {
    action: archive ? 'archive_order' : 'unarchive_order',
    orderId,
    archiveReason: reason,
  });
}

export async function adminDeleteTestOrder(orderId: string): Promise<{ ok: boolean; error?: string }> {
  return invokeEdge('admin-orders', { action: 'delete_test_order', orderId });
}

export async function adminDeleteSupportRequest(requestId: string): Promise<{ ok: boolean; error?: string }> {
  return invokeEdge('admin-orders', { action: 'delete_support_request', requestId });
}

export async function adminListConsultancyRecords(): Promise<{
  ok: boolean;
  enquiries?: ConsultancyEnquiryRecord[];
  bookings?: ConsultancyBookingRecord[];
  error?: string;
}> {
  return invokeEdge('admin-orders', { action: 'list_consultancy' });
}

export async function adminUpdateConsultancyEnquiry(input: {
  enquiryId: string;
  enquiryStatus: ConsultancyEnquiryRecord['status'];
  adminNotes?: string | null;
}): Promise<{ ok: boolean; enquiry?: ConsultancyEnquiryRecord; error?: string }> {
  return invokeEdge('admin-orders', { action: 'update_consultancy_enquiry', ...input });
}

export async function adminUpdateConsultancyBooking(input: {
  bookingId: string;
  paymentStatus?: ConsultancyBookingRecord['payment_status'];
  paymentReference?: string | null;
  sessionStatus?: ConsultancyBookingRecord['session_status'];
  sessionInstructions?: string | null;
  ebookDeliveryStatus?: ConsultancyBookingRecord['ebook_delivery_status'];
}): Promise<{ ok: boolean; booking?: ConsultancyBookingRecord; error?: string }> {
  return invokeEdge('admin-orders', { action: 'update_consultancy_booking', ...input });
}

export async function adminUploadConsultancyEbook(
  bookingId: string,
  file: File,
): Promise<{ ok: boolean; booking?: ConsultancyBookingRecord; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 120) || 'personalized-ebook.pdf';
  const storagePath = `consultancy/${bookingId}/${Date.now()}-${safeName}`;
  const { error: upErr } = await client.storage
    .from('aurax-deliverables')
    .upload(storagePath, file, {
      contentType: file.type || 'application/pdf',
      upsert: true,
    });
  if (upErr) {
    return { ok: false, error: `Storage upload failed: ${upErr.message}` };
  }
  return invokeEdge('admin-orders', {
    action: 'attach_consultancy_ebook',
    bookingId,
    storageBucket: 'aurax-deliverables',
    storagePath,
    fileName: file.name,
    mimeType: file.type || 'application/pdf',
    fileSizeBytes: file.size,
  });
}

export async function adminListDeletionRequests(): Promise<{
  ok: boolean;
  requests?: DataDeletionRequestRecord[];
  error?: string;
}> {
  return invokeEdge('admin-orders', { action: 'list_deletion_requests' });
}

export async function adminUpdateDeletionRequest(input: {
  deletionRequestId: string;
  deletionStatus: DataDeletionRequestRecord['status'];
  adminNote?: string | null;
}): Promise<{ ok: boolean; request?: DataDeletionRequestRecord; error?: string }> {
  return invokeEdge('admin-orders', { action: 'update_deletion_request', ...input });
}

export async function adminFetchWebsiteAnalytics(input?: {
  fromDate?: string;
  toDate?: string;
}): Promise<{ ok: boolean; analytics?: WebsiteAnalyticsSummary; error?: string }> {
  return invokeEdge('admin-orders', {
    action: 'get_analytics',
    fromDate: input?.fromDate || null,
    toDate: input?.toDate || null,
  });
}

export async function adminSyncLiveCounter(input: {
  counterKey: 'online_visitors' | 'purchased_today';
  currentValue?: number;
  baselineValue?: number;
  minValue?: number;
  maxValue?: number;
  movementMode?: 'static' | 'increasing' | 'decreasing' | 'both';
  updateIntervalSeconds?: number;
  enabled?: boolean;
  timezone?: string;
}): Promise<{ ok: boolean; counter?: LiveCounterSnapshot; error?: string }> {
  return invokeEdge('admin-orders', { action: 'sync_live_counters', ...input });
}
