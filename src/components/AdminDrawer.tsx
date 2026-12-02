import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Cloud,
  Crown,
  Eye,
  EyeOff,
  FileUp,
  HelpCircle,
  Lock,
  LogOut,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  CATEGORY_DEFINITIONS,
  Currency,
  FaqItem,
  Product,
  ProductCategory,
  ProductReview,
  SiteContent,
  formatPrice,
  getCategoryLabel,
  getEffectivePriceUsd,
} from '../data/products';
import type { HomepageInsightsConfig } from '../data/insights';
import {
  OrderRecord,
  OrderStatus,
  RegisteredUser,
  SupportTicket,
} from '../utils/storage';
import {
  type AdminAuthResult,
  type CmsWriteResult,
  getSupabaseConfigError,
  isSupabaseConfigured,
  signInSupabaseGoogle,
  signOutSupabase,
} from '../utils/supabaseCms';

interface AdminDrawerProps {
  open: boolean;
  currency: Currency;
  products: Product[];
  orders: OrderRecord[];
  registeredUsers: RegisteredUser[];
  wishlist: string[];
  siteContent: SiteContent;
  insights: HomepageInsightsConfig;
  faqs: FaqItem[];
  reviews: ProductReview[];
  supportTickets: SupportTicket[];
  editMode: boolean;
  adminAuth: {
    checking: boolean;
    isAdmin: boolean;
    email: string | null;
    error: string | null;
  };
  cmsStatus: {
    loading: boolean;
    syncing: boolean;
    error: string | null;
    lastSyncedAt: string | null;
    remoteRowEmpty: boolean;
  };
  onRefreshAdminAuth: () => Promise<AdminAuthResult>;
  onReloadCms: () => Promise<void>;
  onPublishCmsSnapshot: () => Promise<CmsWriteResult>;
  onDismissCmsError: () => void;
  onToggleEditMode: (next?: boolean) => void;
  onClose: () => void;
  onSaveProduct: (product: Product) => Promise<CmsWriteResult>;
  onDeleteProduct: (productId: string) => Promise<CmsWriteResult>;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
  onUpdateSiteContent: (content: SiteContent) => Promise<CmsWriteResult>;
  onUpdateInsights: (insights: HomepageInsightsConfig) => Promise<CmsWriteResult>;
  onSaveFaq: (faq: FaqItem) => Promise<CmsWriteResult>;
  onDeleteFaq: (faqId: string) => Promise<CmsWriteResult>;
  onSaveReview: (review: ProductReview) => Promise<CmsWriteResult>;
  onDeleteReview: (reviewId: string) => Promise<CmsWriteResult>;
  onToggleTicketResolved: (ticketId: string) => void;
  onRemoveFromWishlist: (productId: string) => void;
}

type AdminTab =
  | 'ANALYTICS'
  | 'PRODUCTS'
  | 'INSIGHTS'
  | 'REVIEWS'
  | 'ORDERS'
  | 'USERS'
  | 'CONTENT'
  | 'SUPPORT';

function createBlankProduct(): Product {
  return {
    id: `ed-${Date.now().toString(36)}`,
    title: '',
    editionLine: 'Edition · Digital Release',
    category: 'EBOOKS',
    categoryLabel: 'Ebook',
    shortFormat: 'PDF + EPUB',
    priceUsd: 29,
    discountPercent: 0,
    version: 'v1.0',
    fileSize: '24 MB',
    pagesOrSpecs: 'Digital Bundle',
    synopsis: '',
    includes: 'DRM-free download archive & commercial license key',
    highlights: [
      'Instant browser download & perpetual updates',
      'Clean archival formatting for desktop and tablet',
    ],
    accent: 'cobalt',
    featured: false,
    trending: false,
    isNew: true,
    recommended: false,
    visible: true,
    available: true,
  };
}

export const AdminDrawer: React.FC<AdminDrawerProps> = ({
  open,
  currency,
  products,
  orders,
  registeredUsers,
  wishlist,
  siteContent,
  insights,
  faqs,
  reviews,
  supportTickets,
  editMode,
  adminAuth,
  cmsStatus,
  onRefreshAdminAuth,
  onReloadCms,
  onPublishCmsSnapshot,
  onDismissCmsError,
  onToggleEditMode,
  onClose,
  onSaveProduct,
  onDeleteProduct,
  onUpdateOrderStatus,
  onUpdateSiteContent,
  onUpdateInsights,
  onSaveFaq,
  onDeleteFaq,
  onSaveReview,
  onDeleteReview,
  onToggleTicketResolved,
  onRemoveFromWishlist,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('ANALYTICS');

  const supabaseReady = isSupabaseConfigured();
  const configError = getSupabaseConfigError();
  const unlocked = adminAuth.isAdmin;

  const [authBusy, setAuthBusy] = useState(false);
  const [supaError, setSupaError] = useState('');
  const [actionError, setActionError] = useState('');
  const [cmsSaving, setCmsSaving] = useState(false);

  // Refresh admin verification whenever the drawer opens
  useEffect(() => {
    if (open && supabaseReady) {
      void onRefreshAdminAuth();
    }
  }, [open, supabaseReady, onRefreshAdminAuth]);

  // Product Editor state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [highlightsText, setHighlightsText] = useState('');
  const [productSavedNotice, setProductSavedNotice] = useState('');

  // Site Content local state
  const [contentDraft, setContentDraft] = useState<SiteContent>(siteContent);
  const [contentSaved, setContentSaved] = useState(false);

  // Insights draft state
  const [insightsDraft, setInsightsDraft] = useState<HomepageInsightsConfig>(insights);
  const [insightsSaved, setInsightsSaved] = useState(false);

  useEffect(() => {
    setContentDraft(siteContent);
  }, [siteContent]);

  useEffect(() => {
    setInsightsDraft(insights);
  }, [insights]);

  // FAQ draft state
  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');
  const [editingFaqId, setEditingFaqId] = useState<string | null>(null);

  // Review editor state
  const [reviewFilterProd, setReviewFilterProd] = useState<string>('ALL');
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [revProdId, setRevProdId] = useState<string>(() => products[0]?.id || '');
  const [revAuthor, setRevAuthor] = useState<string>('');
  const [revRating, setRevRating] = useState<number>(5);
  const [revComment, setRevComment] = useState<string>('');
  const [revCreatedAt, setRevCreatedAt] = useState<string>('');
  const [revSavedNotice, setRevSavedNotice] = useState<string>('');

  // Analytics calculations (only verified Paid / Fulfilled orders count toward revenue)
  const stats = useMemo(() => {
    let revenueUsd = 0;
    let unitsSold = 0;
    const categoryRev: Record<string, number> = {};

    for (const order of orders) {
      if (order.status !== 'Paid' && order.status !== 'Fulfilled') continue;
      for (const item of order.items) {
        const lineUsd = item.unitPriceUsd * item.quantity;
        revenueUsd += lineUsd;
        unitsSold += item.quantity;
        const prod = products.find((p) => p.id === item.productId);
        const cat = prod?.category || 'OTHER';
        categoryRev[cat] = (categoryRev[cat] || 0) + lineUsd;
      }
    }

    const openTickets = supportTickets.filter((t) => !t.resolved).length;
    const visibleCount = products.filter((p) => p.visible !== false).length;

    return {
      revenueUsd,
      unitsSold,
      paidOrders: orders.filter((o) => o.status === 'Paid' || o.status === 'Fulfilled').length,
      openTickets,
      visibleCount,
      categoryRev,
    };
  }, [orders, products, supportTickets]);

  const handleGoogleSignIn = async () => {
    setSupaError('');
    setAuthBusy(true);
    const res = await signInSupabaseGoogle();
    if (!res.ok) {
      setSupaError(res.error || 'Google sign-in failed.');
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setSupaError('');
    onToggleEditMode(false);
    const res = await signOutSupabase();
    if (!res.ok && res.error) {
      setSupaError(res.error);
    }
    await onRefreshAdminAuth();
    setAuthBusy(false);
  };

  const openEditorFor = (product: Product | null) => {
    const draft = product ? { ...product } : createBlankProduct();
    setEditingProduct(draft);
    setHighlightsText(draft.highlights.join('\n'));
  };

  const handleFileUpload = (
    file: File | undefined,
    field: 'coverImageUrl' | 'digitalFileDataUrl',
  ) => {
    if (!file || !editingProduct) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      if (field === 'coverImageUrl') {
        setEditingProduct((prev) => (prev ? { ...prev, coverImageUrl: result } : prev));
      } else {
        const sizeMb = Math.max(1, Math.round(file.size / (1024 * 1024)));
        setEditingProduct((prev) =>
          prev
            ? {
                ...prev,
                digitalFileName: file.name,
                digitalFileDataUrl: result,
                fileSize:
                  file.size < 1024 * 1024
                    ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                    : `${sizeMb} MB`,
              }
            : prev,
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const handleProductFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct || !editingProduct.title.trim()) return;
    setActionError('');
    setCmsSaving(true);
    const cleanHighlights = highlightsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const finalized: Product = {
      ...editingProduct,
      title: editingProduct.title.trim(),
      categoryLabel:
        editingProduct.category === 'PREMIUM'
          ? 'Premium'
          : getCategoryLabel(editingProduct.category),
      highlights:
        cleanHighlights.length > 0
          ? cleanHighlights
          : ['Instant DRM-free download', 'Commercial project rights included'],
    };

    const res = await onSaveProduct(finalized);
    setCmsSaving(false);
    if (!res.ok) {
      setActionError(res.error || 'Failed to save product to Supabase.');
      return;
    }

    setEditingProduct(null);
    setProductSavedNotice(`"${finalized.title}" synced live to Supabase.`);
    window.setTimeout(() => setProductSavedNotice(''), 3500);
  };

  const handleSaveSiteContent = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    setCmsSaving(true);
    const res = await onUpdateSiteContent(contentDraft);
    setCmsSaving(false);
    if (!res.ok) {
      setActionError(res.error || 'Failed to publish site content to Supabase.');
      return;
    }
    setContentSaved(true);
    window.setTimeout(() => setContentSaved(false), 3000);
  };

  const handleSaveInsights = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    setCmsSaving(true);
    const res = await onUpdateInsights(insightsDraft);
    setCmsSaving(false);
    if (!res.ok) {
      setActionError(res.error || 'Failed to publish homepage insights to Supabase.');
      return;
    }
    setInsightsSaved(true);
    window.setTimeout(() => setInsightsSaved(false), 3000);
  };

  const handleSaveFaqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqQ.trim() || !faqA.trim()) return;
    setActionError('');
    setCmsSaving(true);
    const res = await onSaveFaq({
      id: editingFaqId || `faq-${Date.now().toString(36)}`,
      q: faqQ.trim(),
      a: faqA.trim(),
    });
    setCmsSaving(false);
    if (!res.ok) {
      setActionError(res.error || 'Failed to save FAQ to Supabase.');
      return;
    }
    setFaqQ('');
    setFaqA('');
    setEditingFaqId(null);
  };

  const resetReviewForm = () => {
    setEditingReviewId(null);
    setRevProdId(products[0]?.id || '');
    setRevAuthor('');
    setRevRating(5);
    setRevComment('');
    setRevCreatedAt('');
  };

  const handleSaveReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProductId = revProdId || products[0]?.id || '';
    if (!targetProductId || !revComment.trim()) return;
    setActionError('');
    setCmsSaving(true);
    const res = await onSaveReview({
      id: editingReviewId || `rev-${Date.now().toString(36)}`,
      productId: targetProductId,
      author: revAuthor.trim() || 'AuraX Reader',
      rating: Math.min(5, Math.max(1, Number(revRating) || 5)),
      comment: revComment.trim(),
      createdAt: revCreatedAt || new Date().toISOString(),
    });
    setCmsSaving(false);
    if (!res.ok) {
      setActionError(res.error || 'Failed to save review to Supabase.');
      return;
    }
    const wasEditing = Boolean(editingReviewId);
    resetReviewForm();
    setRevSavedNotice(wasEditing ? 'Review updated in Supabase.' : 'Review published to Supabase.');
    window.setTimeout(() => setRevSavedNotice(''), 3000);
  };

  const combinedCmsError = actionError || cmsStatus.error;

  return (
    <aside
      className={`drawer drawer-right drawer-wide ${open ? 'is-open' : ''}`}
      aria-label="Private Admin Dashboard"
      aria-hidden={!open}
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-[var(--rule)] flex flex-wrap items-center justify-between gap-3 bg-[var(--paper)]">
        <div>
          <div className="lbl text-[var(--vermilion)] inline-flex items-center gap-1.5">
            {unlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            <span>
              Private Owner Console · {supabaseReady ? 'Supabase Verified' : 'Configuration Required'}
            </span>
          </div>
          <h2 className="font-serif-editorial text-2xl m-0 mt-0.5">
            AuraX Admin Panel
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unlocked && (
            <>
              <button
                type="button"
                onClick={() => {
                  const next = !editMode;
                  onToggleEditMode(next);
                  if (next) onClose();
                }}
                className={`h-7 px-3 border lbl inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  editMode
                    ? 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white'
                    : 'bg-transparent border-[var(--cobalt)] text-[var(--cobalt)] hover:bg-[var(--cobalt)] hover:text-white'
                }`}
              >
                <Pencil className="w-3 h-3" />
                <span>{editMode ? 'Edit Mode: ON' : 'Enable Edit Mode'}</span>
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignOut()}
                className="box lbl"
              >
                <LogOut className="w-3 h-3 mr-1" />
                <span>Sign Out</span>
              </button>
            </>
          )}
          <button type="button" className="box lbl" onClick={onClose}>
            <X className="w-3 h-3 mr-1" />
            Close
          </button>
        </div>
      </div>

      {!unlocked ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md p-8 bg-[var(--paper)] border border-[var(--rule)] space-y-4">
            <div className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Supabase Admin Authentication</span>
            </div>
            <h3 className="font-serif-editorial text-3xl m-0">
              {adminAuth.email ? 'Admin Verification' : 'Sign In as Admin'}
            </h3>
            <p className="text-[13.5px] text-[var(--muted)] m-0">
              Admin access is enforced by Supabase Google OAuth and verified against the database{' '}
              <code className="font-mono text-[var(--ink)]">public.is_admin()</code> policy.
            </p>

            {configError && (
              <div
                role="alert"
                className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{configError}</span>
              </div>
            )}

            {adminAuth.checking ? (
              <div className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--muted)] flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[var(--cobalt)]" />
                <span>Verifying Supabase session &amp; database admin privileges...</span>
              </div>
            ) : adminAuth.email ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-[var(--sheet)] border border-[var(--vermilion)] space-y-1.5">
                  <div className="lbl text-[10px] text-[var(--vermilion)] inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Access Denied</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--ink)] m-0">
                    Signed in as <strong>{adminAuth.email}</strong>, which is not authorized by{' '}
                    <code className="font-mono">public.is_admin()</code>.
                  </p>
                  {adminAuth.error && (
                    <p className="text-[12px] text-[var(--vermilion)] m-0">{adminAuth.error}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void onRefreshAdminAuth()}
                    className="flex-1 h-9 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-check Access</span>
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleSignOut()}
                    className="flex-1 h-9 bg-[var(--ink)] text-[var(--paper)] lbl border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--vermilion)] transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {(supaError || adminAuth.error) && (
                  <div
                    role="alert"
                    className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)]"
                  >
                    {supaError || adminAuth.error}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!supabaseReady || authBusy}
                  onClick={() => void handleGoogleSignIn()}
                  className={`w-full h-10 lbl border-0 inline-flex items-center justify-center gap-2 transition-colors ${
                    !supabaseReady || authBusy
                      ? 'bg-[var(--rule-soft)] text-[var(--muted)] cursor-not-allowed'
                      : 'bg-[var(--cobalt)] text-white hover:bg-[var(--ink)] cursor-pointer'
                  }`}
                >
                  <Cloud className="w-4 h-4" />
                  <span>{authBusy ? 'Redirecting to Google...' : 'Sign in with Google (Supabase)'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Edit Mode & Supabase Cloud Status Strip */}
          <div className="px-6 py-2.5 border-b border-[var(--rule-soft)] bg-[var(--paper)] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <div className="flex flex-wrap items-center gap-2.5 text-[var(--muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--cobalt)]" />
              <span>
                Verified Admin ({adminAuth.email}) ·{' '}
                {cmsStatus.syncing || cmsSaving
                  ? 'Syncing to aurax_cms_state...'
                  : cmsStatus.lastSyncedAt
                    ? `Synced ${new Date(cmsStatus.lastSyncedAt).toLocaleTimeString()}`
                    : 'Connected to aurax_cms_state'}
              </span>

              <button
                type="button"
                disabled={cmsStatus.loading || cmsStatus.syncing}
                onClick={() => void onReloadCms()}
                className="inline-flex items-center gap-1 text-[var(--cobalt)] underline bg-transparent border-0 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${cmsStatus.loading ? 'animate-spin' : ''}`} />
                <span>Reload DB</span>
              </button>

              {cmsStatus.remoteRowEmpty && (
                <button
                  type="button"
                  disabled={cmsStatus.syncing || cmsSaving}
                  onClick={async () => {
                    setActionError('');
                    const res = await onPublishCmsSnapshot();
                    if (!res.ok && res.error) setActionError(res.error);
                  }}
                  className="h-6 px-2 bg-[var(--cobalt)] text-white lbl text-[9px] border-0 cursor-pointer hover:bg-[var(--ink)]"
                >
                  Publish Initial Catalog to Live Row
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={editMode}
                onChange={(e) => onToggleEditMode(e.target.checked)}
              />
              <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                On-Page Pencil Edit Mode
              </span>
            </label>
          </div>

          {combinedCmsError && (
            <div
              role="alert"
              className="px-6 py-2.5 bg-[var(--sheet)] border-b border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)] flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="break-words">{combinedCmsError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActionError('');
                  onDismissCmsError();
                }}
                className="lbl text-[9.5px] underline bg-transparent border-0 text-[var(--vermilion)] cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Tab Strip */}
          <div className="flex overflow-x-auto border-b border-[var(--rule)] bg-[var(--sheet)] shrink-0">
            {(
              [
                { id: 'ANALYTICS', label: 'Analytics', icon: BarChart3 },
                { id: 'PRODUCTS', label: `Products (${products.length})`, icon: Package },
                { id: 'INSIGHTS', label: 'Homepage Insights', icon: Sparkles },
                { id: 'REVIEWS', label: `Reviews (${reviews.length})`, icon: Star },
                { id: 'ORDERS', label: `Orders (${orders.length})`, icon: ShoppingBag },
                { id: 'USERS', label: `Users & Wishlist`, icon: Users },
                { id: 'CONTENT', label: 'Banners & About', icon: Pencil },
                { id: 'SUPPORT', label: `FAQs & Support (${stats.openTickets})`, icon: HelpCircle },
              ] as { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    if (t.id === 'CONTENT') setContentDraft(siteContent);
                    if (t.id === 'INSIGHTS') setInsightsDraft(insights);
                  }}
                  className={`h-11 px-4 lbl inline-flex items-center gap-1.5 border-0 border-r border-[var(--rule-soft)] whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--cobalt)] text-white'
                      : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Panel Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* 1. ANALYTICS */}
            {activeTab === 'ANALYTICS' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Gross Revenue</div>
                    <div className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {formatPrice(stats.revenueUsd, currency)}
                    </div>
                  </div>
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Paid Orders</div>
                    <div className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {stats.paidOrders} ({stats.unitsSold} units)
                    </div>
                  </div>
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Catalog Live</div>
                    <div className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {stats.visibleCount} / {products.length}
                    </div>
                  </div>
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Open Support</div>
                    <div className="font-serif-editorial text-3xl text-[var(--vermilion)] tabular-nums">
                      {stats.openTickets}
                    </div>
                  </div>
                </div>

                <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3">
                  <div className="lbl text-[var(--cobalt)]">Revenue by Category</div>
                  {Object.keys(stats.categoryRev).length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)] m-0">
                      No completed purchases yet. Orders checked out from the storefront cart will populate live revenue breakdowns here.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {Object.entries(stats.categoryRev).map(([cat, amt]) => {
                        const pct = stats.revenueUsd > 0 ? Math.round((amt / stats.revenueUsd) * 100) : 0;
                        return (
                          <div key={cat} className="space-y-1">
                            <div className="flex justify-between text-[12.5px]">
                              <span className="lbl">{cat}</span>
                              <span className="tabular-nums">
                                {formatPrice(amt, currency)} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 bg-[var(--sheet)] border border-[var(--rule-soft)]">
                              <div
                                className="h-full bg-[var(--cobalt)]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 2. PRODUCTS CRUD */}
            {activeTab === 'PRODUCTS' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="lbl text-[var(--cobalt)]">Dynamic Catalog Control</div>
                    <p className="text-[13px] text-[var(--muted)] m-0 mt-0.5">
                      Changes publish live immediately to the 3D shelf, storefront grid, and cart.
                    </p>
                  </div>
                  {!editingProduct && (
                    <button
                      type="button"
                      onClick={() => openEditorFor(null)}
                      className="h-9 px-4 bg-[var(--cobalt)] text-white lbl border-0 inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--ink)]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add New Product</span>
                    </button>
                  )}
                </div>

                {productSavedNotice && (
                  <div className="p-3 bg-[var(--paper)] border border-[var(--cobalt)] text-[12.5px] text-[var(--cobalt)] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{productSavedNotice}</span>
                  </div>
                )}

                {editingProduct ? (
                  <form
                    onSubmit={handleProductFormSubmit}
                    className="p-5 bg-[var(--paper)] border border-[var(--rule)] space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--rule-soft)] pb-3">
                      <h3 className="font-serif-editorial text-2xl m-0">
                        {products.some((p) => p.id === editingProduct.id)
                          ? `Edit: ${editingProduct.title}`
                          : 'Create New Digital Edition'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setEditingProduct(null)}
                        className="box lbl"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Product Title *
                        </label>
                        <input
                          type="text"
                          required
                          value={editingProduct.title}
                          onChange={(e) =>
                            setEditingProduct({ ...editingProduct, title: e.target.value })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Edition Subtitle / Author
                        </label>
                        <input
                          type="text"
                          value={editingProduct.editionLine}
                          onChange={(e) =>
                            setEditingProduct({ ...editingProduct, editionLine: e.target.value })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Category
                        </label>
                        <select
                          value={editingProduct.category}
                          onChange={(e) =>
                            setEditingProduct({
                              ...editingProduct,
                              category: e.target.value as ProductCategory,
                            })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl"
                        >
                          {CATEGORY_DEFINITIONS.filter((c) => c.id !== 'ALL').map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Short Format Badge
                        </label>
                        <input
                          type="text"
                          value={editingProduct.shortFormat}
                          onChange={(e) =>
                            setEditingProduct({ ...editingProduct, shortFormat: e.target.value })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Base Value ({formatPrice(getEffectivePriceUsd(editingProduct), currency)})
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={editingProduct.priceUsd}
                          onChange={(e) =>
                            setEditingProduct({
                              ...editingProduct,
                              priceUsd: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Discount (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={90}
                          value={editingProduct.discountPercent || 0}
                          onChange={(e) =>
                            setEditingProduct({
                              ...editingProduct,
                              discountPercent: Math.min(90, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Version & Specs
                        </label>
                        <input
                          type="text"
                          value={editingProduct.pagesOrSpecs}
                          onChange={(e) =>
                            setEditingProduct({ ...editingProduct, pagesOrSpecs: e.target.value })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Accent Ink
                        </label>
                        <select
                          value={editingProduct.accent}
                          onChange={(e) =>
                            setEditingProduct({
                              ...editingProduct,
                              accent: e.target.value as 'cobalt' | 'vermilion',
                            })
                          }
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl"
                        >
                          <option value="cobalt">Cobalt Blue</option>
                          <option value="vermilion">Vermilion Red</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Synopsis
                      </label>
                      <textarea
                        rows={2}
                        value={editingProduct.synopsis}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, synopsis: e.target.value })
                        }
                        className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>

                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Highlights (one per line)
                      </label>
                      <textarea
                        rows={3}
                        value={highlightsText}
                        onChange={(e) => setHighlightsText(e.target.value)}
                        className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>

                    {/* Uploads: Cover Image + Digital Product Deliverable */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-2">
                        <div className="lbl text-[10px] flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                          <span>Custom Cover Image</span>
                        </div>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleFileUpload(e.target.files?.[0], 'coverImageUrl')}
                          className="text-[11.5px] w-full"
                        />
                        {editingProduct.coverImageUrl && (
                          <div className="flex items-center justify-between text-[11px] text-[var(--cobalt)]">
                            <span>Cover attached</span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingProduct({ ...editingProduct, coverImageUrl: undefined })
                              }
                              className="underline bg-transparent border-0 cursor-pointer text-[var(--vermilion)]"
                            >
                              Use Risograph Canvas
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-2">
                        <div className="lbl text-[10px] flex items-center gap-1.5">
                          <FileUp className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                          <span>Upload Digital Product File</span>
                        </div>
                        <input
                          type="file"
                          onChange={(e) =>
                            handleFileUpload(e.target.files?.[0], 'digitalFileDataUrl')
                          }
                          className="text-[11.5px] w-full"
                        />
                        {editingProduct.digitalFileName && (
                          <div className="text-[11px] text-[var(--cobalt)] truncate">
                            Attached: {editingProduct.digitalFileName}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Merchandising & Visibility Flags */}
                    <div className="flex flex-wrap gap-4 pt-2 border-t border-[var(--rule-soft)]">
                      {(
                        [
                          ['visible', 'Visible on Website'],
                          ['available', 'Available for Purchase'],
                          ['featured', 'Featured'],
                          ['trending', 'Trending'],
                          ['isNew', 'New Arrival'],
                          ['recommended', 'Recommended'],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="inline-flex items-center gap-1.5 text-[12.5px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={
                              key === 'visible' || key === 'available'
                                ? editingProduct[key] !== false
                                : Boolean(editingProduct[key])
                            }
                            onChange={(e) =>
                              setEditingProduct({
                                ...editingProduct,
                                [key]: e.target.checked,
                              })
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button
                        type="submit"
                        className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)]"
                      >
                        Save & Publish Live
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                    {products.map((p) => {
                      const effUsd = getEffectivePriceUsd(p);
                      const isHidden = p.visible === false;
                      return (
                        <div
                          key={p.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {p.category === 'PREMIUM' && (
                                <Crown className="w-3.5 h-3.5 text-[#C19538]" />
                              )}
                              <span className="font-serif-editorial text-lg font-medium">
                                {p.title}
                              </span>
                              <span className="lbl text-[9px] px-1.5 py-0.5 border border-[var(--rule-soft)]">
                                {p.category}
                              </span>
                              {p.discountPercent ? (
                                <span className="lbl text-[9px] px-1.5 py-0.5 bg-[var(--vermilion)] text-white">
                                  -{p.discountPercent}%
                                </span>
                              ) : null}
                              {isHidden && (
                                <span className="lbl text-[9px] px-1.5 py-0.5 bg-[var(--ink)] text-white">
                                  Hidden
                                </span>
                              )}
                              {p.available === false && (
                                <span className="lbl text-[9px] px-1.5 py-0.5 border border-[var(--vermilion)] text-[var(--vermilion)]">
                                  Unavailable
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-[var(--muted)] mt-0.5">
                              {formatPrice(effUsd, currency)} · {p.shortFormat}
                              {p.digitalFileName ? ` · File: ${p.digitalFileName}` : ''}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={cmsSaving}
                              onClick={async () => {
                                setActionError('');
                                const res = await onSaveProduct({ ...p, visible: isHidden });
                                if (!res.ok && res.error) setActionError(res.error);
                              }}
                              title={isHidden ? 'Show on storefront' : 'Hide from storefront'}
                              className="h-7 px-2 border border-[var(--rule-soft)] bg-[var(--sheet)] lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer hover:border-[var(--ink)]"
                            >
                              {isHidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                              <span>{isHidden ? 'Show' : 'Hide'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditorFor(p)}
                              className="h-7 px-2.5 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>

                            <button
                              type="button"
                              disabled={cmsSaving}
                              onClick={async () => {
                                setActionError('');
                                const res = await onDeleteProduct(p.id);
                                if (!res.ok && res.error) setActionError(res.error);
                              }}
                              aria-label={`Delete ${p.title}`}
                              className="h-7 px-2 border border-[var(--rule-soft)] text-[var(--vermilion)] bg-transparent lbl text-[9.5px] inline-flex items-center cursor-pointer hover:bg-[var(--vermilion)] hover:text-white"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 2B. HOMEPAGE INSIGHTS (TOP RATED, BESTSELLER, PURCHASED TODAY) */}
            {activeTab === 'INSIGHTS' && (
              <form onSubmit={handleSaveInsights} className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="lbl text-[var(--cobalt)]">Homepage Insights Control</div>
                    <p className="text-[13px] text-[var(--muted)] m-0 mt-0.5">
                      Edit Top Rated This Month, Last Month&apos;s Bestseller, and Purchased Today live on the homepage.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)]"
                    >
                      Save & Publish Insights
                    </button>
                    {insightsSaved && (
                      <span className="lbl text-[var(--cobalt)]">Updated live!</span>
                    )}
                  </div>
                </div>

                {/* Top Rated This Month */}
                <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-4">
                  <div className="lbl text-[var(--cobalt)]">1 · Top Rated This Month</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Eyebrow
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.topRatedEyebrow}
                        onChange={(e) =>
                          setInsightsDraft({ ...insightsDraft, topRatedEyebrow: e.target.value })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Section Heading
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.topRatedHeading}
                        onChange={(e) =>
                          setInsightsDraft({ ...insightsDraft, topRatedHeading: e.target.value })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Right Subheading
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.topRatedSubheading}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            topRatedSubheading: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
                    {insightsDraft.topRatedItems.map((item, idx) => (
                      <div
                        key={`admin-tr-${idx}`}
                        className="p-3.5 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-2.5"
                      >
                        <div className="lbl text-[10px] text-[var(--vermilion)]">
                          Featured Slot #{idx + 1}
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Product
                          </label>
                          <select
                            value={item.productId}
                            onChange={(e) => {
                              const next = [...insightsDraft.topRatedItems];
                              next[idx] = { ...next[idx], productId: e.target.value };
                              setInsightsDraft({ ...insightsDraft, topRatedItems: next });
                            }}
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Rating
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              min={1}
                              max={5}
                              value={item.rating}
                              onChange={(e) => {
                                const next = [...insightsDraft.topRatedItems];
                                next[idx] = {
                                  ...next[idx],
                                  rating: Math.min(5, Math.max(1, Number(e.target.value) || 4.8)),
                                };
                                setInsightsDraft({ ...insightsDraft, topRatedItems: next });
                              }}
                              className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Reviews
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={item.reviewCount}
                              onChange={(e) => {
                                const next = [...insightsDraft.topRatedItems];
                                next[idx] = {
                                  ...next[idx],
                                  reviewCount: Math.max(0, Number(e.target.value) || 0),
                                };
                                setInsightsDraft({ ...insightsDraft, topRatedItems: next });
                              }}
                              className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Reviewer Name
                          </label>
                          <input
                            type="text"
                            value={item.reviewer}
                            onChange={(e) => {
                              const next = [...insightsDraft.topRatedItems];
                              next[idx] = { ...next[idx], reviewer: e.target.value };
                              setInsightsDraft({ ...insightsDraft, topRatedItems: next });
                            }}
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Review Quote
                          </label>
                          <textarea
                            rows={2}
                            value={item.reviewQuote}
                            onChange={(e) => {
                              const next = [...insightsDraft.topRatedItems];
                              next[idx] = { ...next[idx], reviewQuote: e.target.value };
                              setInsightsDraft({ ...insightsDraft, topRatedItems: next });
                            }}
                            className="w-full p-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Last Month's Bestseller */}
                <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-4">
                  <div className="lbl text-[var(--vermilion)]">2 · Last Month&apos;s Bestseller</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Eyebrow Label
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.bestsellerEyebrow}
                        onChange={(e) =>
                          setInsightsDraft({ ...insightsDraft, bestsellerEyebrow: e.target.value })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Section Heading
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.bestsellerHeading}
                        onChange={(e) =>
                          setInsightsDraft({ ...insightsDraft, bestsellerHeading: e.target.value })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Badge Label
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.bestsellerBadgeLabel}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            bestsellerBadgeLabel: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Selected Bestseller Product
                      </label>
                      <select
                        value={insightsDraft.bestsellerProductId}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            bestsellerProductId: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Purchase Count
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={insightsDraft.bestsellerPurchaseCount}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            bestsellerPurchaseCount: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Count Suffix Label
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.bestsellerCountLabel}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            bestsellerCountLabel: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                  </div>
                </div>

                {/* Purchased Today */}
                <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-4">
                  <div className="lbl text-[var(--cobalt)]">3 · Purchased Today</div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Eyebrow Label
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.purchasedTodayEyebrow}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            purchasedTodayEyebrow: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Heading
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.purchasedTodayHeading}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            purchasedTodayHeading: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Purchased Count
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={insightsDraft.purchasedTodayCount}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            purchasedTodayCount: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Unit Label
                      </label>
                      <input
                        type="text"
                        value={insightsDraft.purchasedTodayUnitLabel}
                        onChange={(e) =>
                          setInsightsDraft({
                            ...insightsDraft,
                            purchasedTodayUnitLabel: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    {insightsDraft.purchasedTodayHighlights.map((hl, idx) => (
                      <div
                        key={`admin-hl-${idx}`}
                        className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-2"
                      >
                        <div className="lbl text-[9.5px] text-[var(--vermilion)]">
                          Highlight 0{idx + 1}
                        </div>
                        <input
                          type="text"
                          value={hl.label}
                          onChange={(e) => {
                            const next = [...insightsDraft.purchasedTodayHighlights];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setInsightsDraft({
                              ...insightsDraft,
                              purchasedTodayHighlights: next,
                            });
                          }}
                          className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                        />
                        <input
                          type="text"
                          value={hl.detail}
                          onChange={(e) => {
                            const next = [...insightsDraft.purchasedTodayHighlights];
                            next[idx] = { ...next[idx], detail: e.target.value };
                            setInsightsDraft({
                              ...insightsDraft,
                              purchasedTodayHighlights: next,
                            });
                          }}
                          className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)]"
                  >
                    Save & Publish Insights
                  </button>
                  {insightsSaved && (
                    <span className="lbl text-[var(--cobalt)]">Updated live on storefront!</span>
                  )}
                </div>
              </form>
            )}

            {/* 3. ORDERS & PAYMENTS */}
            {activeTab === 'ORDERS' && (
              <div className="space-y-4">
                <div className="lbl text-[var(--cobalt)]">Customer Orders & Fulfillment</div>
                {orders.length === 0 ? (
                  <p className="text-[13.5px] text-[var(--muted)]">No customer orders recorded yet.</p>
                ) : (
                  <div className="space-y-3">
                    {orders.map((order) => (
                      <div
                        key={order.id}
                        className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="lbl text-[var(--cobalt)]">{order.id}</span>
                            <span className="text-[12px] text-[var(--muted)]">
                              {new Date(order.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="text-[13.5px] font-medium mt-0.5">
                            {order.customerName} ({order.customerEmail})
                          </div>
                          <div className="text-[12px] text-[var(--muted)] mt-1">
                            {order.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')} ·{' '}
                            <strong className="text-[var(--ink)]">{order.totalFormatted}</strong>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <select
                            value={order.status}
                            onChange={(e) =>
                              onUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                            }
                            aria-label={`Order ${order.id} status`}
                            className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule)] lbl text-[10px]"
                          >
                            <option value="Pending">Pending</option>
                            {order.status === 'Paid' && <option value="Paid">Paid (Verified)</option>}
                            {order.status === 'Fulfilled' && (
                              <option value="Fulfilled">Fulfilled</option>
                            )}
                            <option value="Refunded">Refunded</option>
                          </select>
                          <span className="text-[10px] text-[var(--muted)]">
                            Paid status requires payment gateway verification
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. USERS & WISHLISTS */}
            {activeTab === 'USERS' && (
              <div className="space-y-6">
                <div>
                  <div className="lbl text-[var(--cobalt)] mb-2">
                    Registered Customer Vaults ({registeredUsers.length})
                  </div>
                  {registeredUsers.length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)]">
                      Users who sign in or complete a purchase will appear here.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                      {registeredUsers.map((u) => (
                        <div key={u.email} className="p-3.5 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-[13.5px] font-medium">{u.name}</div>
                            <div className="text-[12px] text-[var(--muted)]">{u.email}</div>
                          </div>
                          <div className="lbl text-[10px] text-[var(--muted)]">
                            {u.ordersCount} Orders · Joined {new Date(u.joinedAt).toLocaleDateString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="lbl text-[var(--vermilion)] mb-2">
                    Current Session Wishlist ({wishlist.length})
                  </div>
                  {wishlist.length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)]">No items currently wishlisted.</p>
                  ) : (
                    <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                      {wishlist.map((pid) => {
                        const prod = products.find((p) => p.id === pid);
                        if (!prod) return null;
                        return (
                          <div key={pid} className="p-3 flex items-center justify-between gap-3">
                            <span className="font-serif-editorial text-lg">{prod.title}</span>
                            <button
                              type="button"
                              onClick={() => onRemoveFromWishlist(pid)}
                              className="box lbl"
                            >
                              Remove
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 5. BANNERS & ABOUT CONTENT */}
            {activeTab === 'CONTENT' && (
              <form onSubmit={handleSaveSiteContent} className="space-y-4">
                <div className="lbl text-[var(--cobalt)]">Live Website Banners, Headings, About &amp; Footer Copy</div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Top Hero Announcement Banner
                    </label>
                    <input
                      type="text"
                      value={contentDraft.announcementBanner}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, announcementBanner: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>

                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Brand Tagline (Header &amp; Footer)
                    </label>
                    <input
                      type="text"
                      value={contentDraft.brandTagline || ''}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, brandTagline: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>

                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Featured Section Heading
                    </label>
                    <input
                      type="text"
                      value={contentDraft.featuredHeading || ''}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, featuredHeading: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>

                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Catalog Grid Heading
                    </label>
                    <input
                      type="text"
                      value={contentDraft.catalogHeading || ''}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, catalogHeading: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                    Hero Tagline
                  </label>
                  <input
                    type="text"
                    value={contentDraft.heroTagline}
                    onChange={(e) =>
                      setContentDraft({ ...contentDraft, heroTagline: e.target.value })
                    }
                    className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                  />
                </div>

                <div>
                  <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                    About Us Headline
                  </label>
                  <input
                    type="text"
                    value={contentDraft.aboutHeading}
                    onChange={(e) =>
                      setContentDraft({ ...contentDraft, aboutHeading: e.target.value })
                    }
                    className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                  />
                </div>

                <div>
                  <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                    Purpose
                  </label>
                  <textarea
                    rows={2}
                    value={contentDraft.aboutPurpose}
                    onChange={(e) =>
                      setContentDraft({ ...contentDraft, aboutPurpose: e.target.value })
                    }
                    className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                  />
                </div>

                <div>
                  <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                    Vision
                  </label>
                  <textarea
                    rows={2}
                    value={contentDraft.aboutVision}
                    onChange={(e) =>
                      setContentDraft({ ...contentDraft, aboutVision: e.target.value })
                    }
                    className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                  />
                </div>

                <div>
                  <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                    Mission
                  </label>
                  <textarea
                    rows={2}
                    value={contentDraft.aboutMission}
                    onChange={(e) =>
                      setContentDraft({ ...contentDraft, aboutMission: e.target.value })
                    }
                    className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Support Email
                    </label>
                    <input
                      type="text"
                      value={contentDraft.supportEmail}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, supportEmail: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Support Hours
                    </label>
                    <input
                      type="text"
                      value={contentDraft.supportHours}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, supportHours: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Footer Description
                    </label>
                    <input
                      type="text"
                      value={contentDraft.footerDescription || ''}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, footerDescription: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Footer Copyright Line
                    </label>
                    <input
                      type="text"
                      value={contentDraft.footerCopyright || ''}
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, footerCopyright: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--rule-soft)] space-y-3">
                  <div className="lbl text-[10px] text-[var(--cobalt)]">
                    Work With Us Section
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Section Title / Eyebrow
                      </label>
                      <input
                        type="text"
                        value={contentDraft.workWithUsEyebrow || ''}
                        onChange={(e) =>
                          setContentDraft({ ...contentDraft, workWithUsEyebrow: e.target.value })
                        }
                        className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Section Heading
                      </label>
                      <input
                        type="text"
                        value={contentDraft.workWithUsHeading || ''}
                        onChange={(e) =>
                          setContentDraft({ ...contentDraft, workWithUsHeading: e.target.value })
                        }
                        className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Work With Us Contact Email
                    </label>
                    <input
                      type="email"
                      value={contentDraft.workWithUsEmail || ''}
                      placeholder="Enter your contact email address"
                      onChange={(e) =>
                        setContentDraft({ ...contentDraft, workWithUsEmail: e.target.value })
                      }
                      className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Work With Us Description
                    </label>
                    <textarea
                      rows={2}
                      value={contentDraft.workWithUsDescription || ''}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          workWithUsDescription: e.target.value,
                        })
                      }
                      className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)]"
                  >
                    Publish Content Changes
                  </button>
                  {contentSaved && (
                    <span className="lbl text-[var(--cobalt)]">Saved & updated live!</span>
                  )}
                </div>
              </form>
            )}

            {/* 5b. PRODUCT REVIEWS MANAGER */}
            {activeTab === 'REVIEWS' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="lbl text-[var(--cobalt)]">Customer Feedback Control</div>
                    <h3 className="font-serif-editorial text-2xl m-0">
                      Product Reviews ({reviews.length})
                    </h3>
                  </div>

                  <select
                    value={reviewFilterProd}
                    onChange={(e) => setReviewFilterProd(e.target.value)}
                    aria-label="Filter reviews by product"
                    className="h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[var(--ink)]"
                  >
                    <option value="ALL">All Products ({reviews.length})</option>
                    {products.map((p) => {
                      const countForProd = reviews.filter((r) => r.productId === p.id).length;
                      return (
                        <option key={p.id} value={p.id}>
                          {p.title} ({countForProd})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Add / Edit Review Form */}
                <form
                  onSubmit={handleSaveReviewSubmit}
                  className="p-5 bg-[var(--paper)] border border-[var(--rule)] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="lbl text-[var(--cobalt)]">
                      {editingReviewId ? 'Edit Product Review' : 'Add Product Review'}
                    </div>
                    {revSavedNotice && (
                      <span className="lbl text-[10px] text-[var(--cobalt)]">{revSavedNotice}</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Product
                      </label>
                      <select
                        value={revProdId || products[0]?.id || ''}
                        onChange={(e) => setRevProdId(e.target.value)}
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Reviewer Name
                      </label>
                      <input
                        type="text"
                        value={revAuthor}
                        onChange={(e) => setRevAuthor(e.target.value)}
                        placeholder="Reviewer name"
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="lbl text-[10px] text-[var(--muted)]">Star Rating</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((starVal) => {
                        const activeStar = starVal <= revRating;
                        return (
                          <button
                            key={starVal}
                            type="button"
                            onClick={() => setRevRating(starVal)}
                            aria-label={`Set rating to ${starVal} stars`}
                            className={`p-1 bg-transparent border-0 cursor-pointer ${
                              activeStar ? 'text-[var(--cobalt)]' : 'text-[var(--muted)] opacity-40'
                            }`}
                          >
                            <Star className={`w-4 h-4 ${activeStar ? 'fill-current' : ''}`} />
                          </button>
                        );
                      })}
                      <span className="lbl text-[10px] text-[var(--ink)] ml-1 tabular-nums">
                        {revRating} / 5
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Review Comment
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={revComment}
                      onChange={(e) => setRevComment(e.target.value)}
                      placeholder="Review comment..."
                      className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)]"
                    >
                      {editingReviewId ? 'Update Review' : 'Add Review'}
                    </button>
                    {editingReviewId && (
                      <button type="button" onClick={resetReviewForm} className="box lbl">
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                {/* Reviews List */}
                <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                  {reviews.filter((r) => reviewFilterProd === 'ALL' || r.productId === reviewFilterProd)
                    .length === 0 ? (
                    <div className="p-6 text-center text-[13px] text-[var(--muted)]">
                      No reviews found for this selection.
                    </div>
                  ) : (
                    reviews
                      .filter((r) => reviewFilterProd === 'ALL' || r.productId === reviewFilterProd)
                      .map((rev) => {
                        const prodTitle =
                          products.find((p) => p.id === rev.productId)?.title || rev.productId;
                        return (
                          <div
                            key={rev.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                                  {prodTitle}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-[var(--cobalt)]">
                                  {Array.from({ length: 5 }, (_, idx) => (
                                    <Star
                                      key={idx}
                                      className={`w-3 h-3 ${
                                        idx < rev.rating ? 'fill-current' : 'opacity-25'
                                      }`}
                                    />
                                  ))}
                                </span>
                                <span className="lbl text-[9.5px] text-[var(--ink)]">
                                  {rev.author}
                                </span>
                                <span className="lbl text-[9px] text-[var(--muted)]">
                                  {new Date(rev.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                              <p className="text-[13px] text-[var(--muted)] m-0 leading-relaxed">
                                {rev.comment}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingReviewId(rev.id);
                                  setRevProdId(rev.productId);
                                  setRevAuthor(rev.author);
                                  setRevRating(rev.rating);
                                  setRevComment(rev.comment);
                                  setRevCreatedAt(rev.createdAt);
                                }}
                                className="box lbl"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={cmsSaving}
                                onClick={async () => {
                                  setActionError('');
                                  if (editingReviewId === rev.id) resetReviewForm();
                                  const res = await onDeleteReview(rev.id);
                                  if (!res.ok && res.error) setActionError(res.error);
                                }}
                                className="box lbl text-[var(--vermilion)]"
                              >
                                Del
                              </button>
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>
            )}

            {/* 6. FAQS & SUPPORT TICKETS */}
            {activeTab === 'SUPPORT' && (
              <div className="space-y-8">
                {/* Support Tickets */}
                <div className="space-y-3">
                  <div className="lbl text-[var(--vermilion)]">
                    Customer Support Tickets ({supportTickets.length})
                  </div>
                  {supportTickets.length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)]">
                      No support requests submitted yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {supportTickets.map((t) => (
                        <div
                          key={t.id}
                          className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="lbl text-[var(--cobalt)]">{t.id}</span>
                              <span className="lbl text-[9.5px] text-[var(--muted)]">{t.topic}</span>
                            </div>
                            <div className="text-[13px] font-medium mt-0.5">
                              {t.name} ({t.email})
                            </div>
                            <p className="text-[13px] text-[var(--muted)] m-0 mt-1">{t.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleTicketResolved(t.id)}
                            className={`h-8 px-3 lbl border cursor-pointer shrink-0 ${
                              t.resolved
                                ? 'border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent'
                                : 'bg-[var(--ink)] text-[var(--paper)] border-[var(--ink)]'
                            }`}
                          >
                            {t.resolved ? 'Resolved' : 'Mark Resolved'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* FAQ Manager */}
                <div className="space-y-4 pt-4 border-t border-[var(--rule)]">
                  <div className="lbl text-[var(--cobalt)]">Manage Live FAQs ({faqs.length})</div>

                  <form
                    onSubmit={handleSaveFaqSubmit}
                    className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3"
                  >
                    <input
                      type="text"
                      value={faqQ}
                      onChange={(e) => setFaqQ(e.target.value)}
                      placeholder="FAQ Question"
                      className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                    />
                    <textarea
                      rows={2}
                      value={faqA}
                      onChange={(e) => setFaqA(e.target.value)}
                      placeholder="FAQ Answer"
                      className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="h-9 px-4 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer"
                      >
                        {editingFaqId ? 'Update FAQ' : 'Add FAQ'}
                      </button>
                      {editingFaqId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFaqId(null);
                            setFaqQ('');
                            setFaqA('');
                          }}
                          className="box lbl"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>

                  <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                    {faqs.map((f) => (
                      <div key={f.id} className="p-3.5 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-serif-editorial text-lg">{f.q}</div>
                          <p className="text-[12.5px] text-[var(--muted)] m-0 mt-1">{f.a}</p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFaqId(f.id);
                              setFaqQ(f.q);
                              setFaqA(f.a);
                            }}
                            className="box lbl"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={cmsSaving}
                            onClick={async () => {
                              setActionError('');
                              const res = await onDeleteFaq(f.id);
                              if (!res.ok && res.error) setActionError(res.error);
                            }}
                            className="box lbl text-[var(--vermilion)]"
                          >
                            Del
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
