import {
  createClient,
  type AuthChangeEvent,
  type Session,
  type SupabaseClient,
} from '@supabase/supabase-js';
import {
  DEFAULT_FAQS,
  DEFAULT_PRODUCTS,
  DEFAULT_REVIEWS,
  DEFAULT_SITE_CONTENT,
  sortProductsByCategorySequence,
  type FaqItem,
  type Product,
  type ProductReview,
  type SiteContent,
} from '../data/products';
import {
  DEFAULT_HOMEPAGE_INSIGHTS,
  type HomepageInsightsConfig,
} from '../data/insights';
import {
  DEFAULT_AI_MODULES_CONFIG,
  DEFAULT_COMPLIANCE_CONFIG,
  DEFAULT_CONSULTANCY_CONFIG,
  DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
  DEFAULT_SECTION_VISIBILITY_CONFIG,
  normalizeOnlineVisitorsConfig,
  normalizeSectionOrder,
} from '../data/upgradeDefaults';

export interface CmsSyncPayload {
  products: Product[];
  siteContent: SiteContent;
  faqs: FaqItem[];
  insights: HomepageInsightsConfig;
  reviews?: ProductReview[];
  updatedAt: string;
}

export interface AdminAuthResult {
  session: Session | null;
  isAdmin: boolean;
  email: string | null;
  error?: string;
}

export interface CmsFetchResult {
  ok: boolean;
  payload: CmsSyncPayload | null;
  isEmpty?: boolean;
  updatedAt?: string;
  error?: string;
}

export interface CmsWriteResult {
  ok: boolean;
  updatedAt?: string;
  error?: string;
}

const DEFAULT_SUPABASE_URL = 'https://odxxcrskheqhafmsofey.supabase.co';

function stripQuotesAndTrim(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  while (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function normalizeSupabaseUrl(raw: string | undefined): string {
  const cleaned = stripQuotesAndTrim(raw);
  if (!cleaned) return DEFAULT_SUPABASE_URL;

  // Handle bare Supabase project reference ID (e.g., "odxxcrskheqhafmsofey")
  if (/^[a-z0-9]{15,32}$/i.test(cleaned)) {
    return `https://${cleaned}.supabase.co`;
  }

  // Handle host-only URL without scheme (e.g., "odxxcrskheqhafmsofey.supabase.co")
  if (
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cleaned) &&
    /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(cleaned)
  ) {
    return `https://${cleaned.replace(/\/+$/, '')}`;
  }

  return cleaned.replace(/\/+$/, '');
}

const RAW_ENV_SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_URL = normalizeSupabaseUrl(RAW_ENV_SUPABASE_URL);
const SUPABASE_ANON_KEY = stripQuotesAndTrim(
  import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
);

let clientInstance: SupabaseClient | null = null;

function isValidHttpUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname) &&
      (parsed.hostname.includes('.') || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export function getSupabaseConfigError(): string | null {
  if (!isValidHttpUrl(SUPABASE_URL)) {
    return 'Invalid VITE_SUPABASE_URL: must be a valid HTTP/HTTPS Supabase project URL.';
  }
  if (!SUPABASE_ANON_KEY) {
    return 'VITE_SUPABASE_ANON_KEY is not configured in the environment.';
  }
  return null;
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfigError() === null;
}

export interface OAuthCallbackInspection {
  hasCallbackParams: boolean;
  wantsAdminDrawer: boolean;
  isPasswordRecovery: boolean;
  oauthError: string | null;
}

const PENDING_ADMIN_OAUTH_KEY = 'aurax_pending_admin_oauth';
const PENDING_CUSTOMER_RETURN_KEY = 'aurax_pending_customer_drawer';

const OAUTH_QUERY_PARAMS = [
  'code',
  'state',
  'type',
  'error',
  'error_code',
  'error_description',
  'admin',
] as const;

const OAUTH_HASH_PARAMS = [
  'access_token',
  'refresh_token',
  'expires_in',
  'expires_at',
  'token_type',
  'type',
  'provider_token',
  'provider_refresh_token',
  'error',
  'error_code',
  'error_description',
] as const;

export function getOAuthRedirectUrl(): string {
  if (typeof window === 'undefined') return '';
  return window.location.origin.replace(/\/+$/, '');
}

export function inspectUrlOAuthAndAdminTrigger(): OAuthCallbackInspection {
  if (typeof window === 'undefined') {
    return {
      hasCallbackParams: false,
      wantsAdminDrawer: false,
      isPasswordRecovery: false,
      oauthError: null,
    };
  }

  const searchParams = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashIsParams = rawHash.includes('=');
  const hashParams = new URLSearchParams(hashIsParams ? rawHash : '');

  const isPasswordRecovery =
    searchParams.get('type') === 'recovery' ||
    hashParams.get('type') === 'recovery';

  const hasCallbackParams =
    searchParams.has('code') ||
    searchParams.has('error') ||
    searchParams.has('error_description') ||
    isPasswordRecovery ||
    hashParams.has('access_token') ||
    hashParams.has('refresh_token') ||
    hashParams.has('error') ||
    hashParams.has('error_description');

  const adminQuery = searchParams.get('admin');
  const wantsAdminDrawer =
    adminQuery === '1' ||
    adminQuery === 'true' ||
    rawHash.toLowerCase() === 'admin';

  const errorCode = searchParams.get('error') || hashParams.get('error');
  const errorDesc =
    searchParams.get('error_description') || hashParams.get('error_description');

  let oauthError: string | null = null;
  if (errorDesc || errorCode) {
    const formatted = (errorDesc || errorCode || '').replace(/\+/g, ' ').trim();
    oauthError = `Authentication failed: ${formatted}`;
  }

  return { hasCallbackParams, wantsAdminDrawer, isPasswordRecovery, oauthError };
}

export function clearUrlOAuthAndAdminParams(): void {
  if (typeof window === 'undefined') return;

  const url = new URL(window.location.href);
  let changed = false;

  for (const key of OAUTH_QUERY_PARAMS) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }

  const rawHash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  if (rawHash.toLowerCase() === 'admin') {
    url.hash = '';
    changed = true;
  } else if (rawHash.includes('=')) {
    const hashParams = new URLSearchParams(rawHash);
    let hashChanged = false;
    for (const key of OAUTH_HASH_PARAMS) {
      if (hashParams.has(key)) {
        hashParams.delete(key);
        hashChanged = true;
      }
    }
    if (hashChanged) {
      const nextHash = hashParams.toString();
      url.hash = nextHash ? `#${nextHash}` : '';
      changed = true;
    }
  }

  if (changed) {
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, document.title, nextUrl || '/');
  }
}

export function consumePendingAdminOAuthFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pending = window.sessionStorage.getItem(PENDING_ADMIN_OAUTH_KEY) === '1';
    if (pending) {
      window.sessionStorage.removeItem(PENDING_ADMIN_OAUTH_KEY);
    }
    return pending;
  } catch {
    return false;
  }
}

function setPendingAdminOAuthFlag(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.sessionStorage.setItem(PENDING_ADMIN_OAUTH_KEY, '1');
    } else {
      window.sessionStorage.removeItem(PENDING_ADMIN_OAUTH_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!clientInstance) {
    clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

let verifyAdminPromise: Promise<AdminAuthResult> | null = null;
let lastOAuthCallbackError: string | null = null;

export async function verifySupabaseAdminAccess(): Promise<AdminAuthResult> {
  if (verifyAdminPromise) {
    return verifyAdminPromise;
  }

  verifyAdminPromise = (async (): Promise<AdminAuthResult> => {
    const configErr = getSupabaseConfigError();
    if (configErr) {
      return { session: null, isAdmin: false, email: null, error: configErr };
    }

    const client = getSupabaseClient();
    if (!client) {
      return {
        session: null,
        isAdmin: false,
        email: null,
        error: 'Unable to initialize Supabase client.',
      };
    }

    const urlInspection = inspectUrlOAuthAndAdminTrigger();
    if (urlInspection.oauthError) {
      lastOAuthCallbackError = urlInspection.oauthError;
    }

    try {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();

      // Clear callback/admin URL params only after getSession() finishes PKCE/recovery processing
      if (
        (urlInspection.hasCallbackParams &&
          (!urlInspection.isPasswordRecovery || Boolean(sessionData.session))) ||
        urlInspection.wantsAdminDrawer
      ) {
        clearUrlOAuthAndAdminParams();
      }

      if (urlInspection.oauthError || lastOAuthCallbackError) {
        return {
          session: null,
          isAdmin: false,
          email: null,
          error: urlInspection.oauthError || lastOAuthCallbackError || undefined,
        };
      }

      if (sessionError) {
        return {
          session: null,
          isAdmin: false,
          email: null,
          error: `Failed to read Supabase session: ${sessionError.message}`,
        };
      }

      const session = sessionData.session;
      if (!session) {
        return { session: null, isAdmin: false, email: null };
      }

      // Validate the JWT against Supabase Auth before checking DB admin status
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData.user) {
        return {
          session: null,
          isAdmin: false,
          email: null,
          error: userError ? `Session validation failed: ${userError.message}` : undefined,
        };
      }

      const { data: isAdminFlag, error: rpcError } = await client.rpc('is_admin');
      if (rpcError) {
        return {
          session,
          isAdmin: false,
          email: userData.user.email ?? null,
          error: `Admin verification (is_admin) failed: ${rpcError.message}`,
        };
      }

      return {
        session,
        isAdmin: isAdminFlag === true,
        email: userData.user.email ?? null,
      };
    } catch (err) {
      return {
        session: null,
        isAdmin: false,
        email: null,
        error: err instanceof Error ? err.message : 'Unexpected error verifying admin session.',
      };
    }
  })();

  try {
    return await verifyAdminPromise;
  } finally {
    verifyAdminPromise = null;
  }
}

export function onSupabaseAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInSupabaseGoogle(): Promise<{ ok: boolean; error?: string }> {
  lastOAuthCallbackError = null;
  const configErr = getSupabaseConfigError();
  if (configErr) {
    return { ok: false, error: configErr };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase client is unavailable.' };
  }
  const redirectTo = getOAuthRedirectUrl();
  if (!redirectTo) {
    return { ok: false, error: 'Unable to determine application origin for OAuth redirect.' };
  }
  try {
    setPendingAdminOAuthFlag(true);
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      setPendingAdminOAuthFlag(false);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    setPendingAdminOAuthFlag(false);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Supabase Google sign-in failed.',
    };
  }
}

export function setPendingCustomerDrawerFlag(drawer: 'BAG' | 'LIBRARY' | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (drawer) {
      window.sessionStorage.setItem(PENDING_CUSTOMER_RETURN_KEY, drawer);
    } else {
      window.sessionStorage.removeItem(PENDING_CUSTOMER_RETURN_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function consumePendingCustomerDrawerFlag(): 'BAG' | 'LIBRARY' | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.sessionStorage.getItem(PENDING_CUSTOMER_RETURN_KEY);
    if (val) {
      window.sessionStorage.removeItem(PENDING_CUSTOMER_RETURN_KEY);
    }
    return val === 'BAG' || val === 'LIBRARY' ? val : null;
  } catch {
    return null;
  }
}

export async function signInCustomerGoogle(
  returnDrawer: 'BAG' | 'LIBRARY' = 'LIBRARY',
): Promise<{ ok: boolean; error?: string }> {
  const configErr = getSupabaseConfigError();
  if (configErr) {
    return { ok: false, error: configErr };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase client is unavailable.' };
  }
  const redirectTo = getOAuthRedirectUrl();
  if (!redirectTo) {
    return { ok: false, error: 'Unable to determine application origin for OAuth redirect.' };
  }
  try {
    setPendingAdminOAuthFlag(false);
    setPendingCustomerDrawerFlag(returnDrawer);
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      setPendingCustomerDrawerFlag(null);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    setPendingCustomerDrawerFlag(null);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Google sign-in failed.',
    };
  }
}

export async function signInCustomerWithPassword(
  email: string,
  password: string,
): Promise<{ ok: boolean; user?: { id: string; name: string; email: string }; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase client is unavailable.' };
  const cleanEmail = email.trim();
  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error || !data.user) {
    const rawMsg = (error?.message || '').trim();
    const lower = rawMsg.toLowerCase();
    if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
      return {
        ok: false,
        error:
          'Invalid email or password. Double-check your email and password, use "Forgot Password?" below if you created this account with Google or forgot your password, or sign in with Google.',
      };
    }
    if (lower.includes('email not confirmed')) {
      return {
        ok: false,
        error:
          'Your email is not confirmed yet. Open the verification link sent to your inbox, then sign in.',
      };
    }
    return { ok: false, error: rawMsg || 'Invalid email or password.' };
  }
  const userEmail = data.user.email || cleanEmail;
  const fullName =
    (data.user.user_metadata?.full_name as string | undefined)?.trim() ||
    (data.user.user_metadata?.name as string | undefined)?.trim() ||
    userEmail.split('@')[0];
  return { ok: true, user: { id: data.user.id, name: fullName, email: userEmail } };
}

export async function signUpCustomerWithPassword(
  name: string,
  email: string,
  password: string,
): Promise<{
  ok: boolean;
  needsEmailConfirmation?: boolean;
  user?: { id: string; name: string; email: string };
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase client is unavailable.' };
  const cleanName = name.trim();
  const cleanEmail = email.trim();
  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: { full_name: cleanName },
      emailRedirectTo: getOAuthRedirectUrl() || undefined,
    },
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  if (!data.session && data.user) {
    return { ok: true, needsEmailConfirmation: true };
  }
  if (data.user) {
    return {
      ok: true,
      user: {
        id: data.user.id,
        name: cleanName || cleanEmail.split('@')[0],
        email: data.user.email || cleanEmail,
      },
    };
  }
  return { ok: false, error: 'Unable to create account.' };
}

export async function requestCustomerPasswordReset(
  email: string,
): Promise<{ ok: boolean; error?: string }> {
  const configErr = getSupabaseConfigError();
  if (configErr) return { ok: false, error: configErr };
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase client is unavailable.' };
  const cleanEmail = email.trim();
  if (!cleanEmail) return { ok: false, error: 'Please enter your email address.' };
  setPendingAdminOAuthFlag(false);
  const redirectTo = getOAuthRedirectUrl();
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: redirectTo || undefined,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function updateCustomerPassword(
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  const configErr = getSupabaseConfigError();
  if (configErr) return { ok: false, error: configErr };
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase client is unavailable.' };
  if (newPassword.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }
  const { error } = await client.auth.updateUser({
    password: newPassword,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function getAuthenticatedCustomerProfile(): Promise<{
  id: string;
  name: string;
  email: string;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  const u = data.session?.user;
  if (!u || !u.email) return null;
  const name =
    (u.user_metadata?.full_name as string | undefined)?.trim() ||
    (u.user_metadata?.name as string | undefined)?.trim() ||
    u.email.split('@')[0];
  return { id: u.id, name, email: u.email };
}

export async function signOutSupabase(): Promise<{ ok: boolean; error?: string }> {
  lastOAuthCallbackError = null;
  setPendingAdminOAuthFlag(false);
  setPendingCustomerDrawerFlag(null);
  const client = getSupabaseClient();
  if (!client) return { ok: true };
  try {
    const { error } = await client.auth.signOut();
    if (error) {
      return { ok: false, error: `Sign-out failed: ${error.message}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Sign-out failed.',
    };
  }
}

export async function fetchRemoteCmsPayload(): Promise<CmsFetchResult> {
  const configErr = getSupabaseConfigError();
  if (configErr) {
    return { ok: false, payload: null, error: configErr };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, payload: null, error: 'Supabase client is unavailable.' };
  }

  try {
    const { data, error } = await client
      .from('aurax_cms_state')
      .select('id, payload, updated_at')
      .eq('id', 'live')
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        payload: null,
        error: `Failed to load CMS from aurax_cms_state: ${error.message}`,
      };
    }

    if (!data) {
      return {
        ok: false,
        payload: null,
        error: "CMS row id = 'live' was not found in public.aurax_cms_state.",
      };
    }

    const raw = (data.payload ?? {}) as Partial<CmsSyncPayload>;
    const hasProducts = Array.isArray(raw.products) && raw.products.length > 0;
    const hasSiteContent = Boolean(raw.siteContent && typeof raw.siteContent === 'object');
    const hasFaqs = Array.isArray(raw.faqs) && raw.faqs.length > 0;
    const hasInsights = Boolean(raw.insights && typeof raw.insights === 'object');

    if (!hasProducts && !hasSiteContent && !hasFaqs && !hasInsights) {
      return {
        ok: true,
        payload: null,
        isEmpty: true,
        updatedAt: (data.updated_at as string) || undefined,
      };
    }

    const normalized: CmsSyncPayload = {
      products: hasProducts
        ? sortProductsByCategorySequence(raw.products!).map((p) => {
            const {
              digitalFileDataUrl: _protectedBinary,
              deliverableExternalUrl: _protectedExternalUrl,
              tableOfContents: _protectedToc,
              ...publicProduct
            } = p as Product & { chapters?: unknown };
            delete (publicProduct as { chapters?: unknown }).chapters;
            delete (publicProduct as { tableOfContents?: unknown }).tableOfContents;
            return publicProduct;
          })
        : DEFAULT_PRODUCTS,
      siteContent: hasSiteContent
        ? {
            ...DEFAULT_SITE_CONTENT,
            ...raw.siteContent,
            supportEmail:
              !raw.siteContent?.supportEmail?.trim() ||
              raw.siteContent.supportEmail === 'support@aurax.editions' ||
              raw.siteContent.supportEmail === 'AuraX.supports@gmail.com'
                ? DEFAULT_SITE_CONTENT.supportEmail
                : raw.siteContent.supportEmail.trim(),
            workWithUsEmail:
              !raw.siteContent?.workWithUsEmail?.trim() ||
              raw.siteContent.workWithUsEmail === 'support@aurax.editions' ||
              raw.siteContent.workWithUsEmail === 'AuraX.supports@gmail.com' ||
              raw.siteContent.workWithUsEmail === 'devrajoberoi@gmail.com'
                ? DEFAULT_SITE_CONTENT.workWithUsEmail
                : raw.siteContent.workWithUsEmail.trim(),
            consultancy: {
              ...DEFAULT_CONSULTANCY_CONFIG,
              ...(raw.siteContent?.consultancy || {}),
            },
            onlineVisitors: normalizeOnlineVisitorsConfig(raw.siteContent?.onlineVisitors),
            purchasedTodayAuto: {
              ...DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
              ...(raw.siteContent?.purchasedTodayAuto || {}),
            },
            compliance: {
              ...DEFAULT_COMPLIANCE_CONFIG,
              ...(raw.siteContent?.compliance || {}),
            },
            aiSettings: {
              ...DEFAULT_AI_MODULES_CONFIG,
              ...(raw.siteContent?.aiSettings || {}),
            },
            sectionVisibility: {
              ...DEFAULT_SECTION_VISIBILITY_CONFIG,
              ...(raw.siteContent?.sectionVisibility || {}),
              sectionOrder: normalizeSectionOrder(
                raw.siteContent?.sectionVisibility?.sectionOrder,
              ),
            },
          }
        : DEFAULT_SITE_CONTENT,
      faqs: hasFaqs
        ? raw.faqs!.map((f) =>
            f.id === 'faq-help' && f.a.includes('AuraX.supports@gmail.com')
              ? { ...f, a: f.a.replace(/AuraX\.supports@gmail\.com/g, DEFAULT_SITE_CONTENT.supportEmail) }
              : f,
          )
        : DEFAULT_FAQS,
      insights: hasInsights
        ? {
            ...DEFAULT_HOMEPAGE_INSIGHTS,
            ...raw.insights,
            topRatedItems:
              Array.isArray(raw.insights?.topRatedItems) &&
              raw.insights.topRatedItems.length > 0
                ? raw.insights.topRatedItems
                : DEFAULT_HOMEPAGE_INSIGHTS.topRatedItems,
            purchasedTodayHighlights:
              Array.isArray(raw.insights?.purchasedTodayHighlights) &&
              raw.insights.purchasedTodayHighlights.length > 0
                ? raw.insights.purchasedTodayHighlights
                : DEFAULT_HOMEPAGE_INSIGHTS.purchasedTodayHighlights,
          }
        : DEFAULT_HOMEPAGE_INSIGHTS,
      reviews: [],
      updatedAt:
        (data.updated_at as string) || raw.updatedAt || new Date().toISOString(),
    };

    return {
      ok: true,
      payload: normalized,
      isEmpty: false,
      updatedAt: normalized.updatedAt,
    };
  } catch (err) {
    return {
      ok: false,
      payload: null,
      error: err instanceof Error ? err.message : 'Unexpected error reading CMS state.',
    };
  }
}

export async function publishRemoteCmsPayload(
  payload: CmsSyncPayload,
): Promise<CmsWriteResult> {
  const authCheck = await verifySupabaseAdminAccess();
  if (!authCheck.session) {
    return {
      ok: false,
      error: authCheck.error || 'Admin Google sign-in is required before publishing CMS updates.',
    };
  }
  if (!authCheck.isAdmin) {
    return {
      ok: false,
      error: authCheck.error || 'Access denied: signed-in account is not authorized by is_admin().',
    };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase client is unavailable.' };
  }

  try {
    // Strip protected digital deliverable binary data, private access URL, private chapters, and private/locked reviews before publishing to public aurax_cms_state
    const sanitizedPayload: CmsSyncPayload = {
      ...payload,
      reviews: [],
      products: payload.products.map((p) => {
        const {
          digitalFileDataUrl: _protectedBinary,
          deliverableExternalUrl: _protectedExternalUrl,
          tableOfContents: _protectedToc,
          ...publicProduct
        } = p as Product & { chapters?: unknown };
        delete (publicProduct as { chapters?: unknown }).chapters;
        delete (publicProduct as { tableOfContents?: unknown }).tableOfContents;
        return publicProduct;
      }),
    };

    const { data, error } = await client
      .from('aurax_cms_state')
      .upsert(
        {
          id: 'live',
          payload: sanitizedPayload,
          updated_at: sanitizedPayload.updatedAt,
        },
        { onConflict: 'id' },
      )
      .select('id, updated_at')
      .single();

    if (error) {
      return {
        ok: false,
        error: `Supabase CMS write failed: ${error.message}`,
      };
    }
    if (!data) {
      return {
        ok: false,
        error: "Supabase CMS write did not return the updated 'live' row.",
      };
    }

    return {
      ok: true,
      updatedAt: (data.updated_at as string) || payload.updatedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Supabase CMS write failed.',
    };
  }
}

export async function syncCustomerProfile(): Promise<{
  ok: boolean;
  tableMissing?: boolean;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { data: sessionData } = await client.auth.getSession();
  const user = sessionData.session?.user;
  if (!user || !user.email) return { ok: false };

  try {
    const { data, error } = await client.rpc('sync_my_customer_profile');

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (
        error.code === 'PGRST202' ||
        error.code === 'PGRST205' ||
        error.code === '42883' ||
        error.code === '42P01' ||
        msg.includes('sync_my_customer_profile') ||
        msg.includes('customer_profiles')
      ) {
        return { ok: false, tableMissing: true };
      }
      return { ok: false, error: error.message };
    }

    const resObj = data as { ok?: boolean; error?: string } | null;
    if (resObj && resObj.ok === false) {
      return { ok: false, error: resObj.error || 'Unable to sync customer profile.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to sync customer profile.',
    };
  }
}

interface DbProductReviewRow {
  id: string;
  product_id: string;
  customer_id: string | null;
  author: string;
  rating: number;
  comment: string;
  is_admin_curated: boolean;
  created_at: string;
}

function mapDbReview(row: DbProductReviewRow): ProductReview {
  return {
    id: row.id,
    productId: row.product_id,
    customerId: row.customer_id || undefined,
    isAdminCurated: Boolean(row.is_admin_curated),
    author: row.author,
    rating: Number(row.rating) || 5,
    comment: row.comment,
    createdAt: row.created_at,
  };
}

export async function fetchProductReviews(): Promise<{
  ok: boolean;
  reviews: ProductReview[];
  tableMissing?: boolean;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, reviews: [], error: 'Supabase is not configured.' };
  }
  try {
    const { data, error } = await client
      .from('product_reviews')
      .select('id, product_id, customer_id, author, rating, comment, is_admin_curated, created_at')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (error.code === 'PGRST205' || error.code === '42P01' || msg.includes('product_reviews')) {
        return { ok: false, reviews: [], tableMissing: true };
      }
      return { ok: false, reviews: [], error: error.message };
    }

    return {
      ok: true,
      reviews: ((data || []) as DbProductReviewRow[]).map(mapDbReview),
    };
  } catch (err) {
    return {
      ok: false,
      reviews: [],
      error: err instanceof Error ? err.message : 'Failed to load reviews.',
    };
  }
}

export async function submitProductReview(input: {
  id?: string;
  productId: string;
  author: string;
  rating: number;
  comment: string;
  isAdminCurated?: boolean;
}): Promise<{
  ok: boolean;
  review?: ProductReview;
  authRequired?: boolean;
  tableMissing?: boolean;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const reviewId = input.id || `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const cleanAuthor = input.author.trim().slice(0, 120);
  const cleanComment = input.comment.trim().slice(0, 3000);
  const clampedRating = Math.min(5, Math.max(1, Math.round(input.rating)));

  if (!cleanAuthor || !cleanComment) {
    return { ok: false, error: 'Please provide both your name and review comment.' };
  }

  try {
    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData?.user) {
      return {
        ok: false,
        authRequired: true,
        error: 'Please sign in to your AuraX account before submitting a review.',
      };
    }

    const { data, error } = await client
      .from('product_reviews')
      .insert({
        id: reviewId,
        product_id: input.productId,
        customer_id: userData.user.id,
        author: cleanAuthor,
        rating: clampedRating,
        comment: cleanComment,
        is_admin_curated: Boolean(input.isAdminCurated),
      })
      .select('id, product_id, customer_id, author, rating, comment, is_admin_curated, created_at')
      .single();

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (error.code === '23505' || msg.includes('uidx_product_reviews_one_per_customer')) {
        return {
          ok: false,
          error: 'You have already submitted a review for this edition.',
        };
      }
      if (error.code === 'PGRST205' || error.code === '42P01' || msg.includes('product_reviews')) {
        return { ok: false, tableMissing: true, error: error.message };
      }
      return { ok: false, error: error.message };
    }

    return { ok: true, review: mapDbReview(data as DbProductReviewRow) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save review.',
    };
  }
}

export async function adminSaveProductReview(input: {
  id: string;
  productId: string;
  author: string;
  rating: number;
  comment: string;
  createdAt?: string;
}): Promise<{
  ok: boolean;
  review?: ProductReview;
  tableMissing?: boolean;
  error?: string;
}> {
  const authCheck = await verifySupabaseAdminAccess();
  if (!authCheck.session || !authCheck.isAdmin) {
    return { ok: false, error: 'Verified admin authentication is required to manage reviews.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const cleanAuthor = input.author.trim().slice(0, 120);
  const cleanComment = input.comment.trim().slice(0, 3000);
  const clampedRating = Math.min(5, Math.max(1, Math.round(input.rating)));

  try {
    const { data: existing, error: selErr } = await client
      .from('product_reviews')
      .select('id')
      .eq('id', input.id)
      .maybeSingle();

    if (selErr) {
      const msg = (selErr.message || '').toLowerCase();
      if (selErr.code === 'PGRST205' || selErr.code === '42P01' || msg.includes('product_reviews')) {
        return { ok: false, tableMissing: true, error: selErr.message };
      }
      return { ok: false, error: selErr.message };
    }

    const query = existing
      ? client
          .from('product_reviews')
          .update({
            product_id: input.productId,
            author: cleanAuthor,
            rating: clampedRating,
            comment: cleanComment,
            is_admin_curated: true,
          })
          .eq('id', input.id)
      : client.from('product_reviews').insert({
          id: input.id,
          product_id: input.productId,
          customer_id: authCheck.session.user.id,
          author: cleanAuthor,
          rating: clampedRating,
          comment: cleanComment,
          is_admin_curated: true,
          created_at: input.createdAt || new Date().toISOString(),
        });

    const { data, error } = await query
      .select('id, product_id, customer_id, author, rating, comment, is_admin_curated, created_at')
      .single();

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (error.code === 'PGRST205' || error.code === '42P01' || msg.includes('product_reviews')) {
        return { ok: false, tableMissing: true, error: error.message };
      }
      return { ok: false, error: error.message };
    }

    return { ok: true, review: mapDbReview(data as DbProductReviewRow) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save review.',
    };
  }
}

export async function adminDeleteProductReview(reviewId: string): Promise<{
  ok: boolean;
  tableMissing?: boolean;
  error?: string;
}> {
  const authCheck = await verifySupabaseAdminAccess();
  if (!authCheck.session || !authCheck.isAdmin) {
    return { ok: false, error: 'Verified admin authentication is required to delete reviews.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  try {
    const { error } = await client
      .from('product_reviews')
      .delete()
      .eq('id', reviewId);

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (error.code === 'PGRST205' || error.code === '42P01' || msg.includes('product_reviews')) {
        return { ok: false, tableMissing: true, error: error.message };
      }
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete review.',
    };
  }
}

export interface CustomerMessage {
  id: string;
  recipientUserId: string;
  senderAdminId: string | null;
  subject: string;
  body: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

interface DbCustomerMessageRow {
  id: string;
  recipient_user_id: string;
  sender_admin_id: string | null;
  subject: string;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export async function fetchMyCustomerMessages(): Promise<{
  ok: boolean;
  messages: CustomerMessage[];
  tableMissing?: boolean;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, messages: [], error: 'Supabase is not configured.' };
  const { data: sessionData } = await client.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return { ok: true, messages: [] };

  try {
    const { data, error } = await client
      .from('customer_messages')
      .select('id, recipient_user_id, sender_admin_id, subject, body, is_read, read_at, created_at')
      .eq('recipient_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (error.code === 'PGRST205' || error.code === '42P01' || msg.includes('customer_messages')) {
        return { ok: true, messages: [], tableMissing: true };
      }
      return { ok: false, messages: [], error: error.message };
    }

    const mapped: CustomerMessage[] = ((data || []) as DbCustomerMessageRow[]).map((r) => ({
      id: r.id,
      recipientUserId: r.recipient_user_id,
      senderAdminId: r.sender_admin_id,
      subject: r.subject,
      body: r.body,
      isRead: Boolean(r.is_read),
      readAt: r.read_at,
      createdAt: r.created_at,
    }));

    return { ok: true, messages: mapped };
  } catch (err) {
    return {
      ok: false,
      messages: [],
      error: err instanceof Error ? err.message : 'Unable to fetch inbox messages.',
    };
  }
}

export async function markCustomerMessageRead(messageId: string): Promise<{
  ok: boolean;
  readAt?: string | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  try {
    const { data, error } = await client.rpc('mark_my_message_read', {
      p_message_id: messageId,
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    const resObj = (data || {}) as { ok?: boolean; read_at?: string | null; error?: string };
    if (resObj.ok === false) {
      return { ok: false, error: resObj.error || 'Unable to mark message read.' };
    }
    return { ok: true, readAt: resObj.read_at ?? new Date().toISOString() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to mark message read.',
    };
  }
}

