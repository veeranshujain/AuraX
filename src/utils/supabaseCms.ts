import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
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

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!clientInstance) {
    clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

export async function verifySupabaseAdminAccess(): Promise<AdminAuthResult> {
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

  try {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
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
}

export function onSupabaseAuthStateChange(
  callback: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange(() => {
    callback();
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInSupabaseGoogle(): Promise<{ ok: boolean; error?: string }> {
  const configErr = getSupabaseConfigError();
  if (configErr) {
    return { ok: false, error: configErr };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase client is unavailable.' };
  }
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Supabase Google sign-in failed.',
    };
  }
}

export async function signOutSupabase(): Promise<{ ok: boolean; error?: string }> {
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
        ? sortProductsByCategorySequence(raw.products!)
        : DEFAULT_PRODUCTS,
      siteContent: hasSiteContent
        ? { ...DEFAULT_SITE_CONTENT, ...raw.siteContent }
        : DEFAULT_SITE_CONTENT,
      faqs: hasFaqs ? raw.faqs! : DEFAULT_FAQS,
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
      reviews: Array.isArray(raw.reviews) ? raw.reviews : DEFAULT_REVIEWS,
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
    const { data, error } = await client
      .from('aurax_cms_state')
      .upsert(
        {
          id: 'live',
          payload,
          updated_at: payload.updatedAt,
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

