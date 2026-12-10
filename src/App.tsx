import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle2, LogOut, Menu, Pencil, User, X } from 'lucide-react';
import { ShelfHero } from './components/ShelfHero';
import { AuraMotionProvider } from './components/CinematicMotion';
import { VisitorsBannerCopy } from './components/VisitorsBannerContent';
import { DetailSheet } from './components/DetailSheet';
import { StorefrontSections } from './components/StorefrontSections';
import {
  BagDrawer,
  type CustomerAuthMode,
  LibraryDrawer,
  WishlistDrawer,
} from './components/Drawers';
import { AdminDrawer } from './components/AdminDrawer';
import { EditTarget, EditableWrapper } from './components/EditableOverlay';
import { ContextualEditModal } from './components/ContextualEditModal';
import { GiftDeliveryModal } from './components/GiftDeliveryModal';
import {
  ComplianceCenterModal,
  type ComplianceDocType,
  CookieConsentBanner,
} from './components/ComplianceUi';
import { ConsultancySection } from './components/ConsultancySection';
import { AiSupportChatbotDock, AiWorkspaceSection } from './components/AiStudioUi';
import {
  DEFAULT_AI_MODULES_CONFIG,
  DEFAULT_COMPLIANCE_CONFIG,
  DEFAULT_CONSULTANCY_CONFIG,
  DEFAULT_ONLINE_VISITORS_CONFIG,
  DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
  DEFAULT_SECTION_VISIBILITY_CONFIG,
  normalizeOnlineVisitorsConfig,
} from './data/upgradeDefaults';
import {
  type PrivacyConsentPreferences,
  fetchLiveCounters,
  loadStoredPrivacyConsent,
  trackConsentedAnalyticsEvent,
} from './utils/siteHub';
import {
  FaqItem,
  Product,
  ProductReview,
  SiteContent,
  sortProductsByCategorySequence,
} from './data/products';
import type { HomepageInsightsConfig } from './data/insights';
import {
  CustomerUser,
  OrderCashbackSummary,
  OrderRecord,
  OwnedEdition,
  StoreState,
  downloadEditionLicenseFile,
  loadStoreState,
  saveStoreState,
} from './utils/storage';
import {
  ProductTextures,
  clearTextureCache,
  generateAllTextures,
} from './utils/textures';
import {
  type AdminAuthResult,
  type CmsWriteResult,
  type CustomerMessage,
  adminDeleteProductReview,
  adminSaveProductReview,
  consumePendingAdminOAuthFlag,
  consumePendingCustomerDrawerFlag,
  fetchMyCustomerMessages,
  fetchRemoteCmsPayload,
  getAuthenticatedCustomerProfile,
  inspectUrlOAuthAndAdminTrigger,
  isSupabaseConfigured,
  markCustomerMessageRead,
  onSupabaseAuthStateChange,
  publishRemoteCmsPayload,
  signOutSupabase,
  submitProductReview,
  syncCustomerProfile,
  verifySupabaseAdminAccess,
} from './utils/supabaseCms';
import {
  type SupportRequestRecord,
  createCheckoutOrder,
  downloadProtectedEdition,
  fetchCustomerOrdersAndLibrary,
  fetchMySupportRequests,
  markCustomerSupportReplyRead,
  submitCustomerSupportRequest,
  uploadPrivateProductDeliverableFile,
  upsertProtectedProductDeliverable,
} from './utils/supabaseOrders';

type ActiveDrawer = 'NONE' | 'NAV' | 'WISHLIST' | 'BAG' | 'LIBRARY' | 'ADMIN';

function isKnownAppPath(pathname: string): boolean {
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  return cleaned === '/' || cleaned === '/index.html' || cleaned === '/admin';
}

export interface AdminAuthState {
  checking: boolean;
  isAdmin: boolean;
  email: string | null;
  error: string | null;
}

export interface CmsSyncState {
  loading: boolean;
  syncing: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  remoteRowEmpty: boolean;
}

export default function App() {
  const [store, setStore] = useState<StoreState>(() => loadStoreState());
  const storeRef = useRef<StoreState>(store);
  storeRef.current = store;

  const visibleProducts = useMemo(() => {
    const list = store.products.filter((p) => p.visible !== false);
    const activeList = list.length > 0 ? list : store.products;
    return sortProductsByCategorySequence(activeList);
  }, [store.products]);

  const [, setActiveProductId] = useState<string>(
    () => visibleProducts[0]?.id || '',
  );
  const [focusSignal, setFocusSignal] = useState<{ productId: string; nonce: number } | null>(null);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [inspectOriginRect, setInspectOriginRect] = useState<DOMRect | null>(null);
  const [adminPreviewProduct, setAdminPreviewProduct] = useState<Product | null>(null);
  const [initialAdminEditProduct, setInitialAdminEditProduct] = useState<Product | null>(null);
  const returnToAdminAfterPreviewRef = useRef(false);
  const [drawer, setDrawer] = useState<ActiveDrawer>('NONE');
  const [libraryInitialTab, setLibraryInitialTab] = useState<'LIBRARY' | 'ORDERS' | 'INBOX' | 'CONSULTANCY'>('LIBRARY');
  const [libraryAuthMode, setLibraryAuthMode] = useState<CustomerAuthMode>('SIGNIN');
  const [libraryAuthNonce, setLibraryAuthNonce] = useState(0);
  const [passwordRecoveryActive, setPasswordRecoveryActive] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [customerMessages, setCustomerMessages] = useState<CustomerMessage[]>([]);
  const [customerSupportRequests, setCustomerSupportRequests] = useState<SupportRequestRecord[]>([]);
  const [reviewsRefreshKey, setReviewsRefreshKey] = useState(0);
  const [chapterViewerOpen, setChapterViewerOpen] = useState(false);
  const [giftRevealTarget, setGiftRevealTarget] = useState<{
    edition: OwnedEdition;
    cashback?: OrderCashbackSummary;
  } | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string>('home');
  const [editMode, setEditMode] = useState(false);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [liveVisitorsCount, setLiveVisitorsCount] = useState<number | null>(
    () => normalizeOnlineVisitorsConfig(store.siteContent.onlineVisitors).startCount,
  );
  const [livePurchasedTodayCount, setLivePurchasedTodayCount] = useState<number | null>(null);
  const [visitorsBannerDismissed, setVisitorsBannerDismissed] = useState(false);
  const [privacyConsent, setPrivacyConsent] = useState<PrivacyConsentPreferences | null>(() =>
    loadStoredPrivacyConsent(),
  );
  const [cookieBannerDismissed, setCookieBannerDismissed] = useState(false);
  const [complianceDoc, setComplianceDoc] = useState<ComplianceDocType>(null);
  const trackedPageViewRef = useRef(false);
  const [notFoundPath, setNotFoundPath] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return isKnownAppPath(window.location.pathname) ? null : window.location.pathname;
  });
  const pendingDeepLinkProductIdRef = useRef<string | null>(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('product')?.trim() || null
      : null,
  );

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  const [adminAuth, setAdminAuth] = useState<AdminAuthState>({
    checking: true,
    isAdmin: false,
    email: null,
    error: null,
  });

  const [cmsStatus, setCmsStatus] = useState<CmsSyncState>({
    loading: true,
    syncing: false,
    error: null,
    lastSyncedAt: null,
    remoteRowEmpty: false,
  });

  const [textures, setTextures] = useState<Record<string, ProductTextures>>(() =>
    generateAllTextures(store.products, store.currency),
  );

  const syncCustomerSessionAndOrders = useCallback(async () => {
    const profile = await getAuthenticatedCustomerProfile();
    if (!profile) {
      setStore((prev) => ({
        ...prev,
        user: null,
        orders: [],
        library: [],
      }));
      setCustomerMessages([]);
      setCustomerSupportRequests([]);
      setGiftRevealTarget(null);
      setOrdersError(null);
      return;
    }

    setStore((prev) => ({
      ...prev,
      user: { id: profile.id, name: profile.name, email: profile.email },
    }));

    void syncCustomerProfile();

    setOrdersLoading(true);
    const [res, msgRes, suppRes] = await Promise.all([
      fetchCustomerOrdersAndLibrary(),
      fetchMyCustomerMessages(),
      fetchMySupportRequests(),
    ]);
    setOrdersLoading(false);
    if (msgRes.ok) {
      setCustomerMessages(msgRes.messages);
    }
    if (suppRes.ok) {
      setCustomerSupportRequests(suppRes.requests);
    }
    if (!res.ok) {
      setOrdersError(res.error || 'Failed to load orders from Supabase.');
      return;
    }
    setOrdersError(null);
    setStore((prev) => ({
      ...prev,
      orders: res.orders,
      library: res.library,
    }));

    // Auto-trigger verified-paid 3D Mystery Gift Reveal at most once per confirmed paid order
    if (typeof window !== 'undefined' && res.orders.length > 0 && res.library.length > 0) {
      for (const order of res.orders) {
        if (order.status !== 'Paid' && order.status !== 'Fulfilled') continue;
        const ownedForOrder = res.library.find((ed) => ed.orderId === order.id);
        if (!ownedForOrder) continue;
        const seenKey = `aurax_gift_seen:${profile.id}:${order.id}`;
        let alreadySeen = false;
        try {
          alreadySeen = window.localStorage.getItem(seenKey) === '1';
        } catch {
          alreadySeen = true;
        }
        if (!alreadySeen) {
          try {
            window.localStorage.setItem(seenKey, '1');
          } catch {
            // ignore storage write failures
          }
          setGiftRevealTarget({
            edition: ownedForOrder,
            cashback: order.cashback,
          });
          break;
        }
      }
    }
  }, []);

  const refreshAdminAuth = useCallback(async (): Promise<AdminAuthResult> => {
    setAdminAuth((prev) => ({ ...prev, checking: true }));
    const result = await verifySupabaseAdminAccess();
    setAdminAuth({
      checking: false,
      isAdmin: result.isAdmin,
      email: result.email,
      error: result.error || null,
    });
    if (!result.isAdmin) {
      setEditMode(false);
      setEditTarget(null);
    }
    return result;
  }, []);

  // Verify Supabase session, DB is_admin(), password recovery events, and customer orders
  useEffect(() => {
    const urlTrigger = inspectUrlOAuthAndAdminTrigger();
    const pendingAdminOAuth = consumePendingAdminOAuthFlag();
    const pendingCustomerDrawer = consumePendingCustomerDrawerFlag();

    if (urlTrigger.isPasswordRecovery) {
      setPasswordRecoveryActive(true);
      setLibraryAuthMode('RECOVERY');
      setLibraryAuthNonce((n) => n + 1);
      setDrawer('LIBRARY');
    } else if (
      urlTrigger.wantsAdminDrawer ||
      (urlTrigger.hasCallbackParams && pendingAdminOAuth) ||
      pendingAdminOAuth
    ) {
      setDrawer('ADMIN');
    } else if (pendingCustomerDrawer) {
      setDrawer(pendingCustomerDrawer);
    }

    if (urlTrigger.oauthError && !pendingAdminOAuth && !urlTrigger.wantsAdminDrawer) {
      showToast(urlTrigger.oauthError, 'error');
    }

    const unsubscribe = onSupabaseAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryActive(true);
        setLibraryAuthMode('RECOVERY');
        setLibraryAuthNonce((n) => n + 1);
        setLibraryInitialTab('LIBRARY');
        setDrawer('LIBRARY');
      }
      void refreshAdminAuth();
      void syncCustomerSessionAndOrders();
    });

    void refreshAdminAuth();
    void syncCustomerSessionAndOrders();

    return unsubscribe;
  }, [refreshAdminAuth, showToast, syncCustomerSessionAndOrders]);

  const loadRemoteCms = useCallback(async () => {
    setCmsStatus((prev) => ({ ...prev, loading: true, error: null }));
    const res = await fetchRemoteCmsPayload();
    if (!res.ok) {
      setCmsStatus((prev) => ({
        ...prev,
        loading: false,
        error: res.error || 'Failed to read live CMS state from Supabase.',
      }));
      return;
    }

    if (res.payload) {
      const payload = res.payload;
      setStore((prev) => ({
        ...prev,
        products: payload.products,
        siteContent: payload.siteContent,
        faqs: payload.faqs,
        insights: payload.insights,
        reviews: isSupabaseConfigured() ? [] : prev.reviews,
      }));
      setCmsStatus({
        loading: false,
        syncing: false,
        error: null,
        lastSyncedAt: res.updatedAt || payload.updatedAt,
        remoteRowEmpty: false,
      });
    } else {
      setCmsStatus({
        loading: false,
        syncing: false,
        error: null,
        lastSyncedAt: res.updatedAt || null,
        remoteRowEmpty: Boolean(res.isEmpty),
      });
    }
  }, []);

  // Hydrate remote CMS payload from Supabase public.aurax_cms_state (id = 'live')
  useEffect(() => {
    void loadRemoteCms();
  }, [loadRemoteCms]);

  const stripProductQueryParam = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const parsed = new URL(window.location.href);
      if (parsed.searchParams.has('product')) {
        parsed.searchParams.delete('product');
        const nextUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    } catch {
      // Ignore malformed URL errors gracefully
    }
  }, []);

  // Open ?product=<id> deep-linked product sheet once products/CMS resolve
  useEffect(() => {
    const deepId = pendingDeepLinkProductIdRef.current;
    if (!deepId || drawer !== 'NONE' || passwordRecoveryActive) return;

    const matched =
      store.products.find((p) => p.id === deepId) ||
      store.products.find((p) => p.id.toLowerCase() === deepId.toLowerCase());

    if (matched) {
      pendingDeepLinkProductIdRef.current = null;
      setAdminPreviewProduct(null);
      setInspectOriginRect(null);
      setActiveProductId(matched.id);
      setInspectingId(matched.id);
      return;
    }

    if (!cmsStatus.loading) {
      pendingDeepLinkProductIdRef.current = null;
      stripProductQueryParam();
    }
  }, [
    cmsStatus.loading,
    drawer,
    passwordRecoveryActive,
    store.products,
    stripProductQueryParam,
  ]);

  // Persist store changes to localStorage
  useEffect(() => {
    saveStoreState(store);
  }, [store]);

  // Regenerate canvas textures whenever products or currency change
  useEffect(() => {
    setTextures(generateAllTextures(store.products, store.currency));
  }, [store.products, store.currency]);

  const fontsLoadedRef = useRef(false);
  useEffect(() => {
    if (fontsLoadedRef.current || !document.fonts?.ready) return;
    let cancelled = false;
    document.fonts.ready.then(() => {
      if (cancelled || fontsLoadedRef.current) return;
      fontsLoadedRef.current = true;
      clearTextureCache();
      setTextures(
        generateAllTextures(storeRef.current.products, storeRef.current.currency, true),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Close Chapter Viewer automatically if DetailSheet closes or switches product
  useEffect(() => {
    if (!inspectingId) {
      setChapterViewerOpen(false);
    }
  }, [inspectingId]);

  // Persistent Activity Banner & Auto-Counter Settings
  const onlineVisitorsCfg = useMemo(
    () => normalizeOnlineVisitorsConfig(store.siteContent.onlineVisitors),
    [store.siteContent.onlineVisitors],
  );
  const purchasedTodayAutoCfg = useMemo(
    () => ({
      ...DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
      ...(store.siteContent.purchasedTodayAuto || {}),
    }),
    [store.siteContent.purchasedTodayAuto],
  );
  const sectionVisibilityCfg = useMemo(
    () => ({
      ...DEFAULT_SECTION_VISIBILITY_CONFIG,
      ...(store.siteContent.sectionVisibility || {}),
    }),
    [store.siteContent.sectionVisibility],
  );
  const consultancyCfg = useMemo(
    () => ({
      ...DEFAULT_CONSULTANCY_CONFIG,
      ...(store.siteContent.consultancy || {}),
    }),
    [store.siteContent.consultancy],
  );
  const aiModulesCfg = useMemo(
    () => ({
      ...DEFAULT_AI_MODULES_CONFIG,
      ...(store.siteContent.aiSettings || {}),
    }),
    [store.siteContent.aiSettings],
  );
  const complianceCfg = useMemo(
    () => ({
      ...DEFAULT_COMPLIANCE_CONFIG,
      ...(store.siteContent.compliance || {}),
    }),
    [store.siteContent.compliance],
  );

  // Separate synchronized loop for Online Visitors simulated counter honoring movementMode & [minCount, maxCount]
  useEffect(() => {
    if (notFoundPath || onlineVisitorsCfg.enabled === false) return;
    let active = true;
    const minC = Math.max(1, onlineVisitorsCfg.minCount);
    const maxC = Math.max(minC, onlineVisitorsCfg.maxCount);
    const mode = onlineVisitorsCfg.movementMode;
    const clampedStart = Math.min(maxC, Math.max(minC, onlineVisitorsCfg.startCount));

    setLiveVisitorsCount(clampedStart);

    const stepLocal = (curr: number): number => {
      const clamped = Math.min(maxC, Math.max(minC, curr));
      if (mode === 'static') return clampedStart;
      if (mode === 'increasing') return clamped < maxC ? clamped + 1 : maxC;
      if (mode === 'decreasing') return clamped > minC ? clamped - 1 : minC;
      if (minC === maxC) return minC;
      const goUp = Math.random() >= 0.5;
      if (goUp) return clamped < maxC ? clamped + 1 : clamped - 1;
      return clamped > minC ? clamped - 1 : clamped + 1;
    };

    const syncVisitors = async (allowLocalStep: boolean) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (mode === 'static') {
        if (active) setLiveVisitorsCount(clampedStart);
        return;
      }

      if (isSupabaseConfigured()) {
        const res = await fetchLiveCounters();
        if (!active) return;
        if (res.ok && res.onlineVisitors) {
          const remote = res.onlineVisitors;
          const serverMatchesPolicy =
            remote.movement_mode === mode &&
            remote.min_value === minC &&
            remote.max_value === maxC;
          if (serverMatchesPolicy) {
            setLiveVisitorsCount(Math.min(maxC, Math.max(minC, remote.current_value)));
            return;
          }
        }
      }

      if (!allowLocalStep || !active) return;
      setLiveVisitorsCount((prev) => stepLocal(prev ?? clampedStart));
    };

    void syncVisitors(false);
    if (mode === 'static') {
      return () => {
        active = false;
      };
    }

    const intervalMs = Math.max(5, onlineVisitorsCfg.updateIntervalSeconds || 18) * 1000;
    const id = window.setInterval(() => {
      void syncVisitors(true);
    }, intervalMs);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [
    notFoundPath,
    onlineVisitorsCfg.enabled,
    onlineVisitorsCfg.startCount,
    onlineVisitorsCfg.minCount,
    onlineVisitorsCfg.maxCount,
    onlineVisitorsCfg.movementMode,
    onlineVisitorsCfg.updateIntervalSeconds,
  ]);

  useEffect(() => {
    if (notFoundPath || !isSupabaseConfigured()) return;
    let active = true;
    const syncPurchased = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const res = await fetchLiveCounters();
      if (!active || !res.ok) return;
      if (res.purchasedToday && purchasedTodayAutoCfg.enabled !== false) {
        setLivePurchasedTodayCount(Math.max(0, res.purchasedToday.current_value));
      } else {
        setLivePurchasedTodayCount(null);
      }
    };
    void syncPurchased();
    const intervalSec = Math.max(15, purchasedTodayAutoCfg.updateIntervalSeconds || 45);
    const id = window.setInterval(() => {
      void syncPurchased();
    }, intervalSec * 1000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [
    notFoundPath,
    purchasedTodayAutoCfg.enabled,
    purchasedTodayAutoCfg.updateIntervalSeconds,
  ]);

  // Track consented page view strictly once analytics consent is granted
  useEffect(() => {
    if (!privacyConsent?.analytics || trackedPageViewRef.current || notFoundPath) return;
    trackedPageViewRef.current = true;
    void trackConsentedAnalyticsEvent({ eventType: 'page_view' });
  }, [privacyConsent?.analytics, notFoundPath]);

  // Step-by-step Mobile & Browser Back Navigation Coordinator for active modals/drawers
  const historyOverlayDepthRef = useRef(0);
  const ignoreNextPopStateRef = useRef(0);
  const overlayRefs = useRef({
    drawer,
    inspectingId,
    giftRevealTarget,
    editTarget,
    isAdmin: adminAuth.isAdmin,
    chapterViewerOpen,
    complianceDoc,
  });
  overlayRefs.current = {
    drawer,
    inspectingId,
    giftRevealTarget,
    editTarget,
    isAdmin: adminAuth.isAdmin,
    chapterViewerOpen,
    complianceDoc,
  };

  const activeOverlayDepth =
    (drawer !== 'NONE' ? 1 : 0) +
    (inspectingId ? 1 : 0) +
    (giftRevealTarget ? 1 : 0) +
    (adminAuth.isAdmin && editTarget ? 1 : 0) +
    (chapterViewerOpen ? 1 : 0) +
    (complianceDoc ? 1 : 0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (activeOverlayDepth > historyOverlayDepthRef.current) {
      while (historyOverlayDepthRef.current < activeOverlayDepth) {
        historyOverlayDepthRef.current += 1;
        window.history.pushState(
          { __auraxOverlayDepth: historyOverlayDepthRef.current },
          '',
          window.location.href,
        );
      }
    } else if (activeOverlayDepth < historyOverlayDepthRef.current) {
      const diff = historyOverlayDepthRef.current - activeOverlayDepth;
      historyOverlayDepthRef.current = activeOverlayDepth;
      ignoreNextPopStateRef.current += 1;
      window.history.go(-diff);
    }
  }, [activeOverlayDepth]);

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      setNotFoundPath(isKnownAppPath(p) ? null : p);

      if (ignoreNextPopStateRef.current > 0) {
        ignoreNextPopStateRef.current -= 1;
        if (!overlayRefs.current.inspectingId && historyOverlayDepthRef.current === 0) {
          stripProductQueryParam();
        }
        return;
      }

      const curr = overlayRefs.current;
      if (curr.complianceDoc) {
        historyOverlayDepthRef.current = Math.max(0, historyOverlayDepthRef.current - 1);
        setComplianceDoc(null);
      } else if (curr.chapterViewerOpen) {
        historyOverlayDepthRef.current = Math.max(0, historyOverlayDepthRef.current - 1);
        setChapterViewerOpen(false);
      } else if (curr.isAdmin && curr.editTarget) {
        historyOverlayDepthRef.current = Math.max(0, historyOverlayDepthRef.current - 1);
        setEditTarget(null);
      } else if (curr.giftRevealTarget) {
        historyOverlayDepthRef.current = Math.max(0, historyOverlayDepthRef.current - 1);
        setGiftRevealTarget(null);
      } else if (curr.inspectingId) {
        historyOverlayDepthRef.current = Math.max(0, historyOverlayDepthRef.current - 1);
        setInspectingId(null);
        setAdminPreviewProduct(null);
        stripProductQueryParam();
        if (returnToAdminAfterPreviewRef.current) {
          returnToAdminAfterPreviewRef.current = false;
          setDrawer('ADMIN');
        }
      } else if (curr.drawer !== 'NONE') {
        historyOverlayDepthRef.current = Math.max(0, historyOverlayDepthRef.current - 1);
        setDrawer('NONE');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [stripProductQueryParam]);

  // Global Escape + private Admin shortcut (Ctrl/Cmd + Shift + A)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === 'a'
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        const isTyping =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean(target?.isContentEditable);
        if (!isTyping) {
          e.preventDefault();
          setDrawer((curr) => (curr === 'ADMIN' ? 'NONE' : 'ADMIN'));
          return;
        }
      }

      if (e.key !== 'Escape') return;
      if (complianceDoc) {
        setComplianceDoc(null);
      } else if (chapterViewerOpen) {
        setChapterViewerOpen(false);
      } else if (editTarget) {
        setEditTarget(null);
      } else if (giftRevealTarget) {
        setGiftRevealTarget(null);
      } else if (drawer !== 'NONE') {
        setDrawer('NONE');
      } else if (inspectingId) {
        setInspectingId(null);
        setAdminPreviewProduct(null);
        if (returnToAdminAfterPreviewRef.current) {
          returnToAdminAfterPreviewRef.current = false;
          setDrawer('ADMIN');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [complianceDoc, chapterViewerOpen, drawer, inspectingId, editTarget, giftRevealTarget]);

  // Active nav highlight via IntersectionObserver for both desktop & <1024px mobile subnav
  useEffect(() => {
    if (notFoundPath || typeof IntersectionObserver === 'undefined') return;
    const sectionIds = ['home', 'catalog-grid', 'consultancy', 'ai-workspace', 'about-us', 'help-support'];
    const observed = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (observed.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.target.id) {
            setActiveSectionId(entry.target.id);
          }
        }
      },
      { rootMargin: '-32% 0px -52% 0px', threshold: 0.01 },
    );
    observed.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [notFoundPath]);

  const bagCount = useMemo(
    () => Object.values(store.bag).reduce((sum, n) => sum + n, 0),
    [store.bag],
  );

  const inspectingProduct = useMemo(() => {
    if (adminPreviewProduct && adminPreviewProduct.id === inspectingId) {
      return adminPreviewProduct;
    }
    return store.products.find((p) => p.id === inspectingId) || null;
  }, [adminPreviewProduct, store.products, inspectingId]);

  const inspectingOwned = useMemo(
    () =>
      inspectingProduct
        ? store.library.find((item) => item.productId === inspectingProduct.id)
        : undefined,
    [inspectingProduct, store.library],
  );

  useEffect(() => {
    if (inspectingProduct) {
      document.title = `${inspectingProduct.title} · AuraX`;
    } else if (notFoundPath) {
      document.title = 'Page Not Found · AuraX';
    } else {
      document.title = 'AuraX — Curated Digital Editions · Beyond Digital. Beyond Ordinary.';
    }
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical && typeof window !== 'undefined') {
      canonical.href = notFoundPath
        ? window.location.href
        : `${window.location.origin}/`;
    }
  }, [inspectingProduct, notFoundPath]);

  const scrollToSection = useCallback((sectionId: string) => {
    setDrawer('NONE');
    setInspectingId(null);
    setAdminPreviewProduct(null);
    returnToAdminAfterPreviewRef.current = false;
    if (notFoundPath) {
      window.history.pushState({}, '', '/');
      setNotFoundPath(null);
      if (sectionId === 'home') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    if (sectionId === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [notFoundPath]);

  const handleInspect = useCallback((productId: string, rect: DOMRect | null) => {
    setActiveProductId(productId);
    setFocusSignal((prev) => ({ productId, nonce: (prev?.nonce || 0) + 1 }));
    setInspectOriginRect(rect);
    setInspectingId(productId);
    void trackConsentedAnalyticsEvent({ eventType: 'product_view', productId });
  }, []);

  const handleFocusOnShelf = useCallback((productId: string) => {
    setActiveProductId(productId);
    setFocusSignal((prev) => ({ productId, nonce: (prev?.nonce || 0) + 1 }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleExploreStore = useCallback(() => {
    const el = document.getElementById('home-highlights') || document.getElementById('catalog-grid');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleAddToBag = useCallback(
    (productId: string) => {
      const target = storeRef.current.products.find((p) => p.id === productId);
      if (target && target.available === false) return;
      setStore((prev) => ({
        ...prev,
        bag: {
          ...prev.bag,
          [productId]: (prev.bag[productId] || 0) + 1,
        },
      }));
      void trackConsentedAnalyticsEvent({ eventType: 'add_to_cart', productId });
      if (target) {
        showToast(`Added "${target.title}" to cart.`);
      }
    },
    [showToast],
  );

  const handleBuyNow = useCallback((productId: string) => {
    setStore((prev) => {
      const target = prev.products.find((p) => p.id === productId);
      if (target && target.available === false) return prev;
      return {
        ...prev,
        bag: {
          ...prev.bag,
          [productId]: Math.max(1, prev.bag[productId] || 0),
        },
      };
    });
    void trackConsentedAnalyticsEvent({ eventType: 'add_to_cart', productId });
    setInspectingId(null);
    setAdminPreviewProduct(null);
    setDrawer('BAG');
  }, []);

  const handleSetQty = useCallback((productId: string, qty: number) => {
    setStore((prev) => {
      const nextBag = { ...prev.bag };
      if (qty <= 0) {
        delete nextBag[productId];
      } else {
        nextBag[productId] = qty;
      }
      return { ...prev, bag: nextBag };
    });
  }, []);

  const handleToggleWishlist = useCallback(
    (productId: string) => {
      const target = storeRef.current.products.find((p) => p.id === productId);
      const alreadySaved = storeRef.current.wishlist.includes(productId);
      setStore((prev) => {
        const exists = prev.wishlist.includes(productId);
        const nextWishlist = exists
          ? prev.wishlist.filter((id) => id !== productId)
          : [productId, ...prev.wishlist];
        return { ...prev, wishlist: nextWishlist };
      });
      if (target) {
        showToast(
          alreadySaved
            ? `Removed "${target.title}" from wishlist.`
            : `Saved "${target.title}" to wishlist.`,
        );
      }
    },
    [showToast],
  );

  const handleMoveWishlistToCart = useCallback(
    (productId: string) => {
      const target = storeRef.current.products.find((p) => p.id === productId);
      if (target && target.available === false) return;
      setStore((prev) => ({
        ...prev,
        wishlist: prev.wishlist.filter((id) => id !== productId),
        bag: {
          ...prev.bag,
          [productId]: (prev.bag[productId] || 0) + 1,
        },
      }));
      if (target) {
        showToast(`Moved "${target.title}" to cart.`);
      }
      setDrawer('BAG');
    },
    [showToast],
  );

  const handleCreateOrder = useCallback(
    async (
      name: string,
      email: string,
      idempotencyKey?: string,
      options?: { couponCode?: string },
    ): Promise<{
      ok: boolean;
      order?: OrderRecord;
      paymentUrl?: string | null;
      paymentUrlError?: string | null;
      error?: string;
    }> => {
      const curr = storeRef.current;
      const entries = curr.products
        .filter((p) => (curr.bag[p.id] || 0) > 0 && p.available !== false)
        .map((p) => ({
          productId: p.id,
          quantity: curr.bag[p.id],
        }));
      if (entries.length === 0) {
        return { ok: false, error: 'Your cart is empty.' };
      }

      void trackConsentedAnalyticsEvent({
        eventType: 'checkout_initiated',
        productId: entries[0]?.productId,
      });

      const res = await createCheckoutOrder({
        items: entries,
        customerName: name,
        customerEmail: email,
        idempotencyKey,
        couponCode: options?.couponCode,
      });

      if (res.ok && res.order) {
        setStore((prev) => ({
          ...prev,
          bag: {},
          orders: [res.order!, ...prev.orders.filter((o) => o.id !== res.order!.id)],
        }));
      }

      return res;
    },
    [],
  );

  const handleMarkMessageRead = useCallback(async (messageId: string) => {
    const nowIso = new Date().toISOString();
    setCustomerMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && (!m.isRead || !m.readAt)
          ? { ...m, isRead: true, readAt: m.readAt || nowIso }
          : m,
      ),
    );
    await markCustomerMessageRead(messageId);
  }, []);

  const handleMarkSupportReplyRead = useCallback(async (requestId: string) => {
    const nowIso = new Date().toISOString();
    setCustomerSupportRequests((prev) =>
      prev.map((sr) =>
        sr.id === requestId && !sr.customerReadAt
          ? { ...sr, customerReadAt: nowIso }
          : sr,
      ),
    );
    await markCustomerSupportReplyRead(requestId);
  }, []);

  const handleOpenGiftRevealForEdition = useCallback((edition: OwnedEdition) => {
    const matchedOrder = storeRef.current.orders.find((o) => o.id === edition.orderId);
    if (!matchedOrder || (matchedOrder.status !== 'Paid' && matchedOrder.status !== 'Fulfilled')) {
      return;
    }
    setGiftRevealTarget({
      edition,
      cashback: matchedOrder.cashback,
    });
  }, []);

  const handleOpenGiftRevealForOrder = useCallback((order: OrderRecord) => {
    if (order.status !== 'Paid' && order.status !== 'Fulfilled') return;
    const owned =
      storeRef.current.library.find((ed) => ed.orderId === order.id) ||
      storeRef.current.library.find((ed) =>
        order.items.some((item) => item.productId === ed.productId),
      );
    if (!owned) return;
    setGiftRevealTarget({
      edition: owned,
      cashback: order.cashback,
    });
  }, []);

  const handleDownloadOwned = useCallback(
    async (edition: OwnedEdition) => {
      setDownloadError(null);
      const product = storeRef.current.products.find((p) => p.id === edition.productId);
      const res = await downloadProtectedEdition(edition, product, storeRef.current.user?.name);
      if (!res.ok) {
        const msg = res.error || 'Unable to verify paid entitlement for download.';
        setDownloadError(msg);
        showToast(msg, 'error');
        return res;
      }
      showToast(
        res.externalUrl
          ? `${edition.title} unlocked — external link ready.`
          : `Downloaded "${edition.title}" bundle.`,
      );
      return res;
    },
    [showToast],
  );

  const handleDownloadOrder = useCallback(
    async (order: OrderRecord) => {
      if (order.status !== 'Paid' && order.status !== 'Fulfilled') {
        const msg = 'Payment verification is required before downloading editions.';
        setDownloadError(msg);
        return { ok: false, error: msg };
      }
      setDownloadError(null);
      const externalUrls: { title: string; url: string }[] = [];
      for (const it of order.items) {
        const owned =
          storeRef.current.library.find(
            (l) => l.productId === it.productId && l.orderId === order.id,
          ) || storeRef.current.library.find((l) => l.productId === it.productId);
        const product = storeRef.current.products.find((p) => p.id === it.productId);
        const targetOwned: OwnedEdition = owned || {
          productId: it.productId,
          title: it.title || product?.title || it.productId,
          categoryLabel: product?.categoryLabel || 'Edition',
          shortFormat: product?.shortFormat || 'Digital Edition',
          version: product?.version || 'v1.0',
          licenseKey: 'AURAX-VERIFIED',
          orderId: order.id,
          purchasedAt: order.paidAt || order.createdAt,
        };
        const res = await downloadProtectedEdition(targetOwned, product, order.customerName);
        if (!res.ok) {
          const msg = res.error || 'Unable to verify paid entitlement for download.';
          setDownloadError(msg);
          return { ok: false, externalUrls, error: msg };
        }
        if (res.externalUrl) {
          externalUrls.push({ title: it.title, url: res.externalUrl });
        }
      }
      showToast('Edition bundle downloaded.');
      return { ok: true, externalUrls };
    },
    [showToast],
  );

  const handleDownloadLicense = useCallback(
    (edition: OwnedEdition) => {
      const product = storeRef.current.products.find((p) => p.id === edition.productId);
      downloadEditionLicenseFile(edition, product, storeRef.current.user?.name);
      showToast(`Downloaded license (.txt) for "${edition.title}".`);
    },
    [showToast],
  );

  const openCustomerAuth = useCallback((mode: 'SIGNIN' | 'SIGNUP') => {
    setPasswordRecoveryActive(false);
    setLibraryAuthMode(mode);
    setLibraryAuthNonce((n) => n + 1);
    setLibraryInitialTab('LIBRARY');
    setDrawer('LIBRARY');
  }, []);

  const handleCustomerAuthSuccess = useCallback(
    async (user: CustomerUser) => {
      setPasswordRecoveryActive(false);
      setStore((prev) => ({ ...prev, user }));
      await syncCustomerSessionAndOrders();
    },
    [syncCustomerSessionAndOrders],
  );

  const handleSignOut = useCallback(async () => {
    await signOutSupabase();
    setPasswordRecoveryActive(false);
    setEditMode(false);
    setEditTarget(null);
    setCustomerMessages([]);
    setCustomerSupportRequests([]);
    setGiftRevealTarget(null);
    setStore((prev) => ({
      ...prev,
      user: null,
      orders: [],
      library: [],
    }));
    await refreshAdminAuth();
    showToast('Signed out.');
  }, [refreshAdminAuth, showToast]);

  const handleSubmitSupportTicket = useCallback(
    async (ticket: {
      name: string;
      email: string;
      topic: string;
      message: string;
      productId?: string | null;
      orderId?: string | null;
    }): Promise<{ ok: boolean; ticketCode?: string; error?: string }> => {
      if (isSupabaseConfigured()) {
        const res = await submitCustomerSupportRequest({
          requesterName: ticket.name,
          requesterEmail: ticket.email,
          topic: ticket.topic,
          message: ticket.message,
          productId: ticket.productId ?? null,
          orderId: ticket.orderId ?? null,
        });
        if (!res.ok || !res.request) {
          const msg = res.error || 'Unable to submit support request.';
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        if (storeRef.current.user) {
          const suppRes = await fetchMySupportRequests();
          if (suppRes.ok) {
            setCustomerSupportRequests(suppRes.requests);
          }
        }
        showToast(`Support request ${res.request.ticketCode} submitted.`);
        return { ok: true, ticketCode: res.request.ticketCode };
      }

      const fallbackCode = `TKT-${Math.floor(1000 + Math.random() * 9000)}`;
      setStore((prev) => ({
        ...prev,
        supportTickets: [
          {
            id: fallbackCode,
            createdAt: new Date().toISOString(),
            name: ticket.name,
            email: ticket.email,
            topic: ticket.topic,
            message: ticket.message,
            resolved: false,
          },
          ...prev.supportTickets,
        ],
      }));
      showToast('Support request submitted. We will reply within 12 hours.');
      return { ok: true, ticketCode: fallbackCode };
    },
    [showToast],
  );

  // Admin & Inline Edit Live Handlers + Awaited Supabase CMS Sync
  const commitCmsState = useCallback(
    async (next: StoreState): Promise<CmsWriteResult> => {
      if (!adminAuth.isAdmin) {
        const errMsg =
          adminAuth.error ||
          'Only verified admins (public.is_admin()) can perform CMS writes.';
        setCmsStatus((prev) => ({ ...prev, error: errMsg }));
        return { ok: false, error: errMsg };
      }

      const nowIso = new Date().toISOString();
      setCmsStatus((prev) => ({ ...prev, syncing: true, error: null }));

      const res = await publishRemoteCmsPayload({
        products: next.products,
        siteContent: next.siteContent,
        faqs: next.faqs,
        insights: next.insights,
        reviews: next.reviews,
        updatedAt: nowIso,
      });

      if (!res.ok) {
        const errMsg = res.error || 'Failed to publish CMS changes to Supabase.';
        setCmsStatus((prev) => ({
          ...prev,
          syncing: false,
          error: errMsg,
        }));
        return { ok: false, error: errMsg };
      }

      storeRef.current = next;
      setStore(next);
      setCmsStatus({
        loading: false,
        syncing: false,
        error: null,
        lastSyncedAt: res.updatedAt || nowIso,
        remoteRowEmpty: false,
      });
      return res;
    },
    [adminAuth.error, adminAuth.isAdmin],
  );

  const handlePublishCurrentCmsSnapshot = useCallback(async (): Promise<CmsWriteResult> => {
    return commitCmsState(storeRef.current);
  }, [commitCmsState]);

  const handleSaveProduct = useCallback(
    async (
      product: Product,
      options?: { clearDigitalFile?: boolean; deliverableFile?: File | null },
    ): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      const {
        digitalFileDataUrl,
        deliverableExternalUrl,
        tableOfContents: _protectedToc,
        ...publicMetadataBase
      } = product;
      const publicMetadata: Product = isSupabaseConfigured()
        ? publicMetadataBase
        : product;

      let uploadedStorage:
        | {
            bucket: string;
            path: string;
            fileName: string;
            mimeType: string;
            fileSizeBytes: number;
          }
        | undefined;

      if (options?.deliverableFile) {
        const upRes = await uploadPrivateProductDeliverableFile(
          product.id,
          options.deliverableFile,
        );
        if (!upRes.ok || !upRes.bucket || !upRes.path) {
          return {
            ok: false,
            error: upRes.error || 'Failed to upload deliverable file to private storage.',
          };
        }
        uploadedStorage = {
          bucket: upRes.bucket,
          path: upRes.path,
          fileName: upRes.fileName || options.deliverableFile.name,
          mimeType: upRes.mimeType || options.deliverableFile.type || 'application/pdf',
          fileSizeBytes: upRes.fileSizeBytes ?? options.deliverableFile.size,
        };
      }

      const shouldSyncDeliverable =
        Boolean(uploadedStorage) ||
        options !== undefined ||
        digitalFileDataUrl !== undefined ||
        deliverableExternalUrl !== undefined;

      if (shouldSyncDeliverable) {
        const delivRes = await upsertProtectedProductDeliverable({
          productId: product.id,
          fileName: options?.clearDigitalFile
            ? null
            : uploadedStorage
              ? uploadedStorage.fileName
              : undefined,
          mimeType: uploadedStorage?.mimeType,
          fileSizeBytes: uploadedStorage?.fileSizeBytes,
          storageBucket: uploadedStorage?.bucket,
          storagePath: uploadedStorage?.path,
          externalUrl:
            deliverableExternalUrl !== undefined
              ? deliverableExternalUrl || null
              : options !== undefined
                ? null
                : undefined,
          clearFile: Boolean(options?.clearDigitalFile),
        });
        if (!delivRes.ok) {
          return {
            ok: false,
            error:
              delivRes.error ||
              'Failed to store protected digital deliverable metadata.',
          };
        }
      }

      const nextPublicMetadata: Product = uploadedStorage
        ? {
            ...publicMetadata,
            digitalFileName: uploadedStorage.fileName,
          }
        : options?.clearDigitalFile
          ? {
              ...publicMetadata,
              digitalFileName: undefined,
            }
          : publicMetadata;

      const idx = curr.products.findIndex((p) => p.id === product.id);
      const nextProducts = sortProductsByCategorySequence(
        idx >= 0
          ? curr.products.map((p) => (p.id === product.id ? nextPublicMetadata : p))
          : [nextPublicMetadata, ...curr.products],
      );
      const cmsRes = await commitCmsState({ ...curr, products: nextProducts });
      if (!cmsRes.ok) return cmsRes;

      showToast(`"${product.title}" saved live to Supabase.`);
      return cmsRes;
    },
    [commitCmsState, showToast],
  );

  const handlePreviewProductFromAdmin = useCallback((draft: Product) => {
    const {
      digitalFileDataUrl: _strippedBinary,
      deliverableExternalUrl: _strippedExternal,
      ...publicDraft
    } = draft;
    returnToAdminAfterPreviewRef.current = true;
    setAdminPreviewProduct(publicDraft);
    setInspectOriginRect(null);
    setInspectingId(publicDraft.id);
    setDrawer('NONE');
  }, []);

  const handleApplyProductPatch = useCallback(
    async (productId: string, patch: Partial<Product>): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      const nextProducts = curr.products.map((p) =>
        p.id === productId ? { ...p, ...patch } : p,
      );
      return commitCmsState({ ...curr, products: nextProducts });
    },
    [commitCmsState],
  );

  const handleDeleteProduct = useCallback(
    async (productId: string): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      if (curr.products.length <= 1) {
        return { ok: false, error: 'At least one product must remain in the catalog.' };
      }
      const nextBag = { ...curr.bag };
      delete nextBag[productId];
      return commitCmsState({
        ...curr,
        products: curr.products.filter((p) => p.id !== productId),
        wishlist: curr.wishlist.filter((id) => id !== productId),
        bag: nextBag,
      });
    },
    [commitCmsState],
  );

  const handleUpdateSiteContent = useCallback(
    async (siteContent: SiteContent): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      return commitCmsState({ ...curr, siteContent });
    },
    [commitCmsState],
  );

  const handleApplySiteContentPatch = useCallback(
    async (patch: Partial<SiteContent>): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      return commitCmsState({
        ...curr,
        siteContent: { ...curr.siteContent, ...patch },
      });
    },
    [commitCmsState],
  );

  const handleUpdateInsights = useCallback(
    async (insights: HomepageInsightsConfig): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      return commitCmsState({ ...curr, insights });
    },
    [commitCmsState],
  );

  const handleSaveFaq = useCallback(
    async (faq: FaqItem): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      const exists = curr.faqs.some((f) => f.id === faq.id);
      const nextFaqs = exists
        ? curr.faqs.map((f) => (f.id === faq.id ? faq : f))
        : [...curr.faqs, faq];
      return commitCmsState({ ...curr, faqs: nextFaqs });
    },
    [commitCmsState],
  );

  const handleDeleteFaq = useCallback(
    async (faqId: string): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      return commitCmsState({
        ...curr,
        faqs: curr.faqs.filter((f) => f.id !== faqId),
      });
    },
    [commitCmsState],
  );

  const handleAddReview = useCallback(
    async (input: {
      productId: string;
      author: string;
      rating: number;
      comment: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!storeRef.current.user) {
        const msg = 'Please sign in to submit a review.';
        showToast(msg, 'error');
        openCustomerAuth('SIGNIN');
        return { ok: false, error: msg };
      }

      const created: ProductReview = {
        id: `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        productId: input.productId,
        customerId: storeRef.current.user.id,
        isAdminCurated: adminAuth.isAdmin,
        author: input.author,
        rating: input.rating,
        comment: input.comment,
        createdAt: new Date().toISOString(),
      };

      const res = await submitProductReview({
        id: created.id,
        productId: created.productId,
        author: created.author,
        rating: created.rating,
        comment: created.comment,
        isAdminCurated: adminAuth.isAdmin,
      });

      if (res.ok && res.review) {
        setStore((prev) => ({
          ...prev,
          reviews: [res.review!, ...prev.reviews.filter((r) => r.id !== res.review!.id)],
        }));
        setReviewsRefreshKey((k) => k + 1);
        showToast('Review published.');
        return { ok: true };
      }

      if (adminAuth.isAdmin && res.tableMissing) {
        const curr = storeRef.current;
        const cmsRes = await commitCmsState({
          ...curr,
          reviews: [created, ...curr.reviews.filter((r) => r.id !== created.id)],
        });
        if (cmsRes.ok) {
          showToast('Review published.');
          return { ok: true };
        }
        const cmsErr = cmsRes.error || 'Could not save review.';
        showToast(cmsErr, 'error');
        return { ok: false, error: cmsErr };
      }

      if (res.authRequired) {
        openCustomerAuth('SIGNIN');
      }
      const errMsg = res.error || 'Could not save review.';
      showToast(errMsg, 'error');
      return { ok: false, error: errMsg };
    },
    [adminAuth.isAdmin, commitCmsState, openCustomerAuth, showToast],
  );

  const handleSaveReview = useCallback(
    async (review: ProductReview): Promise<CmsWriteResult> => {
      const dbRes = await adminSaveProductReview({
        id: review.id,
        productId: review.productId,
        author: review.author,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
      });
      if (!dbRes.ok && !dbRes.tableMissing) {
        return { ok: false, error: dbRes.error || 'Failed to save review in Supabase.' };
      }
      const savedReview = dbRes.review || review;
      const curr = storeRef.current;
      const exists = curr.reviews.some((r) => r.id === savedReview.id);
      const nextReviews = exists
        ? curr.reviews.map((r) => (r.id === savedReview.id ? savedReview : r))
        : [savedReview, ...curr.reviews];
      return commitCmsState({ ...curr, reviews: nextReviews });
    },
    [commitCmsState],
  );

  const handleDeleteReview = useCallback(
    async (reviewId: string): Promise<CmsWriteResult> => {
      const dbRes = await adminDeleteProductReview(reviewId);
      if (!dbRes.ok && !dbRes.tableMissing) {
        return { ok: false, error: dbRes.error || 'Failed to delete review from Supabase.' };
      }
      const curr = storeRef.current;
      return commitCmsState({
        ...curr,
        reviews: curr.reviews.filter((r) => r.id !== reviewId),
      });
    },
    [commitCmsState],
  );

  const handleToggleTicketResolved = useCallback((ticketId: string) => {
    setStore((prev) => ({
      ...prev,
      supportTickets: prev.supportTickets.map((t) =>
        t.id === ticketId ? { ...t, resolved: !t.resolved } : t,
      ),
    }));
  }, []);

  const handleToggleEditMode = useCallback(
    (next?: boolean) => {
      if (!adminAuth.isAdmin) {
        setEditMode(false);
        return;
      }
      setEditMode((curr) => (typeof next === 'boolean' ? next : !curr));
    },
    [adminAuth.isAdmin],
  );

  const cursorSuspended = Boolean(inspectingId) || Boolean(editTarget) || Boolean(complianceDoc) || drawer !== 'NONE';
  const libraryLabel = `Library${store.library.length > 0 ? ` (${store.library.length})` : ''}`;
  const showConsultancySection =
    sectionVisibilityCfg.showConsultancy !== false && consultancyCfg.enabled !== false;
  const showAiWorkspaceSection =
    sectionVisibilityCfg.showAiWorkspace !== false &&
    aiModulesCfg.enabled !== false &&
    (aiModulesCfg.documentAnalyzerEnabled ||
      aiModulesCfg.audioTranscriptionEnabled ||
      aiModulesCfg.researchEnabled);
  const showOnlineVisitorsBanner =
    !notFoundPath &&
    sectionVisibilityCfg.showOnlineVisitorsBanner !== false &&
    onlineVisitorsCfg.enabled !== false &&
    !visitorsBannerDismissed;
  const visitorsMinCount = Math.max(1, onlineVisitorsCfg.minCount);
  const visitorsMaxCount = Math.max(visitorsMinCount, onlineVisitorsCfg.maxCount);
  const activeVisitorsDisplayCount =
    onlineVisitorsCfg.movementMode === 'static'
      ? Math.min(visitorsMaxCount, Math.max(visitorsMinCount, onlineVisitorsCfg.startCount))
      : Math.min(
          visitorsMaxCount,
          Math.max(visitorsMinCount, liveVisitorsCount ?? onlineVisitorsCfg.startCount ?? 24),
        );
  const visitorsAccentClass =
    onlineVisitorsCfg.accent === 'vermilion'
      ? 'is-vermilion'
      : onlineVisitorsCfg.accent === 'cobalt'
        ? 'is-cobalt'
        : 'is-gold';

  return (
    <AuraMotionProvider>
    <div
      className="min-h-screen bg-[var(--paper)] text-[var(--ink)]"
      style={{ '--visitors-offset': showOnlineVisitorsBanner ? '30px' : '0px' } as React.CSSProperties}
    >
      {/* Dismissible AuraX Storefront Top Banner */}
      {showOnlineVisitorsBanner && (
        <div
          className={`visitors-top-banner ${visitorsAccentClass}`}
          role="region"
          aria-label="AuraX Storefront Announcement"
        >
          <span className="visitors-energy-ribbon" aria-hidden="true" />
          <span className="visitors-aura-core" aria-hidden="true" />
          <span className="visitors-particles" aria-hidden="true">
            <span className="visitors-particle p1" />
            <span className="visitors-particle p2" />
            <span className="visitors-particle p3" />
            <span className="visitors-particle p4" />
            <span className="visitors-particle p5" />
            <span className="visitors-particle p6" />
          </span>
          <span className="visitors-banner-rule hidden sm:inline-block w-8 h-px shrink-0" aria-hidden="true" />
          <VisitorsBannerCopy
            config={onlineVisitorsCfg}
            count={activeVisitorsDisplayCount}
          />
          <span className="visitors-banner-rule hidden sm:inline-block w-8 h-px shrink-0" aria-hidden="true" />
          <span className="visitors-border-trace" aria-hidden="true" />
          <button
            type="button"
            aria-label="Dismiss announcement banner"
            onClick={() => setVisitorsBannerDismissed(true)}
            className="visitors-top-banner-dismiss"
          >
            <X className="w-3 h-3" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Sticky Top Header */}
      <header className="top">
        <div className="top-left">
          <button
            type="button"
            className="mobile-menu-btn"
            aria-label="Open navigation menu"
            aria-expanded={drawer === 'NAV'}
            onClick={() => setDrawer((curr) => (curr === 'NAV' ? 'NONE' : 'NAV'))}
          >
            <Menu className="w-4 h-4" />
          </button>

          <nav className="top-nav" aria-label="Main Navigation">
            <button
              type="button"
              onClick={() => scrollToSection('home')}
              className={`nav-link lbl ${activeSectionId === 'home' ? 'is-active' : ''}`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('catalog-grid')}
              className={`nav-link lbl ${activeSectionId === 'catalog-grid' ? 'is-active' : ''}`}
            >
              Products
            </button>
            {showConsultancySection && (
              <button
                type="button"
                onClick={() => scrollToSection('consultancy')}
                className={`nav-link lbl ${activeSectionId === 'consultancy' ? 'is-active' : ''}`}
              >
                1:1 Consultancy
              </button>
            )}
            {showAiWorkspaceSection && (
              <button
                type="button"
                onClick={() => scrollToSection('ai-workspace')}
                className={`nav-link lbl hidden xl:inline-block ${activeSectionId === 'ai-workspace' ? 'is-active' : ''}`}
              >
                AI Workspace
              </button>
            )}
            <button
              type="button"
              onClick={() => scrollToSection('about-us')}
              className={`nav-link lbl ${activeSectionId === 'about-us' ? 'is-active' : ''}`}
            >
              About Us
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('help-support')}
              className={`nav-link lbl ${activeSectionId === 'help-support' ? 'is-active' : ''}`}
            >
              Help
            </button>
          </nav>
        </div>

        <a
          href="#home"
          className="logo"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('home');
          }}
        >
          <span className="logo-brand">AuraX</span>
          <EditableWrapper
            active={editMode}
            label="Brand Tagline"
            badgePosition="inline"
            onEdit={() =>
              setEditTarget({
                kind: 'SITE_CONTENT',
                field: 'brandTagline',
                label: 'Brand Tagline',
                value: store.siteContent.brandTagline || 'BEYOND DIGITAL. BEYOND ORDINARY.',
              })
            }
          >
            <span className="logo-sub">
              {store.siteContent.brandTagline || 'BEYOND DIGITAL. BEYOND ORDINARY.'}
            </span>
          </EditableWrapper>
        </a>

        <div className="top-right">
          <button
            type="button"
            className={`nav-link lbl ${drawer === 'WISHLIST' ? 'is-active' : ''}`}
            onClick={() => setDrawer('WISHLIST')}
          >
            Wishlist{store.wishlist.length > 0 ? ` (${store.wishlist.length})` : ''}
          </button>

          <button
            type="button"
            aria-label="Open Library"
            className={`nav-link lbl inline-flex items-center gap-1.5 ${
              drawer === 'LIBRARY' ? 'is-active' : ''
            }`}
            onClick={() => {
              setLibraryInitialTab('LIBRARY');
              setDrawer('LIBRARY');
            }}
          >
            <BookOpen className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{libraryLabel}</span>
          </button>

          <button
            type="button"
            className={`nav-link lbl ${bagCount > 0 ? 'has-items' : ''} ${
              drawer === 'BAG' ? 'is-active' : ''
            }`}
            onClick={() => setDrawer('BAG')}
          >
            Cart ({bagCount})
          </button>

          <div className="auth-cta-group desktop-auth-btn">
            {store.user ? (
              <button
                type="button"
                className={`auth-btn-account ${drawer === 'LIBRARY' ? 'is-active' : ''}`}
                onClick={() => {
                  setLibraryInitialTab('LIBRARY');
                  setDrawer('LIBRARY');
                }}
                title={`${store.user.name} (${store.user.email})`}
              >
                <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="max-w-[92px] truncate">
                  {store.user.name.split(/\s+/)[0] || 'Account'}
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="auth-btn-secondary"
                  onClick={() => openCustomerAuth('SIGNIN')}
                >
                  Login
                </button>
                <button
                  type="button"
                  className="auth-btn-primary"
                  onClick={() => openCustomerAuth('SIGNUP')}
                >
                  Sign Up
                </button>
              </>
            )}
          </div>

          {!adminAuth.checking && adminAuth.isAdmin && (
            <button
              type="button"
              className="box lbl admin-btn"
              onClick={() => setDrawer('ADMIN')}
            >
              Admin
            </button>
          )}
        </div>
      </header>

      {/* Mobile & Tablet Horizontal Navigation (< 1024px) */}
      <nav className="mobile-subnav" aria-label="Mobile Navigation">
        <button
          type="button"
          onClick={() => scrollToSection('home')}
          className={`nav-link lbl ${activeSectionId === 'home' ? 'is-active' : ''}`}
        >
          Home
        </button>
        <button
          type="button"
          onClick={() => scrollToSection('catalog-grid')}
          className={`nav-link lbl ${activeSectionId === 'catalog-grid' ? 'is-active' : ''}`}
        >
          Products
        </button>
        {showConsultancySection && (
          <button
            type="button"
            onClick={() => scrollToSection('consultancy')}
            className={`nav-link lbl ${activeSectionId === 'consultancy' ? 'is-active' : ''}`}
          >
            1:1 Consultancy
          </button>
        )}
        {showAiWorkspaceSection && (
          <button
            type="button"
            onClick={() => scrollToSection('ai-workspace')}
            className={`nav-link lbl ${activeSectionId === 'ai-workspace' ? 'is-active' : ''}`}
          >
            AI Workspace
          </button>
        )}
        <button
          type="button"
          onClick={() => scrollToSection('about-us')}
          className={`nav-link lbl ${activeSectionId === 'about-us' ? 'is-active' : ''}`}
        >
          About Us
        </button>
        <button
          type="button"
          onClick={() => scrollToSection('help-support')}
          className={`nav-link lbl ${activeSectionId === 'help-support' ? 'is-active' : ''}`}
        >
          Help
        </button>
      </nav>

      {/* Main Content */}
      <main>
        {notFoundPath ? (
          <section
            aria-label="Page Not Found"
            className="min-h-[82vh] max-w-[760px] mx-auto px-5 sm:px-8 pt-36 pb-24 flex flex-col items-center justify-center text-center space-y-5"
          >
            <span className="lbl text-[var(--vermilion)]">404 · Page Not Found</span>
            <h1 className="font-serif-editorial text-4xl sm:text-6xl tracking-tight leading-none m-0">
              Edition or Route Not Found
            </h1>
            <p className="text-[14.5px] leading-relaxed text-[var(--muted)] max-w-md m-0">
              The path <code className="px-1.5 py-0.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[var(--ink)]">{notFoundPath}</code> does not match an active AuraX page. Return to the 3D bookshelf or browse all curated editions below.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => scrollToSection('home')}
                className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return Home</span>
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('catalog-grid')}
                className="h-10 px-5 bg-transparent text-[var(--ink)] lbl border border-[var(--rule)] hover:bg-[var(--ink)] hover:text-[var(--paper)] cursor-pointer transition-colors"
              >
                Browse All Editions
              </button>
            </div>
          </section>
        ) : (
          <>
            <ShelfHero
              products={visibleProducts}
              textures={textures}
              currency={store.currency}
              announcementBanner={store.siteContent.announcementBanner}
              heroTagline={store.siteContent.heroTagline}
              focusSignal={focusSignal}
              onActiveProductChange={setActiveProductId}
              onInspect={handleInspect}
              onExploreStore={handleExploreStore}
              cursorSuspended={cursorSuspended}
              editMode={editMode}
              onEditTarget={setEditTarget}
            />

            <StorefrontSections
              products={visibleProducts}
              textures={textures}
              currency={store.currency}
              bag={store.bag}
              wishlist={store.wishlist}
              library={store.library}
              orders={store.orders}
              isSignedIn={Boolean(store.user)}
              siteContent={store.siteContent}
              insights={store.insights}
              faqs={store.faqs}
              editMode={editMode && adminAuth.isAdmin}
              onEditTarget={setEditTarget}
              onInspect={handleInspect}
              onFocusOnShelf={handleFocusOnShelf}
              onAddToBag={handleAddToBag}
              onToggleWishlist={handleToggleWishlist}
              onDownloadOwned={handleDownloadOwned}
              onSubmitSupportTicket={handleSubmitSupportTicket}
              onNavigateSection={scrollToSection}
              livePurchasedTodayCount={livePurchasedTodayCount}
              onOpenComplianceDoc={setComplianceDoc}
              consultancyNode={
                showConsultancySection ? (
                  <ConsultancySection
                    config={consultancyCfg}
                    user={store.user}
                    onRequestLogin={() => openCustomerAuth('SIGNIN')}
                    onOpenLibraryConsultancy={() => {
                      setLibraryInitialTab('CONSULTANCY');
                      setDrawer('LIBRARY');
                    }}
                    onNotify={showToast}
                  />
                ) : null
              }
              aiWorkspaceNode={
                showAiWorkspaceSection ? (
                  <AiWorkspaceSection
                    config={aiModulesCfg}
                    user={store.user}
                    onRequestLogin={() => openCustomerAuth('SIGNIN')}
                    onNotify={showToast}
                  />
                ) : null
              }
            />
          </>
        )}
      </main>

      {/* Detail Ink-Blot Sheet */}
      <DetailSheet
        product={inspectingProduct}
        originRect={inspectOriginRect}
        textures={textures}
        currency={store.currency}
        bagCount={bagCount}
        productQtyInBag={inspectingProduct ? store.bag[inspectingProduct.id] || 0 : 0}
        isWishlisted={inspectingProduct ? store.wishlist.includes(inspectingProduct.id) : false}
        ownedEdition={inspectingOwned}
        reviews={store.reviews}
        reviewsRefreshKey={reviewsRefreshKey}
        defaultReviewerName={store.user?.name}
        currentUserId={store.user?.id}
        editMode={editMode && adminAuth.isAdmin}
        isAdmin={!adminAuth.checking && adminAuth.isAdmin}
        isSignedIn={Boolean(store.user)}
        chapterViewerOpen={chapterViewerOpen}
        onChapterViewerOpenChange={setChapterViewerOpen}
        onRequestLogin={() => {
          setInspectingId(null);
          setAdminPreviewProduct(null);
          returnToAdminAfterPreviewRef.current = false;
          openCustomerAuth('SIGNIN');
        }}
        onEditTarget={setEditTarget}
        onOpenFullProductEditor={(prod) => {
          setInspectingId(null);
          setAdminPreviewProduct(null);
          returnToAdminAfterPreviewRef.current = false;
          setInitialAdminEditProduct(prod);
          setDrawer('ADMIN');
        }}
        onClose={() => {
          setInspectingId(null);
          setAdminPreviewProduct(null);
          if (returnToAdminAfterPreviewRef.current) {
            returnToAdminAfterPreviewRef.current = false;
            setDrawer('ADMIN');
          }
        }}
        onAddToBag={handleAddToBag}
        onBuyNow={handleBuyNow}
        onToggleWishlist={handleToggleWishlist}
        onOpenBag={() => {
          setInspectingId(null);
          setAdminPreviewProduct(null);
          returnToAdminAfterPreviewRef.current = false;
          setDrawer('BAG');
        }}
        onDownloadOwned={handleDownloadOwned}
        onDownloadLicense={handleDownloadLicense}
        onAddReview={handleAddReview}
      />

      {/* Drawer Scrim & Slide-over Drawers */}
      <div
        className={`drawer-scrim ${drawer !== 'NONE' ? 'is-open' : ''}`}
        onClick={() => setDrawer('NONE')}
        aria-hidden="true"
      />

      {/* Mobile Account & Vault Drawer (< 768px only) */}
      <aside
        className={`drawer drawer-left ${drawer === 'NAV' ? 'is-open' : ''}`}
        aria-label="Mobile Account Menu"
        aria-hidden={drawer !== 'NAV'}
      >
        <div className="px-5 py-4 border-b border-[var(--rule)] flex items-center justify-between gap-3">
          <div>
            <div className="logo-brand text-[var(--cobalt)] !text-[22px]">AuraX</div>
            <div className="lbl text-[8.5px] text-[var(--muted)] mt-1">
              Customer Account &amp; Vault
            </div>
          </div>
          <button
            type="button"
            className="box lbl"
            onClick={() => setDrawer('NONE')}
          >
            <X className="w-3 h-3 mr-1" />
            Close
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-5 py-6 space-y-3" aria-label="Mobile Account Navigation">
          <div className="mobile-only-auth-drawer">
            {store.user ? (
              <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3">
                <div className="flex items-center gap-2 min-w-0">
                  <User className="w-4 h-4 text-[var(--cobalt)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium truncate">{store.user.name}</div>
                    <div className="text-[11.5px] text-[var(--muted)] truncate">{store.user.email}</div>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryInitialTab('LIBRARY');
                      setDrawer('LIBRARY');
                    }}
                    className="h-9 px-3 border border-[var(--rule-soft)] bg-[var(--sheet)] text-[var(--ink)] lbl text-[10px] text-left cursor-pointer hover:border-[var(--ink)]"
                  >
                    My Digital Library ({store.library.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryInitialTab('ORDERS');
                      setDrawer('LIBRARY');
                    }}
                    className="h-9 px-3 border border-[var(--rule-soft)] bg-[var(--sheet)] text-[var(--ink)] lbl text-[10px] text-left cursor-pointer hover:border-[var(--ink)]"
                  >
                    My Orders ({store.orders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryInitialTab('INBOX');
                      setDrawer('LIBRARY');
                    }}
                    className="h-9 px-3 border border-[var(--rule-soft)] bg-[var(--sheet)] text-[var(--ink)] lbl text-[10px] text-left cursor-pointer hover:border-[var(--ink)]"
                  >
                    Inbox (
                    {customerMessages.filter((m) => !m.isRead && !m.readAt).length +
                      customerSupportRequests.filter(
                        (sr) => Boolean(sr.adminReply && !sr.customerReadAt),
                      ).length}{' '}
                    unread)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryInitialTab('CONSULTANCY');
                      setDrawer('LIBRARY');
                    }}
                    className="h-9 px-3 border border-[var(--rule-soft)] bg-[var(--sheet)] text-[var(--ink)] lbl text-[10px] text-left cursor-pointer hover:border-[var(--ink)]"
                  >
                    1:1 Consultancy &amp; Ebooks
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawer('NONE');
                      void handleSignOut();
                    }}
                    className="h-9 px-3 border border-[var(--rule-soft)] bg-transparent text-[var(--ink)] lbl text-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-[var(--vermilion)] hover:text-[var(--vermilion)] mt-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3">
                <p className="text-[13px] text-[var(--muted)] m-0 leading-relaxed">
                  Sign in to access your purchased digital library, order receipts, and direct AuraX messages.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => openCustomerAuth('SIGNIN')}
                    className="auth-btn-secondary auth-btn-drawer"
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => openCustomerAuth('SIGNUP')}
                    className="auth-btn-primary auth-btn-drawer"
                  >
                    Sign Up
                  </button>
                </div>
              </div>
            )}
          </div>
        </nav>
      </aside>

      <WishlistDrawer
        open={drawer === 'WISHLIST'}
        products={visibleProducts}
        textures={textures}
        currency={store.currency}
        wishlist={store.wishlist}
        onClose={() => setDrawer('NONE')}
        onRemoveFromWishlist={handleToggleWishlist}
        onMoveToCart={handleMoveWishlistToCart}
        onInspectProduct={(id) => handleInspect(id, null)}
      />

      <BagDrawer
        open={drawer === 'BAG'}
        products={store.products}
        textures={textures}
        currency={store.currency}
        bag={store.bag}
        user={store.user}
        orders={store.orders}
        supportEmail={store.siteContent.supportEmail}
        consentVersion={complianceCfg.consentVersion}
        currentAnalyticsConsent={Boolean(privacyConsent?.analytics)}
        onClose={() => setDrawer('NONE')}
        onSetQty={handleSetQty}
        onCreateOrder={handleCreateOrder}
        onRefreshOrders={syncCustomerSessionAndOrders}
        onCustomerAuthSuccess={handleCustomerAuthSuccess}
        onDownloadOrder={handleDownloadOrder}
        onOpenLibrary={(initialTab = 'LIBRARY') => {
          setLibraryInitialTab(initialTab);
          setDrawer('LIBRARY');
        }}
        onOpenGiftReveal={handleOpenGiftRevealForOrder}
        onOpenComplianceDoc={setComplianceDoc}
      />

      <LibraryDrawer
        open={drawer === 'LIBRARY'}
        initialTab={libraryInitialTab}
        initialAuthMode={libraryAuthMode}
        authModeNonce={libraryAuthNonce}
        passwordRecoveryActive={passwordRecoveryActive}
        user={store.user}
        library={store.library}
        orders={store.orders}
        messages={customerMessages}
        supportRequests={customerSupportRequests}
        ordersLoading={ordersLoading}
        ordersError={ordersError}
        products={store.products}
        supportEmail={store.siteContent.supportEmail}
        consentVersion={complianceCfg.consentVersion}
        currentAnalyticsConsent={Boolean(privacyConsent?.analytics)}
        onClose={() => setDrawer('NONE')}
        onCustomerAuthSuccess={handleCustomerAuthSuccess}
        onPasswordRecoveryComplete={() => {
          setPasswordRecoveryActive(false);
          setLibraryAuthMode('SIGNIN');
          void syncCustomerSessionAndOrders();
          showToast('Password updated successfully.');
        }}
        onCancelPasswordRecovery={() => {
          setPasswordRecoveryActive(false);
          setLibraryAuthMode('SIGNIN');
        }}
        onSignOut={handleSignOut}
        onRefreshOrders={syncCustomerSessionAndOrders}
        onDownloadOwned={handleDownloadOwned}
        onDownloadLicense={handleDownloadLicense}
        onMarkMessageRead={handleMarkMessageRead}
        onMarkSupportReplyRead={handleMarkSupportReplyRead}
        onRevealGift={handleOpenGiftRevealForEdition}
        onOpenComplianceDoc={setComplianceDoc}
      />

      <AdminDrawer
        open={drawer === 'ADMIN'}
        currency={store.currency}
        products={store.products}
        orders={store.orders}
        registeredUsers={store.registeredUsers}
        wishlist={store.wishlist}
        siteContent={store.siteContent}
        insights={store.insights}
        faqs={store.faqs}
        reviews={store.reviews}
        supportTickets={store.supportTickets}
        editMode={editMode && adminAuth.isAdmin}
        adminAuth={adminAuth}
        cmsStatus={cmsStatus}
        initialEditProduct={initialAdminEditProduct}
        onClearInitialEditProduct={() => setInitialAdminEditProduct(null)}
        onRefreshAdminAuth={refreshAdminAuth}
        onReloadCms={loadRemoteCms}
        onPublishCmsSnapshot={handlePublishCurrentCmsSnapshot}
        onDismissCmsError={() => setCmsStatus((prev) => ({ ...prev, error: null }))}
        onToggleEditMode={handleToggleEditMode}
        onClose={() => setDrawer('NONE')}
        onSaveProduct={handleSaveProduct}
        onPreviewProduct={handlePreviewProductFromAdmin}
        onDeleteProduct={handleDeleteProduct}
        onAdminOrdersUpdated={syncCustomerSessionAndOrders}
        onReviewsChanged={() => setReviewsRefreshKey((k) => k + 1)}
        onUpdateSiteContent={handleUpdateSiteContent}
        onUpdateInsights={handleUpdateInsights}
        onSaveFaq={handleSaveFaq}
        onDeleteFaq={handleDeleteFaq}
        onSaveReview={handleSaveReview}
        onDeleteReview={handleDeleteReview}
        onToggleTicketResolved={handleToggleTicketResolved}
        onRemoveFromWishlist={handleToggleWishlist}
      />

      {/* Contextual Live Editor Modal (only when verified admin) */}
      <ContextualEditModal
        target={adminAuth.isAdmin ? editTarget : null}
        products={store.products}
        siteContent={store.siteContent}
        insights={store.insights}
        faqs={store.faqs}
        onClose={() => setEditTarget(null)}
        onApplySiteContent={handleApplySiteContentPatch}
        onApplyProduct={handleApplyProductPatch}
        onApplyInsights={handleUpdateInsights}
        onApplyFaq={handleSaveFaq}
      />

      {/* Verified-Paid 3D Mystery Gift Delivery Modal */}
      <GiftDeliveryModal
        open={Boolean(giftRevealTarget)}
        edition={giftRevealTarget?.edition || null}
        product={
          giftRevealTarget?.edition
            ? store.products.find((p) => p.id === giftRevealTarget.edition.productId) || null
            : null
        }
        textures={textures}
        cashback={giftRevealTarget?.cashback}
        onClose={() => setGiftRevealTarget(null)}
        onOpenProduct={handleDownloadOwned}
        onDownloadLicense={handleDownloadLicense}
        onOpenLibrary={() => {
          setLibraryInitialTab('LIBRARY');
          setDrawer('LIBRARY');
        }}
      />

      {/* Floating Edit Mode Bar when enabled by verified admin */}
      {editMode && adminAuth.isAdmin && drawer === 'NONE' && (
        <div
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-24px)] sm:w-auto max-w-[calc(100vw-24px)] bg-[#171614] text-[#F4EFE4] border border-[#D8B66B]/60 px-4 py-2 shadow-xl flex flex-wrap items-center justify-center gap-3"
          role="region"
          aria-label="Edit Mode Controls"
        >
          <span className="lbl text-[9.5px] text-[#E7C983] inline-flex items-center gap-1.5">
            <Pencil className="w-3 h-3" />
            <span>Edit Mode Active · Click any pencil to update</span>
          </span>
          <button
            type="button"
            onClick={() => setDrawer('ADMIN')}
            className="h-6 px-2.5 bg-transparent border border-[#D8B66B]/50 text-[#F4EFE4] lbl text-[9px] cursor-pointer hover:bg-[#D8B66B] hover:text-[#151412]"
          >
            Admin Console
          </button>
          <button
            type="button"
            onClick={() => setEditMode(false)}
            className="h-6 px-2.5 bg-[#D8B66B] border border-[#D8B66B] text-[#151412] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer hover:bg-white"
          >
            <X className="w-3 h-3" />
            <span>Exit Edit Mode</span>
          </button>
        </div>
      )}

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 left-4 z-[95] max-w-sm px-4 py-2.5 shadow-lg border flex items-center gap-2.5 text-[12.5px] ${
            toast.tone === 'error'
              ? 'bg-[var(--sheet)] text-[var(--vermilion)] border-[var(--vermilion)]'
              : 'bg-[#171614] text-[#F4EFE4] border-[#D8B66B]/60'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#E7C983] shrink-0" />
          )}
          <span className="flex-1 min-w-0">{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="bg-transparent border-0 p-0.5 text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Surface CMS or Download verification errors visibly */}
      {(cmsStatus.error && drawer !== 'ADMIN') || downloadError ? (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[95] max-w-md bg-[var(--sheet)] text-[var(--ink)] border border-[var(--vermilion)] shadow-lg px-4 py-3 flex items-start gap-2.5 text-[12.5px]"
        >
          <AlertCircle className="w-4 h-4 text-[var(--vermilion)] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="lbl text-[9.5px] text-[var(--vermilion)]">
              {downloadError ? 'Download Verification' : 'Supabase CMS Error'}
            </div>
            <p className="m-0 mt-0.5 text-[var(--ink)] break-words">
              {downloadError || cmsStatus.error}
            </p>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => {
              if (downloadError) setDownloadError(null);
              else setCmsStatus((prev) => ({ ...prev, error: null }));
            }}
            className="bg-transparent border-0 p-0.5 text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      <AiSupportChatbotDock
        config={aiModulesCfg}
        supportEmail={store.siteContent.supportEmail}
        onNavigateSupport={() => scrollToSection('help-support')}
        hiddenWhenOverlayOpen={
          Boolean(inspectingId) ||
          drawer !== 'NONE' ||
          Boolean(giftRevealTarget) ||
          Boolean(complianceDoc) ||
          (privacyConsent === null && !cookieBannerDismissed)
        }
      />

      <CookieConsentBanner
        visible={!notFoundPath && privacyConsent === null && !cookieBannerDismissed}
        config={complianceCfg}
        consent={privacyConsent}
        onConsentSaved={(prefs) => {
          setPrivacyConsent(prefs);
          setCookieBannerDismissed(true);
          showToast('Privacy preferences saved.');
        }}
        onOpenPolicy={(doc) => setComplianceDoc(doc)}
        onDismiss={() => setCookieBannerDismissed(true)}
      />

      <ComplianceCenterModal
        activeDoc={complianceDoc}
        config={complianceCfg}
        consent={privacyConsent}
        user={store.user}
        onClose={() => setComplianceDoc(null)}
        onSelectDoc={setComplianceDoc}
        onConsentSaved={(prefs) => setPrivacyConsent(prefs)}
        onNotify={showToast}
      />

      {/* Paper Grain Overlay */}
      <div className="grain" aria-hidden="true" />
    </div>
    </AuraMotionProvider>
  );
}
