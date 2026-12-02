import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookOpen, Pencil, X } from 'lucide-react';
import { ShelfHero } from './components/ShelfHero';
import { DetailSheet } from './components/DetailSheet';
import { StorefrontSections } from './components/StorefrontSections';
import {
  BagDrawer,
  LibraryDrawer,
  WishlistDrawer,
} from './components/Drawers';
import { AdminDrawer } from './components/AdminDrawer';
import { EditTarget, EditableWrapper } from './components/EditableOverlay';
import { ContextualEditModal } from './components/ContextualEditModal';
import {
  FaqItem,
  Product,
  ProductReview,
  SiteContent,
  formatPrice,
  getEffectivePriceUsd,
  sortProductsByCategorySequence,
} from './data/products';
import type { HomepageInsightsConfig } from './data/insights';
import {
  CustomerUser,
  OrderRecord,
  OrderStatus,
  OwnedEdition,
  StoreState,
  downloadEditionBundle,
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
  fetchRemoteCmsPayload,
  onSupabaseAuthStateChange,
  publishRemoteCmsPayload,
  verifySupabaseAdminAccess,
} from './utils/supabaseCms';

type ActiveDrawer = 'NONE' | 'WISHLIST' | 'BAG' | 'LIBRARY' | 'ADMIN';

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
  const [drawer, setDrawer] = useState<ActiveDrawer>('NONE');
  const [editMode, setEditMode] = useState(false);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);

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

  // Verify Supabase session + DB is_admin() on mount and on auth state transitions
  useEffect(() => {
    void refreshAdminAuth();
    const unsubscribe = onSupabaseAuthStateChange(() => {
      void refreshAdminAuth();
    });
    return unsubscribe;
  }, [refreshAdminAuth]);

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
        reviews: payload.reviews ?? prev.reviews,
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

  // Persist store changes to localStorage
  useEffect(() => {
    saveStoreState(store);
  }, [store]);

  // Regenerate canvas textures whenever products or currency change
  useEffect(() => {
    setTextures(generateAllTextures(store.products, store.currency));
  }, [store.products, store.currency]);

  useEffect(() => {
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        clearTextureCache();
        setTextures(generateAllTextures(store.products, store.currency, true));
      });
    }
  }, [store.products, store.currency]);

  // Global Escape key handler for modals, sheets, and drawers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editTarget) {
        setEditTarget(null);
      } else if (drawer !== 'NONE') {
        setDrawer('NONE');
      } else if (inspectingId) {
        setInspectingId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, inspectingId, editTarget]);

  const bagCount = useMemo(
    () => Object.values(store.bag).reduce((sum, n) => sum + n, 0),
    [store.bag],
  );

  const inspectingProduct = useMemo(
    () => store.products.find((p) => p.id === inspectingId) || null,
    [store.products, inspectingId],
  );

  const inspectingOwned = useMemo(
    () =>
      inspectingProduct
        ? store.library.find((item) => item.productId === inspectingProduct.id)
        : undefined,
    [inspectingProduct, store.library],
  );

  const scrollToSection = useCallback((sectionId: string) => {
    setDrawer('NONE');
    setInspectingId(null);
    if (sectionId === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleInspect = useCallback((productId: string, rect: DOMRect | null) => {
    setActiveProductId(productId);
    setFocusSignal((prev) => ({ productId, nonce: (prev?.nonce || 0) + 1 }));
    setInspectOriginRect(rect);
    setInspectingId(productId);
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

  const handleAddToBag = useCallback((productId: string) => {
    setStore((prev) => {
      const target = prev.products.find((p) => p.id === productId);
      if (target && target.available === false) return prev;
      return {
        ...prev,
        bag: {
          ...prev.bag,
          [productId]: (prev.bag[productId] || 0) + 1,
        },
      };
    });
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

  const handleToggleWishlist = useCallback((productId: string) => {
    setStore((prev) => {
      const exists = prev.wishlist.includes(productId);
      const nextWishlist = exists
        ? prev.wishlist.filter((id) => id !== productId)
        : [productId, ...prev.wishlist];
      return { ...prev, wishlist: nextWishlist };
    });
  }, []);

  const handleMoveWishlistToCart = useCallback((productId: string) => {
    setStore((prev) => {
      const target = prev.products.find((p) => p.id === productId);
      if (target && target.available === false) return prev;
      return {
        ...prev,
        wishlist: prev.wishlist.filter((id) => id !== productId),
        bag: {
          ...prev.bag,
          [productId]: (prev.bag[productId] || 0) + 1,
        },
      };
    });
    setDrawer('BAG');
  }, []);

  const handleCompleteCheckout = useCallback(
    (name: string, email: string): OrderRecord | null => {
      const entries = store.products
        .filter((p) => (store.bag[p.id] || 0) > 0 && p.available !== false)
        .map((p) => ({
          product: p,
          qty: store.bag[p.id],
          unitUsd: getEffectivePriceUsd(p),
        }));
      if (entries.length === 0) return null;

      const orderId = `ORD-${Math.floor(10000 + Math.random() * 90000)}`;
      const nowIso = new Date().toISOString();
      const totalUsd = entries.reduce((sum, e) => sum + e.unitUsd * e.qty, 0);

      // Do not mark orders as Paid or unlock paid deliverables without server-side payment gateway verification
      const newOrder: OrderRecord = {
        id: orderId,
        createdAt: nowIso,
        customerName: name,
        customerEmail: email,
        currency: store.currency,
        totalFormatted: formatPrice(totalUsd, store.currency),
        status: 'Pending',
        items: entries.map((e) => ({
          productId: e.product.id,
          title: e.product.title,
          quantity: e.qty,
          unitPriceUsd: e.unitUsd,
        })),
      };

      setStore((prev) => {
        const existingUserIdx = prev.registeredUsers.findIndex(
          (u) => u.email.toLowerCase() === email.toLowerCase(),
        );
        const nextUsers = [...prev.registeredUsers];
        if (existingUserIdx >= 0) {
          nextUsers[existingUserIdx] = {
            ...nextUsers[existingUserIdx],
            name,
            ordersCount: nextUsers[existingUserIdx].ordersCount + 1,
            wishlistCount: prev.wishlist.length,
          };
        } else {
          nextUsers.unshift({
            name,
            email,
            joinedAt: nowIso,
            ordersCount: 1,
            wishlistCount: prev.wishlist.length,
          });
        }

        return {
          ...prev,
          user: { name, email },
          bag: {},
          orders: [newOrder, ...prev.orders],
          registeredUsers: nextUsers,
        };
      });

      return newOrder;
    },
    [store.bag, store.currency, store.products],
  );

  const handleDownloadOwned = useCallback(
    (edition: OwnedEdition) => {
      const product = store.products.find((p) => p.id === edition.productId);
      downloadEditionBundle(edition, product, store.user?.name);
    },
    [store.products, store.user],
  );

  const handleDownloadOrder = useCallback(
    (order: OrderRecord) => {
      order.items.forEach((it) => {
        const owned = store.library.find((l) => l.productId === it.productId);
        const product = store.products.find((p) => p.id === it.productId);
        if (owned) {
          downloadEditionBundle(owned, product, order.customerName);
        }
      });
    },
    [store.library, store.products],
  );

  const handleSignIn = useCallback((user: CustomerUser) => {
    setStore((prev) => {
      const exists = prev.registeredUsers.some(
        (u) => u.email.toLowerCase() === user.email.toLowerCase(),
      );
      const nextUsers = exists
        ? prev.registeredUsers
        : [
            {
              name: user.name,
              email: user.email,
              joinedAt: new Date().toISOString(),
              ordersCount: 0,
              wishlistCount: prev.wishlist.length,
            },
            ...prev.registeredUsers,
          ];
      return { ...prev, user, registeredUsers: nextUsers };
    });
  }, []);

  const handleSignOut = useCallback(() => {
    setStore((prev) => ({ ...prev, user: null }));
  }, []);

  const handleSubmitSupportTicket = useCallback(
    (ticket: { name: string; email: string; topic: string; message: string }) => {
      setStore((prev) => ({
        ...prev,
        supportTickets: [
          {
            id: `TKT-${Math.floor(1000 + Math.random() * 9000)}`,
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
    },
    [],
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
    async (product: Product): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      const idx = curr.products.findIndex((p) => p.id === product.id);
      const nextProducts = sortProductsByCategorySequence(
        idx >= 0
          ? curr.products.map((p) => (p.id === product.id ? product : p))
          : [product, ...curr.products],
      );
      return commitCmsState({ ...curr, products: nextProducts });
    },
    [commitCmsState],
  );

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

  const handleUpdateOrderStatus = useCallback((orderId: string, status: OrderStatus) => {
    // Prevent marking orders as Paid or Fulfilled locally without verified payment gateway confirmation
    if (status === 'Paid' || status === 'Fulfilled') return;
    setStore((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status } : o)),
    }));
  }, []);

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
    (input: { productId: string; author: string; rating: number; comment: string }) => {
      const created: ProductReview = {
        id: `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        productId: input.productId,
        author: input.author,
        rating: input.rating,
        comment: input.comment,
        createdAt: new Date().toISOString(),
      };
      if (adminAuth.isAdmin) {
        const curr = storeRef.current;
        void commitCmsState({ ...curr, reviews: [created, ...curr.reviews] });
      } else {
        // Non-admin visitors cannot write to admin-only aurax_cms_state; store locally until Phase 3 reviews table
        setStore((prev) => ({ ...prev, reviews: [created, ...prev.reviews] }));
      }
    },
    [adminAuth.isAdmin, commitCmsState],
  );

  const handleSaveReview = useCallback(
    async (review: ProductReview): Promise<CmsWriteResult> => {
      const curr = storeRef.current;
      const exists = curr.reviews.some((r) => r.id === review.id);
      const nextReviews = exists
        ? curr.reviews.map((r) => (r.id === review.id ? review : r))
        : [review, ...curr.reviews];
      return commitCmsState({ ...curr, reviews: nextReviews });
    },
    [commitCmsState],
  );

  const handleDeleteReview = useCallback(
    async (reviewId: string): Promise<CmsWriteResult> => {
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

  const cursorSuspended = Boolean(inspectingId) || Boolean(editTarget) || drawer !== 'NONE';
  const libraryLabel = `Library${store.library.length > 0 ? ` (${store.library.length})` : ''}`;

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      {/* Sticky Top Header */}
      <header className="top">
        <div className="top-left">
          <nav className="top-nav" aria-label="Main Navigation">
            <button
              type="button"
              onClick={() => scrollToSection('home')}
              className="nav-link lbl"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('catalog-grid')}
              className="nav-link lbl"
            >
              Products
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('about-us')}
              className="nav-link lbl"
            >
              About Us
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('help-support')}
              className="nav-link lbl"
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
            onClick={() => setDrawer('LIBRARY')}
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

          <button
            type="button"
            className="box lbl admin-btn"
            onClick={() => setDrawer('ADMIN')}
          >
            Admin
          </button>
        </div>

        <nav className="mobile-subnav" aria-label="Mobile Navigation">
          <button
            type="button"
            onClick={() => scrollToSection('home')}
            className="nav-link lbl"
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('catalog-grid')}
            className="nav-link lbl"
          >
            Products
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('about-us')}
            className="nav-link lbl"
          >
            About Us
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('help-support')}
            className="nav-link lbl"
          >
            Help
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main>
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
          siteContent={store.siteContent}
          insights={store.insights}
          faqs={store.faqs}
          editMode={editMode}
          onEditTarget={setEditTarget}
          onInspect={handleInspect}
          onFocusOnShelf={handleFocusOnShelf}
          onAddToBag={handleAddToBag}
          onToggleWishlist={handleToggleWishlist}
          onDownloadOwned={handleDownloadOwned}
          onSubmitSupportTicket={handleSubmitSupportTicket}
          onOpenWishlist={() => setDrawer('WISHLIST')}
          onOpenLibrary={() => setDrawer('LIBRARY')}
          onOpenBag={() => setDrawer('BAG')}
          onOpenAdmin={() => setDrawer('ADMIN')}
        />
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
        defaultReviewerName={store.user?.name}
        onClose={() => setInspectingId(null)}
        onAddToBag={handleAddToBag}
        onToggleWishlist={handleToggleWishlist}
        onOpenBag={() => {
          setInspectingId(null);
          setDrawer('BAG');
        }}
        onDownloadOwned={handleDownloadOwned}
        onAddReview={handleAddReview}
      />

      {/* Drawer Scrim & Slide-over Drawers */}
      <div
        className={`drawer-scrim ${drawer !== 'NONE' ? 'is-open' : ''}`}
        onClick={() => setDrawer('NONE')}
        aria-hidden="true"
      />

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
        onClose={() => setDrawer('NONE')}
        onSetQty={handleSetQty}
        onCompleteCheckout={handleCompleteCheckout}
        onDownloadOrder={handleDownloadOrder}
        onOpenLibrary={() => setDrawer('LIBRARY')}
      />

      <LibraryDrawer
        open={drawer === 'LIBRARY'}
        user={store.user}
        library={store.library}
        orders={store.orders}
        products={store.products}
        onClose={() => setDrawer('NONE')}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onDownloadOwned={handleDownloadOwned}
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
        onRefreshAdminAuth={refreshAdminAuth}
        onReloadCms={loadRemoteCms}
        onPublishCmsSnapshot={handlePublishCurrentCmsSnapshot}
        onDismissCmsError={() => setCmsStatus((prev) => ({ ...prev, error: null }))}
        onToggleEditMode={handleToggleEditMode}
        onClose={() => setDrawer('NONE')}
        onSaveProduct={handleSaveProduct}
        onDeleteProduct={handleDeleteProduct}
        onUpdateOrderStatus={handleUpdateOrderStatus}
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

      {/* Surface CMS read/write errors visibly rather than silently swallowing */}
      {cmsStatus.error && drawer !== 'ADMIN' && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 max-w-md bg-[var(--sheet)] text-[var(--ink)] border border-[var(--vermilion)] shadow-lg px-4 py-3 flex items-start gap-2.5 text-[12.5px]"
        >
          <AlertCircle className="w-4 h-4 text-[var(--vermilion)] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="lbl text-[9.5px] text-[var(--vermilion)]">Supabase CMS Error</div>
            <p className="m-0 mt-0.5 text-[var(--ink)] break-words">{cmsStatus.error}</p>
          </div>
          <button
            type="button"
            aria-label="Dismiss CMS error"
            onClick={() => setCmsStatus((prev) => ({ ...prev, error: null }))}
            className="bg-transparent border-0 p-0.5 text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Paper Grain Overlay */}
      <div className="grain" aria-hidden="true" />
    </div>
  );
}
