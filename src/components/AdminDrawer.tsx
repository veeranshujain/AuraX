import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  CheckCircle2,
  Cloud,
  CreditCard,
  Crown,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileUp,
  Gift,
  HelpCircle,
  ImagePlus,
  Link2,
  Lock,
  LogOut,
  Mail,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  CATEGORY_DEFINITIONS,
  Currency,
  FaqItem,
  Product,
  ProductCategory,
  ProductCustomSection,
  ProductReview,
  ProductSpecification,
  SiteContent,
  computeDiscountPercentFromPrices,
  computeTargetPriceFromDiscount,
  formatDisplayRating,
  formatInrExact,
  formatInrPrice,
  getBasePriceInr,
  getCategoryLabel,
  getEffectivePriceInr,
  normalizeDiscountPercent,
  normalizeDisplayRating,
  validateHexColor,
  validateSafeHttpsUrl,
  validateSafeImageUrl,
  validateToroPayPaymentLink,
} from '../data/products';
import type { HomepageInsightsConfig } from '../data/insights';
import {
  CashbackStatus,
  OrderRecord,
  OrderStatus,
  RegisteredUser,
  SupportTicket,
} from '../utils/storage';
import {
  type AdminAuthResult,
  type CmsWriteResult,
  type CustomerMessage,
  getSupabaseConfigError,
  isSupabaseConfigured,
  signInSupabaseGoogle,
  signOutSupabase,
} from '../utils/supabaseCms';
import {
  type AdminCashbackRedemption,
  type AdminReviewRow,
  type CashbackCoupon,
  type CustomerReviewUnlockRow,
  type OrderAuditEntry,
  type ProductChapterItem,
  type ProductReviewSettingsRow,
  type SupportRequestRecord,
  adminDecideOrderPayment,
  adminDeleteCoupon,
  adminDeleteCustomerMessage,
  adminDeleteManagedReview,
  adminFetchAllOrders,
  adminFetchCoupons,
  adminFetchCustomerMessages,
  adminFetchDeliverableMeta,
  adminFetchRegisteredCustomers,
  adminFetchReviewsWorkspace,
  adminFetchSupportRequests,
  adminReorderManagedReviews,
  adminReplySupportRequest,
  adminSaveManagedReview,
  adminSaveReviewVisibilitySettings,
  adminSendCustomerMessage,
  adminSetCustomerReviewUnlock,
  adminUpdateCustomerMessage,
  adminUpdateOrderCashbackStatus,
  adminUpdateSupportRequestStatus,
  adminUpsertCoupon,
  adminUpsertProductChapters,
  fetchProductChapters,
  formatFileSizeLabel,
  formatInrAmount,
  validateDeliverableFile,
} from '../utils/supabaseOrders';
import { compressImageToWebpDataUrl } from '../utils/imageOptimize';
import {
  DEFAULT_AI_MODULES_CONFIG,
  DEFAULT_COMPLIANCE_CONFIG,
  DEFAULT_ONLINE_VISITORS_CONFIG,
  DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
  DEFAULT_SECTION_ORDER,
  DEFAULT_SECTION_VISIBILITY_CONFIG,
  type BannerCounterPlacement,
  type CounterMovementMode,
  type StorefrontSectionKey,
  normalizeOnlineVisitorsConfig,
  normalizeSectionOrder,
} from '../data/upgradeDefaults';
import { VisitorsBannerCopy } from './VisitorsBannerContent';
import { adminSyncLiveCounter } from '../utils/siteHub';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminDataManagementPanel } from './AdminDataManagementPanel';
import { AdminConsultancyPanel } from './AdminConsultancyPanel';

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
  onSaveProduct: (
    product: Product,
    options?: { clearDigitalFile?: boolean; deliverableFile?: File | null },
  ) => Promise<CmsWriteResult>;
  onPreviewProduct?: (product: Product) => void;
  onDeleteProduct: (productId: string) => Promise<CmsWriteResult>;
  onUpdateOrderStatus?: (orderId: string, status: OrderStatus) => void;
  onAdminOrdersUpdated?: () => Promise<void> | void;
  onReviewsChanged?: () => void;
  onUpdateSiteContent: (content: SiteContent) => Promise<CmsWriteResult>;
  onUpdateInsights: (insights: HomepageInsightsConfig) => Promise<CmsWriteResult>;
  onSaveFaq: (faq: FaqItem) => Promise<CmsWriteResult>;
  onDeleteFaq: (faqId: string) => Promise<CmsWriteResult>;
  onSaveReview: (review: ProductReview) => Promise<CmsWriteResult>;
  onDeleteReview: (reviewId: string) => Promise<CmsWriteResult>;
  onToggleTicketResolved: (ticketId: string) => void;
  onRemoveFromWishlist: (productId: string) => void;
  initialEditProduct?: Product | null;
  onClearInitialEditProduct?: () => void;
}

type AdminTab =
  | 'ANALYTICS'
  | 'PRODUCTS'
  | 'CONSULTANCY'
  | 'INSIGHTS'
  | 'REVIEWS'
  | 'ORDERS'
  | 'COUPONS'
  | 'MESSAGES'
  | 'USERS'
  | 'DATA_MGMT'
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
    priceInr: 499,
    priceUsd: 6,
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
  onPreviewProduct,
  onDeleteProduct,
  onAdminOrdersUpdated,
  onReviewsChanged,
  onUpdateSiteContent,
  onUpdateInsights,
  onSaveFaq,
  onDeleteFaq,
  onSaveReview,
  onDeleteReview,
  onToggleTicketResolved,
  onRemoveFromWishlist,
  initialEditProduct,
  onClearInitialEditProduct,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('ANALYTICS');

  const supabaseReady = isSupabaseConfigured();
  const configError = getSupabaseConfigError();
  const unlocked = adminAuth.isAdmin;

  const [authBusy, setAuthBusy] = useState(false);
  const [supaError, setSupaError] = useState('');
  const [actionError, setActionError] = useState('');
  const [cmsSaving, setCmsSaving] = useState(false);
  const [quickRatingProductId, setQuickRatingProductId] = useState<string | null>(null);
  const [quickRatingDraft, setQuickRatingDraft] = useState('');

  // Supabase Admin Orders & Audit Logs state
  const [adminOrders, setAdminOrders] = useState<OrderRecord[]>([]);
  const [adminOrdersLoaded, setAdminOrdersLoaded] = useState(false);
  const [auditLogs, setAuditLogs] = useState<OrderAuditEntry[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [expandedAuditOrderId, setExpandedAuditOrderId] = useState<string | null>(null);
  const [orderDecisionBusyId, setOrderDecisionBusyId] = useState<string | null>(null);
  const [orderTxRefs, setOrderTxRefs] = useState<Record<string, string>>({});
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});
  const [orderVerifiedChecks, setOrderVerifiedChecks] = useState<Record<string, boolean>>({});
  const [cashbackStatuses, setCashbackStatuses] = useState<Record<string, CashbackStatus>>({});
  const [cashbackRefs, setCashbackRefs] = useState<Record<string, string>>({});
  const [cashbackNotes, setCashbackNotes] = useState<Record<string, string>>({});
  const [cashbackBusyOrderId, setCashbackBusyOrderId] = useState<string | null>(null);

  // Supabase Registered Customers state (real auth/profile records, never synthetic)
  const [adminCustomers, setAdminCustomers] = useState<RegisteredUser[]>([]);
  const [adminCustomersLoaded, setAdminCustomersLoaded] = useState(false);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customersError, setCustomersError] = useState('');

  // Cashback Coupons & Redemptions state
  const [coupons, setCoupons] = useState<CashbackCoupon[]>([]);
  const [redemptions, setRedemptions] = useState<AdminCashbackRedemption[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(false);
  const [couponsError, setCouponsError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponNotice, setCouponNotice] = useState('');
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [couponPercentInput, setCouponPercentInput] = useState('10');
  const [couponMaxRedemptionsInput, setCouponMaxRedemptionsInput] = useState('100');
  const [couponMinInrInput, setCouponMinInrInput] = useState('0');
  const [couponExpiresAtInput, setCouponExpiresAtInput] = useState('');
  const [couponOnePerCustomer, setCouponOnePerCustomer] = useState(true);
  const [couponEnabled, setCouponEnabled] = useState(true);
  const [couponDescInput, setCouponDescInput] = useState('');

  // Private Customer Inbox Messages state
  const [adminMessages, setAdminMessages] = useState<CustomerMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState('');
  const [messageBusy, setMessageBusy] = useState(false);
  const [messageNotice, setMessageNotice] = useState('');
  const [recipientFilter, setRecipientFilter] = useState('');
  const [selectedRecipientUserId, setSelectedRecipientUserId] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editMsgSubject, setEditMsgSubject] = useState('');
  const [editMsgBody, setEditMsgBody] = useState('');

  // Supabase Reviews Workspace & Individual Customer Unlocks
  const [adminReviews, setAdminReviews] = useState<AdminReviewRow[]>([]);
  const [adminReviewSettings, setAdminReviewSettings] = useState<ProductReviewSettingsRow[]>([]);
  const [adminReviewUnlocks, setAdminReviewUnlocks] = useState<CustomerReviewUnlockRow[]>([]);
  const [reviewsWorkspaceLoading, setReviewsWorkspaceLoading] = useState(false);
  const [reviewsWorkspaceLoaded, setReviewsWorkspaceLoaded] = useState(false);
  const [reviewsWorkspaceError, setReviewsWorkspaceError] = useState('');
  const [settingsVisibleCountDraft, setSettingsVisibleCountDraft] = useState('');
  const [settingsDisplayTotalDraft, setSettingsDisplayTotalDraft] = useState('');
  const [settingsDisplayRatingDraft, setSettingsDisplayRatingDraft] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [unlockCustomerSearch, setUnlockCustomerSearch] = useState('');
  const [unlockBusyKey, setUnlockBusyKey] = useState<string | null>(null);

  // Supabase Direct Assistance Inbox state
  const [supportRequestsList, setSupportRequestsList] = useState<SupportRequestRecord[]>([]);
  const [supportRequestsLoading, setSupportRequestsLoading] = useState(false);
  const [supportRequestsLoaded, setSupportRequestsLoaded] = useState(false);
  const [supportRequestsError, setSupportRequestsError] = useState('');
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string, string>>({});
  const [supportReplyBusyId, setSupportReplyBusyId] = useState<string | null>(null);
  const [supportStatusBusyId, setSupportStatusBusyId] = useState<string | null>(null);
  const [supportNotice, setSupportNotice] = useState('');

  const loadAdminOrders = async () => {
    setOrdersLoading(true);
    setOrdersError('');
    const res = await adminFetchAllOrders();
    setOrdersLoading(false);
    if (!res.ok) {
      setOrdersError(res.error || 'Failed to load orders from Supabase.');
      return;
    }
    setAdminOrders(res.orders);
    setAuditLogs(res.auditLogs);
    setAdminOrdersLoaded(true);
    const nextCbStatuses: Record<string, CashbackStatus> = {};
    const nextCbRefs: Record<string, string> = {};
    const nextCbNotes: Record<string, string> = {};
    for (const o of res.orders) {
      if (o.cashback) {
        nextCbStatuses[o.id] = o.cashback.cashbackStatus;
        nextCbRefs[o.id] = o.cashback.payoutReference || '';
        nextCbNotes[o.id] = o.cashback.adminNote || '';
      }
    }
    setCashbackStatuses(nextCbStatuses);
    setCashbackRefs(nextCbRefs);
    setCashbackNotes(nextCbNotes);
  };

  const loadAdminCustomers = async () => {
    setCustomersLoading(true);
    setCustomersError('');
    const res = await adminFetchRegisteredCustomers();
    setCustomersLoading(false);
    if (!res.ok) {
      setCustomersError(res.error || 'Failed to load registered customer accounts.');
      return;
    }
    setAdminCustomers(res.customers);
    setAdminCustomersLoaded(true);
    if (res.error) {
      setCustomersError(res.error);
    }
  };

  const loadAdminCoupons = async () => {
    setCouponsLoading(true);
    setCouponsError('');
    const res = await adminFetchCoupons();
    setCouponsLoading(false);
    if (!res.ok) {
      setCouponsError(res.error || 'Failed to load cashback coupons.');
      return;
    }
    setCoupons(res.coupons);
    setRedemptions(res.redemptions);
  };

  const loadAdminMessages = async () => {
    setMessagesLoading(true);
    setMessagesError('');
    const res = await adminFetchCustomerMessages();
    setMessagesLoading(false);
    if (!res.ok) {
      setMessagesError(res.error || 'Failed to load customer inbox messages.');
      return;
    }
    setAdminMessages(res.messages);
  };

  const loadAdminReviewsWorkspace = async () => {
    setReviewsWorkspaceLoading(true);
    setReviewsWorkspaceError('');
    const res = await adminFetchReviewsWorkspace();
    setReviewsWorkspaceLoading(false);
    if (!res.ok) {
      setReviewsWorkspaceError(res.error || 'Failed to load reviews workspace.');
      return;
    }
    setAdminReviews(res.reviews);
    setAdminReviewSettings(res.settings);
    setAdminReviewUnlocks(res.unlocks);
    setReviewsWorkspaceLoaded(true);
  };

  const loadAdminSupportRequests = async () => {
    setSupportRequestsLoading(true);
    setSupportRequestsError('');
    const res = await adminFetchSupportRequests();
    setSupportRequestsLoading(false);
    if (!res.ok) {
      setSupportRequestsError(res.error || 'Failed to load support inbox.');
      return;
    }
    setSupportRequestsList(res.requests);
    setSupportRequestsLoaded(true);
    setSupportReplyDrafts((prev) => {
      const next = { ...prev };
      for (const req of res.requests) {
        if (next[req.id] === undefined) {
          next[req.id] = req.adminReply || '';
        }
      }
      return next;
    });
  };

  // Refresh admin verification whenever the drawer opens
  useEffect(() => {
    if (open && supabaseReady) {
      void onRefreshAdminAuth();
    }
  }, [open, supabaseReady, onRefreshAdminAuth]);

  // Fetch all Supabase orders, audit logs, customers, coupons, messages, reviews & support inbox whenever verified admin opens drawer
  useEffect(() => {
    if (open && unlocked) {
      void loadAdminOrders();
      void loadAdminCustomers();
      void loadAdminCoupons();
      void loadAdminMessages();
      void loadAdminReviewsWorkspace();
      void loadAdminSupportRequests();
    }
  }, [open, unlocked]);

  const effectiveOrders = adminOrdersLoaded ? adminOrders : orders;
  const effectiveCustomers = adminCustomersLoaded ? adminCustomers : registeredUsers;

  // Product Editor state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [priceInrInput, setPriceInrInput] = useState<string>('499');
  const [targetPriceInrInput, setTargetPriceInrInput] = useState<string>('499');
  const [discountInput, setDiscountInput] = useState<string>('0');
  const editingIdRef = useRef<string | null>(null);
  const [highlightsText, setHighlightsText] = useState('');
  const [whatsIncludedText, setWhatsIncludedText] = useState('');
  const [tocText, setTocText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [specsDraft, setSpecsDraft] = useState<ProductSpecification[]>([]);
  const [customSectionsDraft, setCustomSectionsDraft] = useState<ProductCustomSection[]>([]);
  const [additionalImagesDraft, setAdditionalImagesDraft] = useState<string[]>([]);
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [chaptersDraft, setChaptersDraft] = useState<ProductChapterItem[]>([]);
  const [chaptersVisibleBeforePurchaseInput, setChaptersVisibleBeforePurchaseInput] = useState('2');
  const [chaptersLoadedFromServer, setChaptersLoadedFromServer] = useState(false);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [displayReviewCountInput, setDisplayReviewCountInput] = useState('');
  const [visibleReviewCountInput, setVisibleReviewCountInput] = useState('');
  const [displayRatingInput, setDisplayRatingInput] = useState('');
  const [existingBinaryOnServer, setExistingBinaryOnServer] = useState(false);
  const [pendingDeliverableFile, setPendingDeliverableFile] = useState<File | null>(null);
  const [clearDigitalFile, setClearDigitalFile] = useState(false);
  const [deliverableLoading, setDeliverableLoading] = useState(false);
  const [imageOptimizing, setImageOptimizing] = useState(false);
  const [productEditorError, setProductEditorError] = useState('');
  const [productSavedNotice, setProductSavedNotice] = useState('');

  // Site Content local state
  const [contentDraft, setContentDraft] = useState<SiteContent>(siteContent);
  const [contentSaved, setContentSaved] = useState(false);

  // Insights & Live Counter draft state
  const [insightsDraft, setInsightsDraft] = useState<HomepageInsightsConfig>(insights);
  const [insightsSaved, setInsightsSaved] = useState(false);
  const [onlineVisitorsDraft, setOnlineVisitorsDraft] = useState(() =>
    normalizeOnlineVisitorsConfig(siteContent.onlineVisitors),
  );
  const [purchasedTodayAutoDraft, setPurchasedTodayAutoDraft] = useState(() => ({
    ...DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
    ...(siteContent.purchasedTodayAuto || {}),
  }));

  useEffect(() => {
    setContentDraft(siteContent);
    setOnlineVisitorsDraft(normalizeOnlineVisitorsConfig(siteContent.onlineVisitors));
    setPurchasedTodayAutoDraft({
      ...DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
      ...(siteContent.purchasedTodayAuto || {}),
    });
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

  // Sync per-product review visibility setting inputs whenever filter or server settings change
  useEffect(() => {
    if (reviewFilterProd === 'ALL') return;
    const serverSetting = adminReviewSettings.find((s) => s.productId === reviewFilterProd);
    const prod = products.find((p) => p.id === reviewFilterProd);
    const vis =
      serverSetting?.visibleReviewCount !== undefined
        ? serverSetting.visibleReviewCount
        : prod?.visibleReviewCount ?? null;
    const dispTotal =
      serverSetting?.displayReviewCount !== undefined
        ? serverSetting.displayReviewCount
        : prod?.displayReviewCount ?? null;
    const dispRating =
      serverSetting?.displayRating !== undefined
        ? serverSetting.displayRating
        : prod?.displayRating ?? null;
    setSettingsVisibleCountDraft(vis !== null && vis !== undefined ? String(vis) : '');
    setSettingsDisplayTotalDraft(
      dispTotal !== null && dispTotal !== undefined ? String(dispTotal) : '',
    );
    setSettingsDisplayRatingDraft(
      dispRating !== null && dispRating !== undefined ? String(dispRating) : '',
    );
  }, [reviewFilterProd, adminReviewSettings, products]);

  // Analytics calculations (only verified Paid / Fulfilled orders count toward revenue)
  const stats = useMemo(() => {
    let revenueInr = 0;
    let unitsSold = 0;
    const categoryRevInr: Record<string, number> = {};

    for (const order of effectiveOrders) {
      if (order.status !== 'Paid' && order.status !== 'Fulfilled') continue;
      const orderInr =
        typeof order.finalAmountInr === 'number'
          ? order.finalAmountInr
          : order.items.reduce((sum, it) => sum + Math.round((it.unitPriceUsd * 85) / 10) * 10 * it.quantity, 0);
      revenueInr += orderInr;
      for (const item of order.items) {
        const lineInr =
          typeof item.lineTotalInr === 'number'
            ? item.lineTotalInr
            : Math.round((item.unitPriceUsd * 85) / 10) * 10 * item.quantity;
        unitsSold += item.quantity;
        const prod = products.find((p) => p.id === item.productId);
        const cat = prod?.category || 'OTHER';
        categoryRevInr[cat] = (categoryRevInr[cat] || 0) + lineInr;
      }
    }

    const openTickets = supportRequestsLoaded
      ? supportRequestsList.filter((t) => t.status !== 'resolved').length
      : supportTickets.filter((t) => !t.resolved).length;
    const visibleCount = products.filter((p) => p.visible !== false).length;

    return {
      revenueInr,
      unitsSold,
      paidOrders: effectiveOrders.filter((o) => o.status === 'Paid' || o.status === 'Fulfilled').length,
      pendingOrders: effectiveOrders.filter((o) => o.status === 'Pending').length,
      openTickets,
      visibleCount,
      categoryRevInr,
    };
  }, [effectiveOrders, products, supportTickets, supportRequestsList, supportRequestsLoaded]);

  const filteredAdminOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return effectiveOrders.filter((order) => {
      if (orderStatusFilter !== 'ALL' && order.status !== orderStatusFilter) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerEmail.toLowerCase().includes(q) ||
        (order.transactionReference || '').toLowerCase().includes(q) ||
        order.items.some((i) => i.title.toLowerCase().includes(q))
      );
    });
  }, [effectiveOrders, orderSearch, orderStatusFilter]);

  const handleAdminDecision = async (orderId: string, action: 'confirm' | 'reject') => {
    if (action === 'confirm' && !orderVerifiedChecks[orderId]) {
      setOrdersError(
        'Please confirm that you independently verified this payment in ToroPay records before unlocking.',
      );
      return;
    }
    setOrdersError('');
    setOrderDecisionBusyId(orderId);
    const res = await adminDecideOrderPayment({
      orderId,
      action,
      transactionReference: orderTxRefs[orderId]?.trim() || undefined,
      note: orderNotes[orderId]?.trim() || undefined,
    });
    setOrderDecisionBusyId(null);
    if (!res.ok) {
      setOrdersError(res.error || `Failed to ${action} order payment.`);
      return;
    }
    setOrderVerifiedChecks((prev) => ({ ...prev, [orderId]: false }));
    await loadAdminOrders();
    await onAdminOrdersUpdated?.();
  };

  const handleSaveCashbackStatus = async (orderId: string) => {
    setOrdersError('');
    setCashbackBusyOrderId(orderId);
    const res = await adminUpdateOrderCashbackStatus({
      orderId,
      cashbackStatus: cashbackStatuses[orderId] || 'pending',
      payoutReference: cashbackRefs[orderId]?.trim() || undefined,
      adminNote: cashbackNotes[orderId]?.trim() || undefined,
    });
    setCashbackBusyOrderId(null);
    if (!res.ok) {
      setOrdersError(res.error || 'Failed to update test cashback status.');
      return;
    }
    await loadAdminOrders();
    await onAdminOrdersUpdated?.();
  };

  const resetCouponForm = () => {
    setEditingCouponId(null);
    setCouponCodeInput('');
    setCouponPercentInput('10');
    setCouponMaxRedemptionsInput('100');
    setCouponMinInrInput('0');
    setCouponExpiresAtInput('');
    setCouponOnePerCustomer(true);
    setCouponEnabled(true);
    setCouponDescInput('');
  };

  const handleSaveCouponSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCouponsError('');
    setCouponNotice('');
    const code = couponCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (code.length < 3) {
      setCouponsError('Coupon code must be at least 3 alphanumeric characters.');
      return;
    }
    const pct = normalizeDiscountPercent(Number(couponPercentInput));
    if (pct <= 0 || pct > 100) {
      setCouponsError('Cashback percentage must be greater than 0 and up to 100%.');
      return;
    }
    const maxRed = couponMaxRedemptionsInput.trim()
      ? Math.min(1000000, Math.max(1, Math.round(Number(couponMaxRedemptionsInput) || 0)))
      : 1000000;
    const minInr = Math.max(0, Math.round(Number(couponMinInrInput) || 0));
    const expiresAtIso = couponExpiresAtInput.trim()
      ? new Date(couponExpiresAtInput).toISOString()
      : null;

    setCouponBusy(true);
    const res = await adminUpsertCoupon({
      couponId: editingCouponId || undefined,
      code,
      cashbackPercent: pct,
      enabled: couponEnabled,
      maxRedemptions: maxRed,
      onePerCustomer: couponOnePerCustomer,
      minPurchaseInr: minInr,
      expiresAt: expiresAtIso,
      description: couponDescInput.trim(),
    });
    setCouponBusy(false);
    if (!res.ok) {
      setCouponsError(res.error || 'Failed to save cashback coupon.');
      return;
    }
    resetCouponForm();
    setCouponNotice(`Coupon ${res.coupon?.code || code} saved to Supabase.`);
    window.setTimeout(() => setCouponNotice(''), 3500);
    await loadAdminCoupons();
  };

  const handleSendMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessagesError('');
    setMessageNotice('');
    if (!selectedRecipientUserId) {
      setMessagesError('Please select a verified customer recipient.');
      return;
    }
    if (!msgSubject.trim() || !msgBody.trim()) {
      setMessagesError('Subject and message body are required.');
      return;
    }
    setMessageBusy(true);
    const res = await adminSendCustomerMessage({
      recipientUserId: selectedRecipientUserId,
      subject: msgSubject.trim(),
      body: msgBody.trim(),
    });
    setMessageBusy(false);
    if (!res.ok) {
      setMessagesError(res.error || 'Failed to send inbox message.');
      return;
    }
    setMsgSubject('');
    setMsgBody('');
    setMessageNotice('Private message delivered to customer Inbox.');
    window.setTimeout(() => setMessageNotice(''), 3500);
    await loadAdminMessages();
  };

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
    const draft: Product = product ? { ...product } : createBlankProduct();
    const initialBaseInr = getBasePriceInr(draft);
    const initialEffInr = getEffectivePriceInr(draft);
    const initialDisc = normalizeDiscountPercent(
      draft.discountPercent !== undefined
        ? draft.discountPercent
        : computeDiscountPercentFromPrices(initialBaseInr, initialEffInr),
    );
    editingIdRef.current = draft.id;
    setEditingProduct({
      ...draft,
      priceInr: initialBaseInr,
      targetPriceInr: initialEffInr,
      discountPercent: initialDisc,
    });
    setPriceInrInput(String(initialBaseInr));
    setTargetPriceInrInput(String(initialEffInr));
    setDiscountInput(String(initialDisc));
    setDisplayReviewCountInput(
      draft.displayReviewCount !== undefined ? String(draft.displayReviewCount) : '',
    );
    setVisibleReviewCountInput(
      draft.visibleReviewCount !== undefined ? String(draft.visibleReviewCount) : '',
    );
    setDisplayRatingInput(
      draft.displayRating !== undefined ? String(draft.displayRating) : '',
    );
    setHighlightsText((draft.highlights || []).join('\n'));
    setWhatsIncludedText((draft.whatsIncluded || []).join('\n'));
    setTocText((draft.tableOfContents || []).join('\n'));
    setTagsText((draft.tags || []).join(', '));
    setSpecsDraft(
      (draft.specifications || []).map((s) => ({
        label: s.label || '',
        value: s.value || '',
      })),
    );
    setCustomSectionsDraft(
      (draft.customSections || []).map((sec) => ({
        id: sec.id || `sec-${Math.random().toString(36).slice(2, 7)}`,
        heading: sec.heading || '',
        content: sec.content || '',
      })),
    );
    setAdditionalImagesDraft([...(draft.additionalImages || [])]);
    setNewGalleryUrl('');
    setChaptersDraft([]);
    setChaptersVisibleBeforePurchaseInput('2');
    setChaptersLoadedFromServer(false);
    setExistingBinaryOnServer(false);
    setPendingDeliverableFile(null);
    setClearDigitalFile(false);
    setProductEditorError('');

    if (product) {
      setDeliverableLoading(true);
      void adminFetchDeliverableMeta(product.id).then((meta) => {
        if (editingIdRef.current !== draft.id) return;
        setDeliverableLoading(false);
        if (meta.ok) {
          setExistingBinaryOnServer(Boolean(meta.hasBinary));
          setEditingProduct((prev) =>
            prev && prev.id === draft.id
              ? {
                  ...prev,
                  digitalFileName: meta.fileName || prev.digitalFileName,
                  deliverableExternalUrl: meta.externalUrl || prev.deliverableExternalUrl || '',
                }
              : prev,
          );
        }
      });

      setChaptersLoading(true);
      void fetchProductChapters(product.id).then((chapRes) => {
        if (editingIdRef.current !== draft.id) return;
        setChaptersLoading(false);
        if (chapRes.ok) {
          setChaptersDraft(chapRes.chapters);
          setChaptersVisibleBeforePurchaseInput(String(chapRes.visibleBeforePurchase ?? 2));
          setChaptersLoadedFromServer(chapRes.hasChapterConfig);
          if (chapRes.hasChapterConfig || chapRes.chapters.length > 0) {
            setTocText(chapRes.chapters.map((c) => c.title).join('\n'));
          }
        }
      });
    } else {
      setDeliverableLoading(false);
      setChaptersLoading(false);
    }
  };

  useEffect(() => {
    if (open && unlocked && initialEditProduct) {
      setActiveTab('PRODUCTS');
      openEditorFor(initialEditProduct);
      onClearInitialEditProduct?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, unlocked, initialEditProduct]);

  const handleCoverImageUpload = async (file: File | undefined) => {
    if (!file || !editingProduct) return;
    setImageOptimizing(true);
    setProductEditorError('');
    try {
      const webpDataUrl = await compressImageToWebpDataUrl(file, 1400, 0.85);
      const imgCheck = validateSafeImageUrl(webpDataUrl);
      if (webpDataUrl && imgCheck.valid) {
        setEditingProduct((prev) =>
          prev ? { ...prev, coverImageUrl: imgCheck.normalized } : prev,
        );
      } else {
        setProductEditorError(
          imgCheck.error || 'Unable to process uploaded front cover image.',
        );
      }
    } finally {
      setImageOptimizing(false);
    }
  };

  const handleSpineImageUpload = async (file: File | undefined) => {
    if (!file || !editingProduct) return;
    setImageOptimizing(true);
    setProductEditorError('');
    try {
      const webpDataUrl = await compressImageToWebpDataUrl(file, 1400, 0.88);
      const imgCheck = validateSafeImageUrl(webpDataUrl);
      if (webpDataUrl && imgCheck.valid) {
        setEditingProduct((prev) =>
          prev ? { ...prev, spineImageUrl: imgCheck.normalized } : prev,
        );
      } else {
        setProductEditorError(
          imgCheck.error || 'Unable to process uploaded book spine cover image.',
        );
      }
    } finally {
      setImageOptimizing(false);
    }
  };

  const handleAdditionalImageUpload = async (file: File | undefined) => {
    if (!file || !editingProduct) return;
    setImageOptimizing(true);
    setProductEditorError('');
    try {
      const webpDataUrl = await compressImageToWebpDataUrl(file, 1200, 0.82);
      if (webpDataUrl) {
        setAdditionalImagesDraft((prev) => [...prev, webpDataUrl]);
      } else {
        setProductEditorError('Unable to process uploaded gallery image.');
      }
    } finally {
      setImageOptimizing(false);
    }
  };

  const handleDigitalFileUpload = (file: File | undefined) => {
    if (!file || !editingProduct) return;
    const validation = validateDeliverableFile(file);
    if (!validation.valid) {
      setProductEditorError(validation.error || 'Invalid deliverable file.');
      return;
    }
    setProductEditorError('');
    setClearDigitalFile(false);
    setPendingDeliverableFile(file);
    setEditingProduct((prev) =>
      prev
        ? {
            ...prev,
            digitalFileName: file.name,
            digitalFileDataUrl: undefined,
            fileSize: formatFileSizeLabel(file.size),
          }
        : prev,
    );
  };

  const buildFinalizedDraftProduct = (): {
    product?: Product;
    error?: string;
  } => {
    if (!editingProduct) return { error: 'No product selected.' };
    if (!editingProduct.title.trim()) {
      return { error: 'Product title is required.' };
    }

    const parsedInr = Number(priceInrInput);
    if (!priceInrInput.trim() || !Number.isFinite(parsedInr) || parsedInr < 1) {
      return {
        error: 'Base Price (INR) must be at least ₹1 (for example, 49).',
      };
    }
    const finalBaseInr = Math.round(parsedInr);
    const parsedTarget = Number(targetPriceInrInput);
    const hasTargetInput = targetPriceInrInput.trim() !== '' && Number.isFinite(parsedTarget);
    if (hasTargetInput && (parsedTarget < 1 || parsedTarget > finalBaseInr)) {
      return {
        error: `Target Selling Price must be between ₹1 and Base Price (₹${finalBaseInr}).`,
      };
    }
    const finalDiscount = hasTargetInput
      ? normalizeDiscountPercent(
          computeDiscountPercentFromPrices(finalBaseInr, Math.round(parsedTarget)),
        )
      : normalizeDiscountPercent(discountInput);
    const finalTargetInr = hasTargetInput
      ? Math.round(parsedTarget)
      : computeTargetPriceFromDiscount(finalBaseInr, finalDiscount);

    let parsedDisplayReviewCount: number | undefined;
    if (displayReviewCountInput.trim() !== '') {
      const n = Math.round(Number(displayReviewCountInput));
      if (!Number.isFinite(n) || n < 0) {
        return { error: 'Display Total Reviews must be 0 or greater.' };
      }
      parsedDisplayReviewCount = n;
    }

    let parsedVisibleReviewCount: number | undefined;
    if (visibleReviewCountInput.trim() !== '') {
      const n = Math.round(Number(visibleReviewCountInput));
      if (!Number.isFinite(n) || n < 0) {
        return { error: 'Visible Storefront Reviews Limit must be 0 or greater.' };
      }
      parsedVisibleReviewCount = n;
    }

    let parsedDisplayRating: number | undefined;
    if (displayRatingInput.trim() !== '') {
      const n = Math.round(Number(displayRatingInput) * 10) / 10;
      if (!Number.isFinite(n) || n < 1 || n > 5) {
        return { error: 'Display Rating Override must be between 1.0 and 5.0.' };
      }
      parsedDisplayRating = n;
    }

    const toroValidation = validateToroPayPaymentLink(editingProduct.toropayPaymentLink);
    if (!toroValidation.valid) {
      return {
        error: `ToroPay Fixed Payment Link error: ${toroValidation.error || 'Invalid URL'}`,
      };
    }

    const extDeliverableValidation = validateSafeHttpsUrl(
      editingProduct.deliverableExternalUrl,
    );
    if (!extDeliverableValidation.valid) {
      return {
        error: `External Deliverable URL error: ${extDeliverableValidation.error || 'Invalid URL'}`,
      };
    }

    const coverImgValidation = validateSafeImageUrl(editingProduct.coverImageUrl);
    if (!coverImgValidation.valid) {
      return {
        error: `Front Cover Image URL error: ${coverImgValidation.error || 'Invalid image URL'}`,
      };
    }

    const spineImgValidation = validateSafeImageUrl(editingProduct.spineImageUrl);
    if (!spineImgValidation.valid) {
      return {
        error: `Book Spine Cover URL error: ${spineImgValidation.error || 'Invalid image URL'}`,
      };
    }

    const coverBgValidation = validateHexColor(editingProduct.coverBgColor);
    if (!coverBgValidation.valid) {
      return {
        error: coverBgValidation.error || 'Invalid cover background color.',
      };
    }

    const cleanHighlights = highlightsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const cleanIncluded = whatsIncludedText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const cleanToc = tocText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const cleanTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const cleanSpecs = specsDraft
      .map((s) => ({ label: s.label.trim(), value: s.value.trim() }))
      .filter((s) => s.label && s.value);
    const cleanCustomSections = customSectionsDraft
      .map((sec) => ({
        id: sec.id || `sec-${Date.now().toString(36)}`,
        heading: sec.heading.trim(),
        content: sec.content.trim(),
      }))
      .filter((sec) => sec.heading || sec.content);
    const cleanAdditionalImages: string[] = [];
    for (const rawImg of additionalImagesDraft) {
      const trimmedImg = rawImg.trim();
      if (!trimmedImg) continue;
      const imgCheck = validateSafeImageUrl(trimmedImg);
      if (!imgCheck.valid) {
        return {
          error: `Gallery Image URL error: ${imgCheck.error || 'Invalid gallery URL'}`,
        };
      }
      if (imgCheck.normalized) cleanAdditionalImages.push(imgCheck.normalized);
    }

    const optStr = (val?: string) => {
      const t = (val || '').trim();
      return t.length > 0 ? t : undefined;
    };

    const finalized: Product = {
      ...editingProduct,
      title: editingProduct.title.trim(),
      editionLine:
        editingProduct.editionLine.trim() ||
        optStr(editingProduct.author) ||
        optStr(editingProduct.subtitle) ||
        'Edition · Digital Release',
      subtitle: optStr(editingProduct.subtitle),
      author: optStr(editingProduct.author),
      subcategory: optStr(editingProduct.subcategory),
      categoryLabel:
        editingProduct.category === 'PREMIUM'
          ? 'Premium'
          : getCategoryLabel(editingProduct.category),
      shortFormat: editingProduct.shortFormat.trim() || 'Digital',
      formatInfo: optStr(editingProduct.formatInfo),
      language: optStr(editingProduct.language),
      priceInr: finalBaseInr,
      targetPriceInr: finalTargetInr,
      priceUsd: Math.max(1, Math.round(finalBaseInr / 85)),
      discountPercent: finalDiscount,
      originalPriceLabel: optStr(editingProduct.originalPriceLabel),
      displayReviewCount: parsedDisplayReviewCount,
      visibleReviewCount: parsedVisibleReviewCount,
      displayRating: parsedDisplayRating,
      version: editingProduct.version.trim() || 'v1.0',
      fileSize: editingProduct.fileSize.trim() || 'Digital Archive',
      pagesOrSpecs: editingProduct.pagesOrSpecs.trim() || 'Digital Bundle',
      shortDescription: optStr(editingProduct.shortDescription),
      synopsis:
        editingProduct.synopsis.trim() ||
        optStr(editingProduct.shortDescription) ||
        'Curated digital edition from AuraX.',
      fullDescription: optStr(editingProduct.fullDescription),
      detailsOverview: optStr(editingProduct.detailsOverview),
      includes:
        editingProduct.includes.trim() ||
        'DRM-free download archive & commercial license key',
      whatsIncluded: cleanIncluded.length > 0 ? cleanIncluded : undefined,
      tableOfContents:
        !supabaseReady && cleanToc.length > 0 ? cleanToc : undefined,
      specifications: cleanSpecs.length > 0 ? cleanSpecs : undefined,
      highlights:
        cleanHighlights.length > 0
          ? cleanHighlights
          : ['Instant DRM-free download', 'Commercial project rights included'],
      tags: cleanTags.length > 0 ? cleanTags : undefined,
      customSections: cleanCustomSections.length > 0 ? cleanCustomSections : undefined,
      coverImageUrl: coverImgValidation.normalized || undefined,
      spineImageUrl: spineImgValidation.normalized || undefined,
      coverBgColor: coverBgValidation.normalized || undefined,
      additionalImages: cleanAdditionalImages.length > 0 ? cleanAdditionalImages : undefined,
      toropayPaymentLink: toroValidation.normalized || undefined,
      deliverableNote: optStr(editingProduct.deliverableNote),
      deliverableExternalUrl: extDeliverableValidation.normalized || undefined,
    };

    return { product: finalized };
  };

  const handleProductFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cmsSaving || imageOptimizing) return;
    setActionError('');
    setProductEditorError('');

    const built = buildFinalizedDraftProduct();
    if (!built.product) {
      setProductEditorError(built.error || 'Please review product fields.');
      return;
    }

    setCmsSaving(true);
    const res = await onSaveProduct(built.product, {
      clearDigitalFile,
      deliverableFile: pendingDeliverableFile,
    });
    if (!res.ok) {
      setCmsSaving(false);
      setActionError(res.error || 'Failed to save product to Supabase.');
      setProductEditorError(res.error || 'Failed to save product to Supabase.');
      return;
    }

    const cleanToc = tocText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (supabaseReady && (cleanToc.length > 0 || chaptersLoadedFromServer)) {
      const usedIndices = new Set<number>();
      const mergedChapters: ProductChapterItem[] = cleanToc.map((title, idx) => {
        let matchIdx = chaptersDraft.findIndex(
          (c, ci) =>
            !usedIndices.has(ci) &&
            c.title.trim().toLowerCase() === title.toLowerCase(),
        );
        if (matchIdx < 0 && idx < chaptersDraft.length && !usedIndices.has(idx)) {
          matchIdx = idx;
        }
        const existing = matchIdx >= 0 ? chaptersDraft[matchIdx] : undefined;
        if (matchIdx >= 0) usedIndices.add(matchIdx);
        return {
          id: existing?.id || `chap-${idx + 1}`,
          title,
          description: (existing?.description || '').trim(),
          sortOrder: idx,
          fileName: existing?.clearFile ? null : (existing?.fileName ?? undefined),
          mimeType: existing?.clearFile ? null : (existing?.mimeType ?? undefined),
          fileSizeBytes: existing?.clearFile ? null : (existing?.fileSizeBytes ?? undefined),
          storageBucket: existing?.clearFile ? null : (existing?.storageBucket ?? undefined),
          storagePath: existing?.clearFile ? null : (existing?.storagePath ?? undefined),
          externalUrl: existing?.externalUrl ?? undefined,
          clearFile: Boolean(existing?.clearFile),
        };
      });
      const parsedVisible =
        chaptersVisibleBeforePurchaseInput.trim() === ''
          ? 2
          : Math.max(0, Math.round(Number(chaptersVisibleBeforePurchaseInput)));
      const visibleLimit = Number.isFinite(parsedVisible) ? parsedVisible : 2;
      const chapRes = await adminUpsertProductChapters({
        productId: built.product.id,
        chapters: mergedChapters,
        visibleBeforePurchase: visibleLimit,
      });
      if (!chapRes.ok) {
        setCmsSaving(false);
        const chapErr =
          chapRes.error ||
          'Product metadata saved, but protected chapters failed to save to Supabase.';
        setActionError(chapErr);
        setProductEditorError(chapErr);
        return;
      }
    }

    setCmsSaving(false);
    editingIdRef.current = null;
    setPendingDeliverableFile(null);
    setEditingProduct(null);
    setProductSavedNotice(`"${built.product.title}" synced live to Supabase.`);
    window.setTimeout(() => setProductSavedNotice(''), 3500);
  };

  const handlePreviewDraft = () => {
    setProductEditorError('');
    const built = buildFinalizedDraftProduct();
    if (!built.product) {
      setProductEditorError(built.error || 'Please enter a valid title before previewing.');
      return;
    }
    onPreviewProduct?.(built.product);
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

  const [insightsError, setInsightsError] = useState('');

  const handleSaveInsights = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    setInsightsError('');
    setCmsSaving(true);
    const res = await onUpdateInsights(insightsDraft);
    if (!res.ok) {
      setCmsSaving(false);
      const errMsg = res.error || 'Failed to publish homepage insights to Supabase.';
      setInsightsError(errMsg);
      setActionError(errMsg);
      return;
    }

    const nextVisitors = normalizeOnlineVisitorsConfig({
      ...onlineVisitorsDraft,
      labelTemplate:
        onlineVisitorsDraft.labelTemplate.trim() || DEFAULT_ONLINE_VISITORS_CONFIG.labelTemplate,
    });
    const nextPurchasedAuto = {
      ...purchasedTodayAutoDraft,
      initialCount: Math.max(0, Math.round(Number(purchasedTodayAutoDraft.initialCount) || 0)),
      updateIntervalSeconds: Math.max(
        15,
        Math.round(Number(purchasedTodayAutoDraft.updateIntervalSeconds) || 45),
      ),
      timezone: purchasedTodayAutoDraft.timezone.trim() || 'Asia/Kolkata',
    };

    const contentRes = await onUpdateSiteContent({
      ...contentDraft,
      onlineVisitors: nextVisitors,
      purchasedTodayAuto: nextPurchasedAuto,
    });
    if (!contentRes.ok) {
      setCmsSaving(false);
      const errMsg = contentRes.error || 'Insights saved, but announcement banner settings failed to publish.';
      setInsightsError(errMsg);
      setActionError(errMsg);
      return;
    }

    const [visitorsSyncRes, purchasedSyncRes] = await Promise.all([
      adminSyncLiveCounter({
        counterKey: 'online_visitors',
        currentValue: nextVisitors.startCount,
        baselineValue: nextVisitors.startCount,
        minValue: nextVisitors.minCount,
        maxValue: nextVisitors.maxCount,
        movementMode: nextVisitors.movementMode,
        updateIntervalSeconds: nextVisitors.updateIntervalSeconds,
        enabled: nextVisitors.enabled,
      }),
      adminSyncLiveCounter({
        counterKey: 'purchased_today',
        currentValue: insightsDraft.purchasedTodayCount,
        baselineValue: nextPurchasedAuto.initialCount,
        updateIntervalSeconds: nextPurchasedAuto.updateIntervalSeconds,
        enabled: nextPurchasedAuto.enabled,
        timezone: nextPurchasedAuto.timezone,
      }),
    ]);

    setCmsSaving(false);
    if (!visitorsSyncRes.ok || !purchasedSyncRes.ok) {
      const errMsg =
        visitorsSyncRes.error ||
        purchasedSyncRes.error ||
        'Banner copy saved, but live counter database sync failed.';
      setInsightsError(errMsg);
      setActionError(errMsg);
      return;
    }
    setInsightsSaved(true);
    window.setTimeout(() => setInsightsSaved(false), 3500);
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
    setRevProdId(
      reviewFilterProd !== 'ALL' ? reviewFilterProd : products[0]?.id || '',
    );
    setRevAuthor('');
    setRevRating(5);
    setRevComment('');
    setRevCreatedAt(new Date().toISOString().slice(0, 10));
  };

  const handleSaveReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProductId = revProdId || (reviewFilterProd !== 'ALL' ? reviewFilterProd : products[0]?.id) || '';
    if (!targetProductId || !revComment.trim()) return;
    setActionError('');
    setReviewsWorkspaceError('');
    setCmsSaving(true);

    const parsedDateIso = revCreatedAt.trim()
      ? new Date(`${revCreatedAt.trim()}T12:00:00.000Z`).toISOString()
      : new Date().toISOString();

    if (supabaseReady) {
      const res = await adminSaveManagedReview({
        reviewId: editingReviewId || undefined,
        productId: targetProductId,
        author: revAuthor.trim() || 'AuraX Reader',
        rating: Math.min(5, Math.max(1, Number(revRating) || 5)),
        comment: revComment.trim(),
        createdAt: parsedDateIso,
      });
      setCmsSaving(false);
      if (!res.ok) {
        setReviewsWorkspaceError(res.error || 'Failed to save review to Supabase.');
        return;
      }
      const wasEditing = Boolean(editingReviewId);
      resetReviewForm();
      setRevSavedNotice(wasEditing ? 'Review updated in Supabase.' : 'Review added in Supabase.');
      window.setTimeout(() => setRevSavedNotice(''), 3000);
      await loadAdminReviewsWorkspace();
      onReviewsChanged?.();
      return;
    }

    const res = await onSaveReview({
      id: editingReviewId || `rev-${Date.now().toString(36)}`,
      productId: targetProductId,
      author: revAuthor.trim() || 'AuraX Reader',
      rating: Math.min(5, Math.max(1, Number(revRating) || 5)),
      comment: revComment.trim(),
      createdAt: parsedDateIso,
    });
    setCmsSaving(false);
    if (!res.ok) {
      setActionError(res.error || 'Failed to save review.');
      return;
    }
    const wasEditing = Boolean(editingReviewId);
    resetReviewForm();
    setRevSavedNotice(wasEditing ? 'Review updated.' : 'Review published.');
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
                { id: 'CONSULTANCY', label: '1:1 Consultancy', icon: UserCheck },
                { id: 'INSIGHTS', label: 'Insights & Live Counters', icon: Sparkles },
                { id: 'REVIEWS', label: `Reviews (${reviewsWorkspaceLoaded ? adminReviews.length : reviews.length})`, icon: Star },
                { id: 'ORDERS', label: `Orders (${effectiveOrders.length})`, icon: ShoppingBag },
                { id: 'COUPONS', label: `Coupons (${coupons.length})`, icon: Tag },
                { id: 'MESSAGES', label: `Messages (${adminMessages.length})`, icon: Mail },
                { id: 'USERS', label: `Users & Wishlist`, icon: Users },
                { id: 'DATA_MGMT', label: 'Data Management', icon: Database },
                { id: 'CONTENT', label: 'CMS, AI & Compliance', icon: Pencil },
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
                    <div className="lbl text-[var(--muted)] mb-1">Verified Revenue</div>
                    <div className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {formatInrAmount(stats.revenueInr)}
                    </div>
                  </div>
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Paid Orders</div>
                    <div className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {stats.paidOrders} ({stats.unitsSold} units)
                    </div>
                  </div>
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Pending Verification</div>
                    <div className="font-serif-editorial text-3xl text-[var(--cobalt)] tabular-nums">
                      {stats.pendingOrders}
                    </div>
                  </div>
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    <div className="lbl text-[var(--muted)] mb-1">Catalog / Open Support</div>
                    <div className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {stats.visibleCount} · <span className="text-[var(--vermilion)]">{stats.openTickets}</span>
                    </div>
                  </div>
                </div>

                <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3">
                  <div className="lbl text-[var(--cobalt)]">Revenue by Category</div>
                  {Object.keys(stats.categoryRevInr).length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)] m-0">
                      No verified Paid orders yet. Confirmed purchases will populate live INR revenue breakdowns here.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {Object.entries(stats.categoryRevInr).map(([cat, amtInr]) => {
                        const pct = stats.revenueInr > 0 ? Math.round((amtInr / stats.revenueInr) * 100) : 0;
                        return (
                          <div key={cat} className="space-y-1">
                            <div className="flex justify-between text-[12.5px]">
                              <span className="lbl">{cat}</span>
                              <span className="tabular-nums">
                                {formatInrAmount(amtInr)} ({pct}%)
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

                <AdminAnalyticsPanel products={products} />
              </div>
            )}

            {activeTab === 'CONSULTANCY' && (
              <AdminConsultancyPanel
                siteContent={siteContent}
                onUpdateSiteContent={onUpdateSiteContent}
              />
            )}

            {activeTab === 'DATA_MGMT' && (
              <AdminDataManagementPanel
                customers={effectiveCustomers}
                orders={effectiveOrders}
                messages={adminMessages}
                supportRequests={supportRequestsList}
                currentAdminEmail={adminAuth.email}
                onReloadCustomers={loadAdminCustomers}
                onReloadOrders={loadAdminOrders}
                onReloadMessages={loadAdminMessages}
                onReloadSupportRequests={loadAdminSupportRequests}
                onAdminOrdersUpdated={onAdminOrdersUpdated}
              />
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
                  (() => {
                    const toroCheck = validateToroPayPaymentLink(editingProduct.toropayPaymentLink);
                    const extDeliverableCheck = validateSafeHttpsUrl(
                      editingProduct.deliverableExternalUrl,
                    );
                    const draftInrVal = Math.max(0, Math.round(Number(priceInrInput) || 0));
                    const draftDiscVal = normalizeDiscountPercent(Number(discountInput) || 0);
                    const draftTargetVal =
                      targetPriceInrInput.trim() !== '' &&
                      Number.isFinite(Number(targetPriceInrInput)) &&
                      Number(targetPriceInrInput) >= 1
                        ? Math.round(Number(targetPriceInrInput))
                        : draftInrVal > 0
                          ? computeTargetPriceFromDiscount(draftInrVal, draftDiscVal)
                          : 0;
                    const previewServerInr = draftTargetVal;
                    const isExistingProduct = products.some((p) => p.id === editingProduct.id);
                    const isPublished = editingProduct.visible !== false;

                    return (
                      <form
                        onSubmit={handleProductFormSubmit}
                        className="p-5 bg-[var(--paper)] border border-[var(--rule)] space-y-6"
                      >
                        {/* Top Editor Toolbar */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule-soft)] pb-3">
                          <div>
                            <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                              {isExistingProduct ? `Editing ${editingProduct.id}` : 'New Edition'} ·{' '}
                              {isPublished ? 'Published Live' : 'Draft / Hidden'}
                            </div>
                            <h3 className="font-serif-editorial text-2xl m-0 mt-0.5">
                              {editingProduct.title.trim() || 'Create New Digital Edition'}
                            </h3>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingProduct({
                                  ...editingProduct,
                                  visible: !isPublished,
                                })
                              }
                              className={`h-8 px-3 border lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                isPublished
                                  ? 'border-[#173A2B] bg-[#173A2B] text-[#E9F7EF]'
                                  : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]'
                              }`}
                            >
                              {isPublished ? (
                                <>
                                  <Eye className="w-3 h-3" />
                                  <span>Published</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  <span>Unpublished</span>
                                </>
                              )}
                            </button>

                            {onPreviewProduct && (
                              <button
                                type="button"
                                onClick={handlePreviewDraft}
                                className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Preview Product</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={cmsSaving}
                              onClick={() => {
                                editingIdRef.current = null;
                                setEditingProduct(null);
                                setProductEditorError('');
                              }}
                              className="box lbl disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>

                        {productEditorError && (
                          <div
                            role="alert"
                            className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)] flex items-start gap-2"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{productEditorError}</span>
                          </div>
                        )}

                        {/* SECTION 1: BASIC INFORMATION */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="lbl text-[var(--cobalt)]">
                            1 · Basic Information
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
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Subtitle
                              </label>
                              <input
                                type="text"
                                value={editingProduct.subtitle || ''}
                                placeholder="Concise editorial subtitle"
                                onChange={(e) =>
                                  setEditingProduct({ ...editingProduct, subtitle: e.target.value })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Author / Creator Name
                              </label>
                              <input
                                type="text"
                                value={editingProduct.author || ''}
                                placeholder="e.g. Devraj Oberoi"
                                onChange={(e) =>
                                  setEditingProduct({ ...editingProduct, author: e.target.value })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Spine / Edition Byline
                              </label>
                              <input
                                type="text"
                                value={editingProduct.editionLine}
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    editionLine: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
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
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl"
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
                                Subcategory (Optional)
                              </label>
                              <input
                                type="text"
                                value={editingProduct.subcategory || ''}
                                placeholder="e.g. Personal Finance, Design Ops"
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    subcategory: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                          </div>
                        </section>

                        {/* SECTION 2: DESCRIPTION & CONTENT */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="lbl text-[var(--cobalt)]">
                            2 · Description &amp; Editorial Content
                          </div>
                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              Short Card Description (Optional override for catalog cards)
                            </label>
                            <input
                              type="text"
                              value={editingProduct.shortDescription || ''}
                              placeholder="1-2 concise sentences shown on storefront cards"
                              onChange={(e) =>
                                setEditingProduct({
                                  ...editingProduct,
                                  shortDescription: e.target.value,
                                })
                              }
                              className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              Editorial Synopsis
                            </label>
                            <textarea
                              rows={2}
                              value={editingProduct.synopsis}
                              onChange={(e) =>
                                setEditingProduct({ ...editingProduct, synopsis: e.target.value })
                              }
                              className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              Full Product Description (Optional long copy in Inspect sheet)
                            </label>
                            <textarea
                              rows={3}
                              value={editingProduct.fullDescription || ''}
                              onChange={(e) =>
                                setEditingProduct({
                                  ...editingProduct,
                                  fullDescription: e.target.value,
                                })
                              }
                              className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              Details Overview Note (Optional)
                            </label>
                            <textarea
                              rows={2}
                              value={editingProduct.detailsOverview || ''}
                              onChange={(e) =>
                                setEditingProduct({
                                  ...editingProduct,
                                  detailsOverview: e.target.value,
                                })
                              }
                              className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                            />
                          </div>

                          {/* Custom Editorial Sections */}
                          <div className="pt-2 border-t border-[var(--rule-soft)] space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="lbl text-[10px] text-[var(--ink)]">
                                Custom Content Sections ({customSectionsDraft.length})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setCustomSectionsDraft((prev) => [
                                    ...prev,
                                    {
                                      id: `sec-${Date.now().toString(36)}`,
                                      heading: '',
                                      content: '',
                                    },
                                  ])
                                }
                                className="box lbl inline-flex items-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Add Section</span>
                              </button>
                            </div>

                            {customSectionsDraft.map((sec, idx) => (
                              <div
                                key={sec.id || idx}
                                className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="lbl text-[9.5px] text-[var(--muted)]">
                                    Section #{idx + 1}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => {
                                        if (idx === 0) return;
                                        setCustomSectionsDraft((prev) => {
                                          const copy = [...prev];
                                          [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                                          return copy;
                                        });
                                      }}
                                      aria-label="Move section up"
                                      className="box lbl disabled:opacity-40"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === customSectionsDraft.length - 1}
                                      onClick={() => {
                                        if (idx === customSectionsDraft.length - 1) return;
                                        setCustomSectionsDraft((prev) => {
                                          const copy = [...prev];
                                          [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                                          return copy;
                                        });
                                      }}
                                      aria-label="Move section down"
                                      className="box lbl disabled:opacity-40"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCustomSectionsDraft((prev) =>
                                          prev.filter((_, i) => i !== idx),
                                        )
                                      }
                                      className="box lbl text-[var(--vermilion)]"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </div>
                                <input
                                  type="text"
                                  value={sec.heading}
                                  placeholder="Section heading"
                                  onChange={(e) => {
                                    const next = [...customSectionsDraft];
                                    next[idx] = { ...next[idx], heading: e.target.value };
                                    setCustomSectionsDraft(next);
                                  }}
                                  className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                                />
                                <textarea
                                  rows={2}
                                  value={sec.content}
                                  placeholder="Section body content"
                                  onChange={(e) => {
                                    const next = [...customSectionsDraft];
                                    next[idx] = { ...next[idx], content: e.target.value };
                                    setCustomSectionsDraft(next);
                                  }}
                                  className="w-full p-2 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                                />
                              </div>
                            ))}
                          </div>
                        </section>

                        {/* SECTION 3: IMAGES & COVER */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="lbl text-[var(--cobalt)]">
                            3 · Images, Cover &amp; Binding Theme
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* Front Cover Image */}
                            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5">
                              <div className="lbl text-[10px] flex items-center gap-1.5">
                                <Upload className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                                <span>Front Cover Image</span>
                              </div>
                              <div className="flex items-start gap-3">
                                <div
                                  className="w-16 h-24 shrink-0 border border-[var(--rule-soft)] bg-[var(--sheet)] overflow-hidden flex items-center justify-center"
                                  style={{
                                    backgroundColor: editingProduct.coverBgColor || undefined,
                                  }}
                                >
                                  {editingProduct.coverImageUrl ? (
                                    <img
                                      src={editingProduct.coverImageUrl}
                                      alt="Front cover preview"
                                      className="w-full h-full object-cover object-center"
                                    />
                                  ) : (
                                    <span className="text-[9.5px] text-[var(--muted)] text-center px-1 leading-tight">
                                      Risograph Default
                                    </span>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0 space-y-2">
                                  <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                                    aria-label="Upload Front Cover Image"
                                    onChange={(e) => void handleCoverImageUpload(e.target.files?.[0])}
                                    className="text-[11px] w-full"
                                  />
                                  <div>
                                    <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                                      Front Cover Image URL
                                    </label>
                                    <input
                                      type="text"
                                      value={editingProduct.coverImageUrl || ''}
                                      placeholder="/assets/... or https://..."
                                      onChange={(e) =>
                                        setEditingProduct({
                                          ...editingProduct,
                                          coverImageUrl: e.target.value,
                                        })
                                      }
                                      className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                                    />
                                  </div>
                                </div>
                              </div>
                              {editingProduct.coverImageUrl && (
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="text-[var(--cobalt)] truncate">
                                    Custom front cover active
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingProduct({
                                        ...editingProduct,
                                        coverImageUrl: undefined,
                                      })
                                    }
                                    className="underline bg-transparent border-0 cursor-pointer text-[var(--vermilion)] shrink-0"
                                  >
                                    Revert to Risograph
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Book Spine Cover */}
                            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5">
                              <div className="lbl text-[10px] flex items-center gap-1.5">
                                <Upload className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                                <span>Book Spine Cover</span>
                              </div>
                              <div className="flex items-start gap-3">
                                <div
                                  className="w-7 h-24 shrink-0 border border-[var(--rule-soft)] bg-[var(--sheet)] overflow-hidden flex items-center justify-center"
                                  style={{
                                    backgroundColor: editingProduct.coverBgColor || undefined,
                                  }}
                                >
                                  {editingProduct.spineImageUrl ? (
                                    <img
                                      src={editingProduct.spineImageUrl}
                                      alt="Book spine preview"
                                      className="w-full h-full object-cover object-center"
                                    />
                                  ) : (
                                    <span className="text-[8px] text-[var(--muted)] text-center leading-tight [writing-mode:vertical-rl] rotate-180">
                                      Default Spine
                                    </span>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0 space-y-2">
                                  <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                                    aria-label="Upload Book Spine Cover"
                                    onChange={(e) => void handleSpineImageUpload(e.target.files?.[0])}
                                    className="text-[11px] w-full"
                                  />
                                  <div>
                                    <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                                      Spine Cover Image URL
                                    </label>
                                    <input
                                      type="text"
                                      value={editingProduct.spineImageUrl || ''}
                                      placeholder="/assets/... or https://..."
                                      onChange={(e) =>
                                        setEditingProduct({
                                          ...editingProduct,
                                          spineImageUrl: e.target.value,
                                        })
                                      }
                                      className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                                    />
                                  </div>
                                </div>
                              </div>
                              <p className="text-[10.5px] text-[var(--muted)] m-0 leading-snug">
                                Upload a narrow vertical spine strip (e.g. 142×840px · 1:6 ratio). Replaces only the 3D spine surface artwork without altering book shape or thickness.
                              </p>
                              {editingProduct.spineImageUrl && (
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="text-[var(--cobalt)] truncate">
                                    Custom spine artwork active
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingProduct({
                                        ...editingProduct,
                                        spineImageUrl: undefined,
                                      })
                                    }
                                    className="underline bg-transparent border-0 cursor-pointer text-[var(--vermilion)] shrink-0"
                                  >
                                    Revert to Default Spine
                                  </button>
                                </div>
                              )}
                            </div>

                            {imageOptimizing && (
                              <div className="sm:col-span-2 text-[11px] text-[var(--cobalt)]">
                                Optimizing uploaded image to WebP...
                              </div>
                            )}

                            {/* Accent Ink */}
                            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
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
                                className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl"
                              >
                                <option value="cobalt">Cobalt Blue</option>
                                <option value="vermilion">Vermilion Red</option>
                              </select>
                            </div>

                            {/* Cover Background Hex */}
                            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Cover Background Hex (Optional)
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="color"
                                  value={editingProduct.coverBgColor || '#F4F2ED'}
                                  onChange={(e) =>
                                    setEditingProduct({
                                      ...editingProduct,
                                      coverBgColor: e.target.value,
                                    })
                                  }
                                  aria-label="Pick cover background color"
                                  className="h-8 w-10 p-0.5 bg-[var(--sheet)] border border-[var(--rule-soft)] cursor-pointer"
                                />
                                <input
                                  type="text"
                                  value={editingProduct.coverBgColor || ''}
                                  placeholder="#EDEBE6"
                                  onChange={(e) =>
                                    setEditingProduct({
                                      ...editingProduct,
                                      coverBgColor: e.target.value,
                                    })
                                  }
                                  className="flex-1 h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                                />
                                {editingProduct.coverBgColor && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingProduct({
                                        ...editingProduct,
                                        coverBgColor: undefined,
                                      })
                                    }
                                    className="box lbl"
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Additional Gallery Images */}
                          <div className="pt-2 border-t border-[var(--rule-soft)] space-y-2">
                            <div className="lbl text-[10px] text-[var(--ink)] flex items-center gap-1.5">
                              <ImagePlus className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                              <span>Additional Preview Gallery ({additionalImagesDraft.length})</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="url"
                                value={newGalleryUrl}
                                onChange={(e) => setNewGalleryUrl(e.target.value)}
                                placeholder="Paste image URL (https://... or /assets/...)"
                                className="flex-1 min-w-[200px] h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const cleaned = newGalleryUrl.trim();
                                  if (!cleaned) return;
                                  const check = validateSafeImageUrl(cleaned);
                                  if (!check.valid || !check.normalized) {
                                    setProductEditorError(
                                      check.error || 'Please enter a valid https:// or /assets/... image URL.',
                                    );
                                    return;
                                  }
                                  setProductEditorError('');
                                  setAdditionalImagesDraft((prev) => [...prev, check.normalized]);
                                  setNewGalleryUrl('');
                                }}
                                className="box lbl"
                              >
                                Add URL
                              </button>
                              <label className="box lbl cursor-pointer">
                                <Upload className="w-3 h-3 mr-1" />
                                <span>Upload Photo</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) => {
                                    void handleAdditionalImageUpload(e.target.files?.[0]);
                                    e.target.value = '';
                                  }}
                                  className="sr-only"
                                />
                              </label>
                            </div>

                            {additionalImagesDraft.length > 0 && (
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                                {additionalImagesDraft.map((imgUrl, idx) => (
                                  <div
                                    key={`${idx}-${imgUrl.slice(0, 24)}`}
                                    className="p-1.5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-1"
                                  >
                                    <img
                                      src={imgUrl}
                                      alt={`Preview ${idx + 1}`}
                                      className="w-full h-20 object-cover border border-[var(--rule-soft)]"
                                    />
                                    <div className="flex items-center justify-between gap-1">
                                      <div className="flex gap-1">
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => {
                                            if (idx === 0) return;
                                            setAdditionalImagesDraft((prev) => {
                                              const next = [...prev];
                                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                              return next;
                                            });
                                          }}
                                          className="text-[10px] px-1 border border-[var(--rule-soft)] bg-transparent cursor-pointer disabled:opacity-40"
                                        >
                                          ↑
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === additionalImagesDraft.length - 1}
                                          onClick={() => {
                                            if (idx === additionalImagesDraft.length - 1) return;
                                            setAdditionalImagesDraft((prev) => {
                                              const next = [...prev];
                                              [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                              return next;
                                            });
                                          }}
                                          className="text-[10px] px-1 border border-[var(--rule-soft)] bg-transparent cursor-pointer disabled:opacity-40"
                                        >
                                          ↓
                                        </button>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAdditionalImagesDraft((prev) =>
                                            prev.filter((_, i) => i !== idx),
                                          )
                                        }
                                        className="text-[10px] text-[var(--vermilion)] underline bg-transparent border-0 cursor-pointer"
                                      >
                                        Del
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </section>

                        {/* SECTION 4: DIRECT INR PRICING */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="lbl text-[var(--cobalt)]">4 · Pricing &amp; Smart Discount Calculator (INR ₹)</span>
                            <span className="lbl text-[10px] px-2 py-0.5 bg-[var(--paper)] border border-[var(--rule-soft)] tabular-nums">
                              Storefront Price:{' '}
                              {previewServerInr > 0 ? formatInrAmount(previewServerInr) : 'Enter ₹ amount'}
                              {draftDiscVal > 0 ? ` (${draftDiscVal}% OFF)` : ''}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Base Price (INR ₹) *
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                required
                                value={priceInrInput}
                                placeholder="e.g. 149"
                                onChange={(e) => {
                                  const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                                  setPriceInrInput(digitsOnly);
                                  const baseNum = Number(digitsOnly);
                                  if (digitsOnly !== '' && Number.isFinite(baseNum) && baseNum > 0) {
                                    const targetNum = Number(targetPriceInrInput);
                                    if (
                                      targetPriceInrInput.trim() !== '' &&
                                      Number.isFinite(targetNum) &&
                                      targetNum >= 1 &&
                                      targetNum <= baseNum
                                    ) {
                                      const nextDisc = computeDiscountPercentFromPrices(
                                        Math.round(baseNum),
                                        Math.round(targetNum),
                                      );
                                      setDiscountInput(String(nextDisc));
                                      setEditingProduct({
                                        ...editingProduct,
                                        priceInr: Math.round(baseNum),
                                        targetPriceInr: Math.round(targetNum),
                                        discountPercent: nextDisc,
                                        priceUsd: Math.max(1, Math.round(baseNum / 85)),
                                      });
                                    } else {
                                      const currentDisc = normalizeDiscountPercent(discountInput);
                                      const computedTarget = computeTargetPriceFromDiscount(
                                        Math.round(baseNum),
                                        currentDisc,
                                      );
                                      setTargetPriceInrInput(String(computedTarget));
                                      setEditingProduct({
                                        ...editingProduct,
                                        priceInr: Math.round(baseNum),
                                        targetPriceInr: computedTarget,
                                        discountPercent: currentDisc,
                                        priceUsd: Math.max(1, Math.round(baseNum / 85)),
                                      });
                                    }
                                  }
                                }}
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Target Selling Price (₹)
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={targetPriceInrInput}
                                placeholder="e.g. 49"
                                onChange={(e) => {
                                  const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                                  setTargetPriceInrInput(digitsOnly);
                                  const baseNum = Number(priceInrInput);
                                  if (digitsOnly === '') {
                                    setDiscountInput('0');
                                    setEditingProduct({
                                      ...editingProduct,
                                      targetPriceInr:
                                        Number.isFinite(baseNum) && baseNum > 0
                                          ? Math.round(baseNum)
                                          : undefined,
                                      discountPercent: 0,
                                    });
                                    return;
                                  }
                                  const targetNum = Math.round(Number(digitsOnly));
                                  if (
                                    Number.isFinite(baseNum) &&
                                    baseNum > 0 &&
                                    targetNum >= 1 &&
                                    targetNum <= baseNum
                                  ) {
                                    const nextDisc = computeDiscountPercentFromPrices(
                                      Math.round(baseNum),
                                      targetNum,
                                    );
                                    setDiscountInput(String(nextDisc));
                                    setEditingProduct({
                                      ...editingProduct,
                                      targetPriceInr: targetNum,
                                      discountPercent: nextDisc,
                                    });
                                  }
                                }}
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Discount (0–99.99%)
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={discountInput}
                                placeholder="0"
                                onChange={(e) => {
                                  const sanitized = e.target.value
                                    .replace(/[^0-9.]/g, '')
                                    .replace(/(\..*)\./g, '$1');
                                  setDiscountInput(sanitized);
                                  const nextDisc =
                                    sanitized === ''
                                      ? 0
                                      : normalizeDiscountPercent(Number(sanitized) || 0);
                                  const baseNum = Math.round(Number(priceInrInput) || 0);
                                  const computedTarget =
                                    baseNum > 0
                                      ? computeTargetPriceFromDiscount(baseNum, nextDisc)
                                      : 0;
                                  if (baseNum > 0) {
                                    setTargetPriceInrInput(String(computedTarget));
                                  }
                                  setEditingProduct({
                                    ...editingProduct,
                                    discountPercent: nextDisc,
                                    targetPriceInr: baseNum > 0 ? computedTarget : undefined,
                                  });
                                }}
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Original Price Note (Optional)
                              </label>
                              <input
                                type="text"
                                value={editingProduct.originalPriceLabel || ''}
                                placeholder="e.g. Launch Offer · Limited"
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    originalPriceLabel: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                          </div>
                          <p className="text-[11px] text-[var(--muted)] m-0">
                            Enter Base Price (e.g. <strong>149</strong>) and Target Selling Price (e.g. <strong>49</strong>) to calculate exact discount (<strong>67.11%</strong>), or enter Base Price and Discount %. Storefront and checkout use exact integer rupee selling price.
                          </p>
                        </section>

                        {/* SECTION 5: CATEGORY & PUBLISHING FLAGS */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="lbl text-[var(--cobalt)]">
                            5 · Publishing &amp; Merchandising Badges
                          </div>
                          <div className="flex flex-wrap gap-4">
                            {(
                              [
                                ['visible', 'Published / Visible on Website'],
                                ['available', 'Available for Purchase'],
                                ['featured', 'Featured'],
                                ['trending', 'Trending'],
                                ['bestseller', 'Bestseller'],
                                ['isNew', 'New Arrival'],
                                ['recommended', 'Recommended'],
                              ] as const
                            ).map(([key, label]) => (
                              <label
                                key={key}
                                className="inline-flex items-center gap-1.5 text-[12.5px] cursor-pointer"
                              >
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
                        </section>

                        {/* SECTION 6: FEATURES, SPECS & DETAILS */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="lbl text-[var(--cobalt)]">
                            6 · Product Features, Contents &amp; Specifications
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Short Format Badge
                              </label>
                              <input
                                type="text"
                                value={editingProduct.shortFormat}
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    shortFormat: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Language (Optional)
                              </label>
                              <input
                                type="text"
                                value={editingProduct.language || ''}
                                placeholder="e.g. English"
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    language: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Version
                              </label>
                              <input
                                type="text"
                                value={editingProduct.version}
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    version: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                File Size
                              </label>
                              <input
                                type="text"
                                value={editingProduct.fileSize}
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    fileSize: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Pages / Specs Summary
                              </label>
                              <input
                                type="text"
                                value={editingProduct.pagesOrSpecs}
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    pagesOrSpecs: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Format Info (Optional)
                              </label>
                              <input
                                type="text"
                                value={editingProduct.formatInfo || ''}
                                placeholder="e.g. Notion + PDF + Figma"
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    formatInfo: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              Edition Includes Summary Line
                            </label>
                            <input
                              type="text"
                              value={editingProduct.includes}
                              onChange={(e) =>
                                setEditingProduct({ ...editingProduct, includes: e.target.value })
                              }
                              className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Key Highlights (one per line)
                              </label>
                              <textarea
                                rows={3}
                                value={highlightsText}
                                onChange={(e) => setHighlightsText(e.target.value)}
                                className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                What&apos;s Included List (one item per line, optional)
                              </label>
                              <textarea
                                rows={3}
                                value={whatsIncludedText}
                                onChange={(e) => setWhatsIncludedText(e.target.value)}
                                placeholder="e.g. Complete 140-page Ebook PDF&#10;3 interactive Notion calculators"
                                className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <label className="lbl text-[10px] text-[var(--muted)] block">
                                  Table of Contents / Modules (one per line, optional)
                                </label>
                                {chaptersLoading && (
                                  <span className="lbl text-[9px] text-[var(--cobalt)]">
                                    Loading...
                                  </span>
                                )}
                              </div>
                              <textarea
                                rows={4}
                                value={tocText}
                                onChange={(e) => setTocText(e.target.value)}
                                placeholder="Chapter 1 — Foundations&#10;Chapter 2 — Pricing Engines"
                                className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                              <div>
                                <label
                                  htmlFor="pre-purchase-chapters-input"
                                  className="lbl text-[9.5px] text-[var(--muted)] block mb-1"
                                >
                                  Pre-Purchase Chapters to Show
                                </label>
                                <input
                                  id="pre-purchase-chapters-input"
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={chaptersVisibleBeforePurchaseInput}
                                  onChange={(e) =>
                                    setChaptersVisibleBeforePurchaseInput(
                                      e.target.value.replace(/[^0-9]/g, ''),
                                    )
                                  }
                                  placeholder="2"
                                  className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                                />
                                <p className="text-[10.5px] text-[var(--muted)] m-0 mt-1">
                                  0 hides all chapter names before purchase; locked names &amp; count remain private until verified payment.
                                </p>
                              </div>
                              {chaptersDraft.some(
                                (c) => Boolean(c.fileName || c.description?.trim()),
                              ) && (
                                <p className="text-[10.5px] text-[var(--cobalt)] m-0">
                                  Existing chapter attachments and notes are preserved automatically when saving.
                                </p>
                              )}
                            </div>
                            <div>
                              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                                Search Tags (comma-separated, optional)
                              </label>
                              <textarea
                                rows={4}
                                value={tagsText}
                                onChange={(e) => setTagsText(e.target.value)}
                                placeholder="finance, template, notion, typography"
                                className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                            </div>
                          </div>

                          {/* Specifications key/value pairs */}
                          <div className="pt-2 border-t border-[var(--rule-soft)] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="lbl text-[10px] text-[var(--ink)]">
                                Specifications Table ({specsDraft.length})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSpecsDraft((prev) => [...prev, { label: '', value: '' }])
                                }
                                className="box lbl inline-flex items-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Add Spec</span>
                              </button>
                            </div>
                            {specsDraft.map((spec, idx) => (
                              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                <input
                                  type="text"
                                  value={spec.label}
                                  placeholder="Label (e.g. License)"
                                  onChange={(e) => {
                                    const next = [...specsDraft];
                                    next[idx] = { ...next[idx], label: e.target.value };
                                    setSpecsDraft(next);
                                  }}
                                  className="sm:col-span-5 h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                                />
                                <input
                                  type="text"
                                  value={spec.value}
                                  placeholder="Value (e.g. Single-User Commercial)"
                                  onChange={(e) => {
                                    const next = [...specsDraft];
                                    next[idx] = { ...next[idx], value: e.target.value };
                                    setSpecsDraft(next);
                                  }}
                                  className="sm:col-span-6 h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSpecsDraft((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="sm:col-span-1 h-8 border border-[var(--rule-soft)] text-[var(--vermilion)] bg-transparent lbl text-[9.5px] cursor-pointer"
                                >
                                  Del
                                </button>
                              </div>
                            ))}
                          </div>

                          {/* Storefront Review Visibility Controls */}
                          <div className="pt-3 border-t border-[var(--rule-soft)] space-y-2.5">
                            <div className="lbl text-[10px] text-[var(--cobalt)]">
                              Storefront Review Visibility Controls (Admin Display Settings)
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                                  Display Total Reviews
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={displayReviewCountInput}
                                  placeholder="Default = actual count"
                                  onChange={(e) =>
                                    setDisplayReviewCountInput(
                                      e.target.value.replace(/[^0-9]/g, ''),
                                    )
                                  }
                                  className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                                  Visible Reviews Shown
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={visibleReviewCountInput}
                                  placeholder="Blank = show all"
                                  onChange={(e) =>
                                    setVisibleReviewCountInput(
                                      e.target.value.replace(/[^0-9]/g, ''),
                                    )
                                  }
                                  className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                                  Storefront Rating Above Cover (1.0 – 5.0)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={displayRatingInput}
                                  placeholder="Blank = no badge shown"
                                  onChange={(e) =>
                                    setDisplayRatingInput(
                                      e.target.value
                                        .replace(/[^0-9.]/g, '')
                                        .replace(/(\..*)\./g, '$1'),
                                    )
                                  }
                                  className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                                />
                              </div>
                            </div>
                            <p className="text-[10.5px] text-[var(--muted)] m-0">
                              If Visible Reviews Shown is fewer than Total Reviews, non-visible reviews remain server-locked on the storefront until you manually unlock them for an individual customer in Admin → Reviews.
                            </p>
                          </div>
                        </section>

                        {/* SECTION 7: TOROPAY FIXED PAYMENT LINK */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--cobalt)] space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>7 · ToroPay Fixed Payment Link</span>
                            </span>
                            {editingProduct.toropayPaymentLink?.trim() ? (
                              toroCheck.valid ? (
                                <span className="lbl text-[9px] px-2 py-0.5 bg-[#173A2B] text-[#E9F7EF]">
                                  Valid HTTPS Link
                                </span>
                              ) : (
                                <span className="lbl text-[9px] px-2 py-0.5 bg-[var(--vermilion)] text-white">
                                  Invalid URL
                                </span>
                              )
                            ) : (
                              <span className="lbl text-[9px] px-2 py-0.5 border border-[var(--rule-soft)] text-[var(--muted)]">
                                Not Configured
                              </span>
                            )}
                          </div>

                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              ToroPay Fixed Payment Link (https://...)
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="url"
                                value={editingProduct.toropayPaymentLink || ''}
                                placeholder="https://www.toropay.co.in/pay/..."
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    toropayPaymentLink: e.target.value,
                                  })
                                }
                                className="flex-1 h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                              />
                              {editingProduct.toropayPaymentLink && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingProduct({
                                      ...editingProduct,
                                      toropayPaymentLink: undefined,
                                    })
                                  }
                                  className="box lbl"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>

                          {!toroCheck.valid && (
                            <p role="alert" className="text-[12px] text-[var(--vermilion)] m-0">
                              {toroCheck.error}
                            </p>
                          )}

                          <p className="text-[11.5px] text-[var(--muted)] m-0 leading-relaxed">
                            Customers create a Pending order first and then open this verified
                            https:// link to pay the exact server-calculated INR total (enforced to
                            1 product, quantity 1 per checkout). Confirmation remains manual in
                            Admin → Orders.
                          </p>
                        </section>

                        {/* SECTION 8: DIGITAL DELIVERABLES */}
                        <section className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
                              <FileUp className="w-3.5 h-3.5" />
                              <span>8 · Protected Digital Deliverables</span>
                            </span>
                            {deliverableLoading && (
                              <span className="lbl text-[9.5px] text-[var(--muted)]">
                                Checking protected vault...
                              </span>
                            )}
                          </div>

                          {!deliverableLoading &&
                            !pendingDeliverableFile &&
                            (clearDigitalFile ||
                              (!editingProduct.digitalFileName && !existingBinaryOnServer)) &&
                            !editingProduct.deliverableExternalUrl?.trim() && (
                              <div
                                role="alert"
                                className="p-3 bg-[var(--paper)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)] flex items-start gap-2"
                              >
                                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                <span>
                                  No PDF/ZIP deliverable or external download URL is attached yet. Verified buyers will only see their License (.txt) until you upload the actual product file below.
                                </span>
                              </div>
                            )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2">
                              <div className="lbl text-[10px]">
                                Upload Private PDF / Archive (Max 50 MB)
                              </div>
                              <input
                                type="file"
                                accept=".pdf,.epub,.zip,.txt,.md,.csv,.json,.fig,.mp3,.wav,.mp4,.dmg,.pkg,.msi"
                                onChange={(e) => {
                                  handleDigitalFileUpload(e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                                className="text-[11.5px] w-full"
                              />
                              <p className="text-[10.5px] text-[var(--muted)] m-0">
                                Uploaded directly to private Supabase Storage (<code className="font-mono">aurax-deliverables</code>) and delivered via time-limited signed URLs after payment confirmation.
                              </p>
                              {(pendingDeliverableFile ||
                                editingProduct.digitalFileName ||
                                existingBinaryOnServer) &&
                                !clearDigitalFile && (
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cobalt)]">
                                    <span className="truncate">
                                      {pendingDeliverableFile
                                        ? `Queued upload: ${pendingDeliverableFile.name} (${formatFileSizeLabel(pendingDeliverableFile.size)})`
                                        : `Protected file: ${editingProduct.digitalFileName || 'Stored in private vault'}`}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setClearDigitalFile(true);
                                        setExistingBinaryOnServer(false);
                                        setPendingDeliverableFile(null);
                                        setEditingProduct({
                                          ...editingProduct,
                                          digitalFileName: undefined,
                                          digitalFileDataUrl: undefined,
                                        });
                                      }}
                                      className="underline bg-transparent border-0 cursor-pointer text-[var(--vermilion)] shrink-0"
                                    >
                                      Clear File
                                    </button>
                                  </div>
                                )}
                              {clearDigitalFile && (
                                <div className="text-[11px] text-[var(--vermilion)]">
                                  Existing private deliverable file will be cleared on Save.
                                </div>
                              )}
                            </div>

                            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2">
                              <label className="lbl text-[10px] inline-flex items-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                                <span>Protected External Download Link (Optional)</span>
                              </label>
                              <input
                                type="url"
                                value={editingProduct.deliverableExternalUrl || ''}
                                placeholder="https://drive.google.com/... or Notion/CDN link"
                                onChange={(e) =>
                                  setEditingProduct({
                                    ...editingProduct,
                                    deliverableExternalUrl: e.target.value,
                                  })
                                }
                                className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                              />
                              {!extDeliverableCheck.valid && (
                                <p role="alert" className="text-[11px] text-[var(--vermilion)] m-0">
                                  {extDeliverableCheck.error}
                                </p>
                              )}
                              <p className="text-[11px] text-[var(--muted)] m-0">
                                Stored privately in <code className="font-mono">product_deliverables</code>{' '}
                                and unlocked only after payment confirmation.
                              </p>
                            </div>
                          </div>

                          <div>
                            <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                              Delivery Note / Instructions (Optional, visible on Inspect sheet)
                            </label>
                            <textarea
                              rows={2}
                              value={editingProduct.deliverableNote || ''}
                              placeholder="e.g. Includes Notion workspace duplicate instructions inside the downloaded bundle."
                              onChange={(e) =>
                                setEditingProduct({
                                  ...editingProduct,
                                  deliverableNote: e.target.value,
                                })
                              }
                              className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                            />
                          </div>
                        </section>

                        {/* Action Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--rule-soft)]">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="submit"
                              disabled={cmsSaving || imageOptimizing || deliverableLoading}
                              className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                              {cmsSaving ? (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  <span>Saving Changes...</span>
                                </>
                              ) : (
                                <span>Save Changes</span>
                              )}
                            </button>

                            {onPreviewProduct && (
                              <button
                                type="button"
                                disabled={cmsSaving}
                                onClick={handlePreviewDraft}
                                className="h-10 px-4 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                              >
                                Preview Product
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={cmsSaving}
                            onClick={() => {
                              editingIdRef.current = null;
                              setEditingProduct(null);
                              setProductEditorError('');
                            }}
                            className="box lbl"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    );
                  })()
                ) : (
                  <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                    {products.map((p) => {
                      const effInr = getEffectivePriceInr(p);
                      const isHidden = p.visible === false;
                      const hasToroLink = Boolean(p.toropayPaymentLink?.trim());
                      const hasDeliverable = Boolean(
                        p.digitalFileName?.trim() || p.deliverableExternalUrl?.trim(),
                      );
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
                              {p.bestseller && (
                                <span className="lbl text-[9px] px-1.5 py-0.5 bg-[#D8B66B] text-[#151412] inline-flex items-center gap-0.5">
                                  <Award className="w-2.5 h-2.5" />
                                  <span>Bestseller</span>
                                </span>
                              )}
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
                              <span
                                className={`lbl text-[9px] px-1.5 py-0.5 border ${
                                  hasToroLink
                                    ? 'border-[#173A2B] bg-[#173A2B] text-[#E9F7EF]'
                                    : 'border-[var(--vermilion)] text-[var(--vermilion)] bg-transparent'
                                }`}
                              >
                                {hasToroLink ? 'ToroPay Linked' : 'No Payment Link'}
                              </span>
                              <span
                                className={`lbl text-[9px] px-1.5 py-0.5 border ${
                                  hasDeliverable
                                    ? 'border-[#173A2B] text-[#173A2B] bg-transparent'
                                    : 'border-[var(--vermilion)] text-[var(--vermilion)] bg-transparent'
                                }`}
                              >
                                {hasDeliverable ? 'Deliverable Ready' : 'No PDF/ZIP Attached'}
                              </span>
                              {formatDisplayRating(p.displayRating) && (
                                <span className="lbl text-[9px] px-1.5 py-0.5 border border-[#D8B66B] bg-[#171614] text-[#E7C983] inline-flex items-center gap-0.5 tabular-nums">
                                  <Star className="w-2.5 h-2.5 fill-current text-[#D8B66B]" />
                                  <span>{formatDisplayRating(p.displayRating)}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-[var(--muted)] mt-0.5">
                              {formatInrPrice(effInr)} · {p.shortFormat}
                              {p.author ? ` · ${p.author}` : ''}
                              {p.digitalFileName ? ` · File: ${p.digitalFileName}` : ''}
                            </div>
                            {quickRatingProductId === p.id && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5 p-2 bg-[var(--sheet)] border border-[var(--rule-soft)]">
                                <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                                  Rating (1.0–5.0):
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={quickRatingDraft}
                                  placeholder="e.g. 4.8"
                                  aria-label={`Display rating for ${p.title}`}
                                  onChange={(e) =>
                                    setQuickRatingDraft(
                                      e.target.value
                                        .replace(/[^0-9.]/g, '')
                                        .replace(/(\..*)\./g, '$1'),
                                    )
                                  }
                                  className="w-20 h-7 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px] tabular-nums"
                                />
                                <button
                                  type="button"
                                  disabled={cmsSaving}
                                  onClick={async () => {
                                    setActionError('');
                                    const trimmed = quickRatingDraft.trim();
                                    let nextRating: number | undefined;
                                    if (trimmed !== '') {
                                      const n = Number(trimmed);
                                      if (!Number.isFinite(n) || n < 1 || n > 5) {
                                        setActionError('Rating must be between 1.0 and 5.0.');
                                        return;
                                      }
                                      nextRating = normalizeDisplayRating(n);
                                    }
                                    setCmsSaving(true);
                                    const res = await onSaveProduct({ ...p, displayRating: nextRating });
                                    setCmsSaving(false);
                                    if (!res.ok && res.error) {
                                      setActionError(res.error);
                                      return;
                                    }
                                    setQuickRatingProductId(null);
                                  }}
                                  className="h-7 px-2.5 bg-[var(--cobalt)] text-white lbl text-[9px] cursor-pointer hover:bg-[var(--ink)] disabled:opacity-50"
                                >
                                  Save
                                </button>
                                {p.displayRating !== undefined && (
                                  <button
                                    type="button"
                                    disabled={cmsSaving}
                                    onClick={async () => {
                                      setActionError('');
                                      setCmsSaving(true);
                                      const res = await onSaveProduct({ ...p, displayRating: undefined });
                                      setCmsSaving(false);
                                      if (!res.ok && res.error) {
                                        setActionError(res.error);
                                        return;
                                      }
                                      setQuickRatingProductId(null);
                                      setQuickRatingDraft('');
                                    }}
                                    className="h-7 px-2 border border-[var(--rule-soft)] text-[var(--vermilion)] bg-transparent lbl text-[9px] cursor-pointer hover:border-[var(--vermilion)] disabled:opacity-50"
                                  >
                                    Clear
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setQuickRatingProductId(null)}
                                  className="h-7 px-2 border border-[var(--rule-soft)] text-[var(--muted)] bg-transparent lbl text-[9px] cursor-pointer hover:text-[var(--ink)]"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={cmsSaving}
                              onClick={() => {
                                if (quickRatingProductId === p.id) {
                                  setQuickRatingProductId(null);
                                } else {
                                  setQuickRatingProductId(p.id);
                                  setQuickRatingDraft(formatDisplayRating(p.displayRating) || '');
                                }
                              }}
                              title="Edit rating shown above book cover"
                              className="h-7 px-2 border border-[var(--rule-soft)] bg-[var(--sheet)] lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer hover:border-[#D8B66B] disabled:opacity-50"
                            >
                              <Star className="w-3 h-3 text-[#C19538]" />
                              <span>{formatDisplayRating(p.displayRating) || 'Rating'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={cmsSaving}
                              onClick={async () => {
                                setActionError('');
                                setCmsSaving(true);
                                const res = await onSaveProduct({ ...p, visible: isHidden });
                                setCmsSaving(false);
                                if (!res.ok && res.error) setActionError(res.error);
                              }}
                              title={isHidden ? 'Publish to storefront' : 'Unpublish / hide'}
                              className="h-7 px-2 border border-[var(--rule-soft)] bg-[var(--sheet)] lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer hover:border-[var(--ink)] disabled:opacity-50"
                            >
                              {isHidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                              <span>{isHidden ? 'Publish' : 'Hide'}</span>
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
                                setCmsSaving(true);
                                const res = await onDeleteProduct(p.id);
                                setCmsSaving(false);
                                if (!res.ok && res.error) setActionError(res.error);
                              }}
                              aria-label={`Delete ${p.title}`}
                              className="h-7 px-2 border border-[var(--rule-soft)] text-[var(--vermilion)] bg-transparent lbl text-[9.5px] inline-flex items-center cursor-pointer hover:bg-[var(--vermilion)] hover:text-white disabled:opacity-50"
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
                      disabled={cmsSaving}
                      className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {cmsSaving ? 'Saving...' : 'Save & Publish Insights'}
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

                {/* Top Announcement Banner & Auto-Ticker Settings */}
                <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="lbl text-[var(--cobalt)]">
                      4 · Top Announcement Banner &amp; Purchased Today Auto-Ticker
                    </div>
                    <span className="lbl text-[9px] text-[var(--muted)]">
                      Live preview updates below before publishing
                    </span>
                  </div>
                  <p className="text-[12px] text-[var(--muted)] m-0">
                    Customize the full top announcement banner copy, toggle the optional simulated counter{' '}
                    <code className="font-mono">{'{count}'}</code>, choose counter placement, or write pure announcement copy. Kept separate from consented analytics and synced to{' '}
                    <code className="font-mono">aurax_live_counters</code>.
                  </p>

                  {/* Live Animated Banner Preview inside Admin */}
                  <div className="space-y-1.5">
                    <div className="lbl text-[9.5px] text-[var(--muted)]">Live Animated Preview</div>
                    <div
                      className={`visitors-top-banner visitors-banner-preview ${
                        onlineVisitorsDraft.accent === 'vermilion'
                          ? 'is-vermilion'
                          : onlineVisitorsDraft.accent === 'cobalt'
                            ? 'is-cobalt'
                            : 'is-gold'
                      } ${onlineVisitorsDraft.enabled === false ? 'opacity-45' : ''}`}
                    >
                      <span className="visitors-energy-ribbon" aria-hidden="true" />
                      <span className="visitors-aura-core" aria-hidden="true" />
                      <span className="visitors-banner-rule hidden sm:inline-block w-8 h-px shrink-0" aria-hidden="true" />
                      <VisitorsBannerCopy
                        config={onlineVisitorsDraft}
                        count={onlineVisitorsDraft.startCount}
                      />
                      <span className="visitors-banner-rule hidden sm:inline-block w-8 h-px shrink-0" aria-hidden="true" />
                      <span className="visitors-border-trace" aria-hidden="true" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={onlineVisitorsDraft.enabled !== false}
                            onChange={(e) =>
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                enabled: e.target.checked,
                              })
                            }
                          />
                          <span>Enable Top Announcement Banner</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-[12px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={onlineVisitorsDraft.showCounter !== false}
                            onChange={(e) => {
                              const nextShow = e.target.checked;
                              const currentTpl = onlineVisitorsDraft.labelTemplate || '';
                              const nextTpl =
                                nextShow &&
                                onlineVisitorsDraft.counterPlacement === 'template' &&
                                !currentTpl.includes('{count}')
                                  ? `{count} ${currentTpl.trim() || 'visitors currently browsing AuraX'}`
                                  : currentTpl;
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                showCounter: nextShow,
                                labelTemplate: nextTpl,
                              });
                            }}
                          />
                          <span>Show Simulated Counter</span>
                        </label>
                      </div>

                      {onlineVisitorsDraft.showCounter !== false && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Counter Placement
                            </label>
                            <select
                              value={onlineVisitorsDraft.counterPlacement || 'template'}
                              onChange={(e) => {
                                const placement = e.target.value as BannerCounterPlacement;
                                const stripped = onlineVisitorsDraft.labelTemplate
                                  .replace(/\{count\}/g, '')
                                  .replace(/\s{2,}/g, ' ')
                                  .trim();
                                setOnlineVisitorsDraft({
                                  ...onlineVisitorsDraft,
                                  counterPlacement: placement,
                                  textAfter:
                                    placement === 'start'
                                      ? onlineVisitorsDraft.textAfter ?? (stripped || 'visitors currently browsing AuraX')
                                      : onlineVisitorsDraft.textAfter,
                                  textBefore:
                                    placement === 'end'
                                      ? onlineVisitorsDraft.textBefore ?? (stripped || 'Currently browsing AuraX:')
                                      : onlineVisitorsDraft.textBefore,
                                });
                              }}
                              className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                            >
                              <option value="template">Inline via {'{count}'} token</option>
                              <option value="start">Start (Count + Text After)</option>
                              <option value="end">End (Text Before + Count)</option>
                            </select>
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Counter Separator
                            </label>
                            <input
                              type="text"
                              value={onlineVisitorsDraft.separator ?? ' '}
                              maxLength={6}
                              onChange={(e) =>
                                setOnlineVisitorsDraft({
                                  ...onlineVisitorsDraft,
                                  separator: e.target.value || ' ',
                                })
                              }
                              placeholder="Single space"
                              className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                        </div>
                      )}

                      {onlineVisitorsDraft.showCounter !== false &&
                      onlineVisitorsDraft.counterPlacement === 'start' ? (
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Text After Counter
                          </label>
                          <input
                            type="text"
                            value={onlineVisitorsDraft.textAfter ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              const sep = onlineVisitorsDraft.separator || ' ';
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                textAfter: val,
                                labelTemplate: val.trim() ? `{count}${sep}${val.trim()}` : '{count}',
                              });
                            }}
                            placeholder="visitors currently browsing AuraX"
                            className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                          />
                        </div>
                      ) : onlineVisitorsDraft.showCounter !== false &&
                        onlineVisitorsDraft.counterPlacement === 'end' ? (
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Text Before Counter
                          </label>
                          <input
                            type="text"
                            value={onlineVisitorsDraft.textBefore ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              const sep = onlineVisitorsDraft.separator || ' ';
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                textBefore: val,
                                labelTemplate: val.trim() ? `${val.trim()}${sep}{count}` : '{count}',
                              });
                            }}
                            placeholder="Active storefront visitors:"
                            className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                          />
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="lbl text-[9.5px] text-[var(--muted)]">
                              Full Banner Message {onlineVisitorsDraft.showCounter !== false ? '(use {count} anywhere)' : '(pure text)'}
                            </label>
                            {onlineVisitorsDraft.showCounter !== false &&
                              !onlineVisitorsDraft.labelTemplate.includes('{count}') && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOnlineVisitorsDraft({
                                      ...onlineVisitorsDraft,
                                      labelTemplate: `{count} ${onlineVisitorsDraft.labelTemplate.trim()}`.trim(),
                                    })
                                  }
                                  className="px-1.5 py-0.5 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[8.5px] cursor-pointer hover:bg-[var(--cobalt)] hover:text-white"
                                >
                                  + Insert {'{count}'}
                                </button>
                              )}
                          </div>
                          <input
                            type="text"
                            value={onlineVisitorsDraft.labelTemplate}
                            onChange={(e) =>
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                labelTemplate: e.target.value,
                              })
                            }
                            placeholder="{count} visitors currently browsing AuraX"
                            className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Starting Count
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={onlineVisitorsDraft.startCount}
                            onChange={(e) => {
                              const rawVal = Math.max(1, Math.round(Number(e.target.value) || 1));
                              const minC = Math.max(1, onlineVisitorsDraft.minCount);
                              const maxC = Math.max(minC, onlineVisitorsDraft.maxCount);
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                startCount: Math.min(maxC, Math.max(minC, rawVal)),
                              });
                            }}
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Counter Movement
                          </label>
                          <select
                            value={onlineVisitorsDraft.movementMode}
                            onChange={(e) =>
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                movementMode: e.target.value as CounterMovementMode,
                              })
                            }
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                          >
                            <option value="static">Static</option>
                            <option value="increasing">Increasing</option>
                            <option value="decreasing">Decreasing</option>
                            <option value="both">Both</option>
                          </select>
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Update Interval (sec)
                          </label>
                          <input
                            type="number"
                            min={5}
                            value={onlineVisitorsDraft.updateIntervalSeconds}
                            onChange={(e) =>
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                updateIntervalSeconds: Math.max(5, Math.round(Number(e.target.value) || 18)),
                              })
                            }
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Minimum Count
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={onlineVisitorsDraft.minCount}
                            onChange={(e) => {
                              const nextMin = Math.max(1, Math.round(Number(e.target.value) || 1));
                              const nextMax = Math.max(nextMin, onlineVisitorsDraft.maxCount);
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                minCount: nextMin,
                                maxCount: nextMax,
                                startCount: Math.min(nextMax, Math.max(nextMin, onlineVisitorsDraft.startCount)),
                              });
                            }}
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Maximum Count
                          </label>
                          <input
                            type="number"
                            min={Math.max(1, onlineVisitorsDraft.minCount)}
                            value={onlineVisitorsDraft.maxCount}
                            onChange={(e) => {
                              const nextMax = Math.max(
                                onlineVisitorsDraft.minCount,
                                Math.round(Number(e.target.value) || onlineVisitorsDraft.minCount),
                              );
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                maxCount: nextMax,
                                startCount: Math.min(
                                  nextMax,
                                  Math.max(onlineVisitorsDraft.minCount, onlineVisitorsDraft.startCount),
                                ),
                              });
                            }}
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Accent
                          </label>
                          <select
                            value={onlineVisitorsDraft.accent}
                            onChange={(e) =>
                              setOnlineVisitorsDraft({
                                ...onlineVisitorsDraft,
                                accent: e.target.value as 'cobalt' | 'vermilion' | 'gold',
                              })
                            }
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                          >
                            <option value="gold">Obsidian Gold</option>
                            <option value="cobalt">Cobalt</option>
                            <option value="vermilion">Vermilion</option>
                          </select>
                        </div>
                      </div>
                      <p className="text-[10.5px] text-[var(--muted)] m-0">
                        Simulated counter stays strictly within [Minimum, Maximum]. Static holds Starting Count fixed; Both steps randomly +/-1. Uncheck &ldquo;Show Simulated Counter&rdquo; to display a pure text announcement.
                      </p>
                    </div>

                    <div className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                      <label className="inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={purchasedTodayAutoDraft.enabled !== false}
                          onChange={(e) =>
                            setPurchasedTodayAutoDraft({
                              ...purchasedTodayAutoDraft,
                              enabled: e.target.checked,
                            })
                          }
                        />
                        <span>Enable Purchased Today Persistent Auto-Ticker</span>
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Daily Baseline
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={purchasedTodayAutoDraft.initialCount}
                            onChange={(e) =>
                              setPurchasedTodayAutoDraft({
                                ...purchasedTodayAutoDraft,
                                initialCount: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Interval (sec)
                          </label>
                          <input
                            type="number"
                            min={15}
                            value={purchasedTodayAutoDraft.updateIntervalSeconds}
                            onChange={(e) =>
                              setPurchasedTodayAutoDraft({
                                ...purchasedTodayAutoDraft,
                                updateIntervalSeconds: Math.max(15, Number(e.target.value) || 45),
                              })
                            }
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Reset Timezone
                          </label>
                          <input
                            type="text"
                            value={purchasedTodayAutoDraft.timezone}
                            onChange={(e) =>
                              setPurchasedTodayAutoDraft({
                                ...purchasedTodayAutoDraft,
                                timezone: e.target.value,
                              })
                            }
                            className="w-full h-8 px-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                          Estimate Notice Label
                        </label>
                        <input
                          type="text"
                          value={purchasedTodayAutoDraft.estimateBadgeText}
                          onChange={(e) =>
                            setPurchasedTodayAutoDraft({
                              ...purchasedTodayAutoDraft,
                              estimateBadgeText: e.target.value,
                            })
                          }
                          className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {insightsError && (
                  <div
                    role="alert"
                    className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)] flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{insightsError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={cmsSaving}
                    className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {cmsSaving ? 'Saving & Publishing...' : 'Save & Publish Insights'}
                  </button>
                  {insightsSaved && (
                    <span role="status" className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Updated &amp; persisted live on storefront!</span>
                    </span>
                  )}
                </div>
              </form>
            )}

            {/* 3. ORDERS & CONFIRMATIONS */}
            {activeTab === 'ORDERS' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="lbl text-[var(--cobalt)]">
                      Orders &amp; Payment Confirmation
                    </div>
                    <p className="text-[12.5px] text-[var(--muted)] m-0 mt-0.5">
                      Live database records from <code className="font-mono">public.orders</code>. Confirmed Paid orders are locked &amp; automatically unlocked in Customer Library.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={ordersLoading}
                    onClick={() => void loadAdminOrders()}
                    className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${ordersLoading ? 'animate-spin' : ''}`} />
                    <span>{ordersLoading ? 'Loading...' : 'Refresh Orders'}</span>
                  </button>
                </div>

                {ordersError && (
                  <div
                    role="alert"
                    className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)] flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{ordersError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search Order ID, customer, email, or reference..."
                    aria-label="Search orders"
                    className="sm:col-span-2 h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value as 'ALL' | OrderStatus)}
                    aria-label="Filter orders by status"
                    className="h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[10px]"
                  >
                    <option value="ALL">All Statuses ({effectiveOrders.length})</option>
                    <option value="Pending">
                      Pending ({effectiveOrders.filter((o) => o.status === 'Pending').length})
                    </option>
                    <option value="Paid">
                      Paid ({effectiveOrders.filter((o) => o.status === 'Paid').length})
                    </option>
                    <option value="Rejected">
                      Rejected ({effectiveOrders.filter((o) => o.status === 'Rejected').length})
                    </option>
                    <option value="Failed">
                      Failed ({effectiveOrders.filter((o) => o.status === 'Failed').length})
                    </option>
                  </select>
                </div>

                {filteredAdminOrders.length === 0 ? (
                  <p className="text-[13.5px] text-[var(--muted)]">
                    {ordersLoading ? 'Loading orders from Supabase...' : 'No matching orders found.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredAdminOrders.map((order) => {
                      const isPaid = order.status === 'Paid' || order.status === 'Fulfilled';
                      const orderLogs = auditLogs.filter((l) => l.order_id === order.id);
                      const isAuditOpen = expandedAuditOrderId === order.id;
                      const busy = orderDecisionBusyId === order.id;

                      return (
                        <div
                          key={order.id}
                          className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="lbl text-[var(--cobalt)]">{order.id}</span>
                                <span
                                  className={`lbl text-[9px] px-2 py-0.5 border ${
                                    isPaid
                                      ? 'bg-[#173A2B] text-[#E9F7EF] border-[#173A2B]'
                                      : order.status === 'Rejected' || order.status === 'Failed'
                                        ? 'bg-[var(--vermilion)] text-white border-[var(--vermilion)]'
                                        : 'bg-[var(--sheet)] text-[var(--cobalt)] border-[var(--cobalt)]'
                                  }`}
                                >
                                  {order.status}
                                </span>
                                <span className="text-[11.5px] text-[var(--muted)]">
                                  {new Date(order.createdAt).toLocaleString()}
                                </span>
                              </div>

                              <div className="text-[13.5px] font-medium">
                                {order.customerName} ({order.customerEmail})
                              </div>

                              <div className="text-[12px] text-[var(--muted)] space-y-0.5">
                                <div>
                                  {order.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}
                                </div>
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                                  {order.originalPriceInr !== undefined && (
                                    <span>Original: {formatInrAmount(order.originalPriceInr)}</span>
                                  )}
                                  {order.discountInr !== undefined && order.discountInr > 0 && (
                                    <span className="text-[var(--vermilion)]">
                                      Discount: -{formatInrAmount(order.discountInr)}
                                    </span>
                                  )}
                                  <strong className="text-[var(--ink)]">
                                    Final: {order.totalFormatted}
                                  </strong>
                                </div>
                                {order.transactionReference && (
                                  <div className="font-mono text-[11px]">
                                    <span>Tx Ref: {order.transactionReference}</span>
                                  </div>
                                )}
                                {order.verificationNote && (
                                  <div className="text-[11.5px] text-[var(--ink)]">
                                    <span>Admin Note: {order.verificationNote}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAuditOrderId(isAuditOpen ? null : order.id)
                                }
                                className="box lbl"
                              >
                                Audit ({orderLogs.length})
                              </button>
                            </div>
                          </div>

                          {/* Test-Only Cashback Controls if coupon applied */}
                          {order.cashback && (
                            <div className="p-3 bg-[var(--sheet)] border border-[var(--cobalt)]/35 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="lbl text-[9.5px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                                  <Gift className="w-3.5 h-3.5" />
                                  <span>
                                    Cashback Coupon {order.cashback.couponCode} ·{' '}
                                    {order.cashback.cashbackPercent}% (
                                    {formatInrExact(order.cashback.cashbackAmountInr)})
                                  </span>
                                </span>
                                <span className="lbl text-[9px] px-1.5 py-0.5 border border-[var(--rule-soft)] text-[var(--muted)]">
                                  Test Mode Only
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <select
                                  value={
                                    cashbackStatuses[order.id] ||
                                    order.cashback.cashbackStatus
                                  }
                                  onChange={(e) =>
                                    setCashbackStatuses((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value as CashbackStatus,
                                    }))
                                  }
                                  aria-label={`Cashback status for ${order.id}`}
                                  className="h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="processing">Processing</option>
                                  <option value="completed">Completed</option>
                                  <option value="cancelled">Cancelled</option>
                                </select>
                                <input
                                  type="text"
                                  value={
                                    cashbackRefs[order.id] ??
                                    order.cashback.payoutReference ??
                                    ''
                                  }
                                  onChange={(e) =>
                                    setCashbackRefs((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Test cashback reference"
                                  className="h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                                />
                                <div className="flex gap-1.5">
                                  <input
                                    type="text"
                                    value={
                                      cashbackNotes[order.id] ??
                                      order.cashback.adminNote ??
                                      ''
                                    }
                                    onChange={(e) =>
                                      setCashbackNotes((prev) => ({
                                        ...prev,
                                        [order.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Test note"
                                    className="flex-1 min-w-0 h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                                  />
                                  <button
                                    type="button"
                                    disabled={cashbackBusyOrderId === order.id}
                                    onClick={() => void handleSaveCashbackStatus(order.id)}
                                    className="h-8 px-3 bg-[var(--cobalt)] text-white border-0 lbl text-[9px] cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 shrink-0"
                                  >
                                    {cashbackBusyOrderId === order.id ? '...' : 'Save'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Merchant Confirm / Reject Controls for Pending orders only */}
                          {isPaid ? (
                            <div className="pt-2 border-t border-[var(--rule-soft)] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#173A2B]">
                              <span className="inline-flex items-center gap-1.5 font-medium">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>
                                  Verified Paid &amp; Locked
                                  {order.paidAt
                                    ? ` · Settled ${new Date(order.paidAt).toLocaleString()}`
                                    : ''}
                                </span>
                              </span>
                            </div>
                          ) : order.status !== 'Pending' ? (
                            <div className="pt-2 border-t border-[var(--rule-soft)] text-[11.5px] text-[var(--vermilion)]">
                              Order is locked as {order.status}. Digital deliverables remain locked.
                            </div>
                          ) : (
                            <div className="pt-2 border-t border-[var(--rule-soft)] space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={orderTxRefs[order.id] || ''}
                                  onChange={(e) =>
                                    setOrderTxRefs((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Provider transaction reference"
                                  aria-label={`Transaction reference for ${order.id}`}
                                  className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                                />
                                <input
                                  type="text"
                                  value={orderNotes[order.id] || ''}
                                  onChange={(e) =>
                                    setOrderNotes((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Optional admin verification note"
                                  aria-label={`Verification note for ${order.id}`}
                                  className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                                />
                              </div>

                              <label className="flex items-start gap-2 text-[11.5px] text-[var(--ink)] cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={Boolean(orderVerifiedChecks[order.id])}
                                  onChange={(e) =>
                                    setOrderVerifiedChecks((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5"
                                />
                                <span>
                                  I independently verified receipt of{' '}
                                  <strong>{order.totalFormatted}</strong> in ToroPay provider records
                                  before unlocking deliverables.
                                </span>
                              </label>

                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={busy || !orderVerifiedChecks[order.id]}
                                  onClick={() => void handleAdminDecision(order.id, 'confirm')}
                                  className="h-8 px-3 bg-[#173A2B] text-[#E9F7EF] border-0 lbl text-[9.5px] cursor-pointer hover:bg-[var(--cobalt)] disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  {busy ? 'Syncing...' : 'Confirm Payment & Unlock'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleAdminDecision(order.id, 'reject')}
                                  className="h-8 px-3 bg-transparent border border-[var(--vermilion)] text-[var(--vermilion)] lbl text-[9.5px] cursor-pointer hover:bg-[var(--vermilion)] hover:text-white disabled:opacity-60"
                                >
                                  Reject Payment
                                </button>
                              </div>
                            </div>
                          )}

                          {isAuditOpen && (
                            <div className="pt-2 border-t border-[var(--rule-soft)] space-y-1.5">
                              <div className="lbl text-[9.5px] text-[var(--muted)]">
                                Order Audit Trail
                              </div>
                              {orderLogs.length === 0 ? (
                                <p className="text-[11.5px] text-[var(--muted)] m-0">
                                  No audit entries recorded yet.
                                </p>
                              ) : (
                                <div className="space-y-1 max-h-40 overflow-y-auto">
                                  {orderLogs.map((log) => {
                                    const det = (log.details || {}) as Record<string, unknown>;
                                    const noteText =
                                      typeof det.note === 'string' && det.note.trim()
                                        ? det.note.trim()
                                        : '';
                                    const txText =
                                      typeof det.transaction_reference === 'string' &&
                                      det.transaction_reference.trim()
                                        ? det.transaction_reference.trim()
                                        : '';
                                    return (
                                      <div
                                        key={log.id}
                                        className="p-2 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[11px] space-y-0.5"
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div>
                                            <span className="font-mono text-[var(--cobalt)]">
                                              {log.action}
                                            </span>{' '}
                                            · {log.actor_type}
                                            {log.actor_id ? ` (${log.actor_id})` : ''}
                                            {log.previous_status || log.new_status
                                              ? ` · ${log.previous_status || 'new'} → ${log.new_status || '—'}`
                                              : ''}
                                          </div>
                                          <span className="text-[var(--muted)] tabular-nums">
                                            {new Date(log.created_at).toLocaleString()}
                                          </span>
                                        </div>
                                        {(txText || noteText) && (
                                          <div className="text-[var(--muted)]">
                                            {txText && <span className="font-mono">Ref: {txText}</span>}
                                            {txText && noteText && ' · '}
                                            {noteText && <span>Note: {noteText}</span>}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. USERS & WISHLISTS */}
            {activeTab === 'USERS' && (
              <div className="space-y-6">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <div className="lbl text-[var(--cobalt)]">
                        Registered Customer Vaults ({effectiveCustomers.length})
                      </div>
                      <p className="text-[12px] text-[var(--muted)] m-0 mt-0.5">
                        Verified customer accounts, registration timestamps, and live session activity.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={customersLoading}
                      onClick={() => void loadAdminCustomers()}
                      className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                    >
                      <RefreshCw className={`w-3 h-3 ${customersLoading ? 'animate-spin' : ''}`} />
                      <span>{customersLoading ? 'Syncing...' : 'Refresh Customers'}</span>
                    </button>
                  </div>

                  {customersError && (
                    <div className="p-3 mb-3 bg-[var(--sheet)] border border-[var(--rule)] text-[12px] text-[var(--muted)] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--vermilion)]" />
                      <span>{customersError}</span>
                    </div>
                  )}

                  {effectiveCustomers.length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)]">
                      {customersLoading
                        ? 'Loading registered customer vaults...'
                        : 'Users who register, sign in, or complete a purchase will appear here.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                      {effectiveCustomers.map((u) => {
                        const statusLabel =
                          u.status === 'pending_confirmation'
                            ? 'Pending Email'
                            : u.status === 'suspended'
                              ? 'Suspended'
                              : 'Active';
                        return (
                          <div
                            key={u.userId || u.email}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[13.5px] font-medium">{u.name}</span>
                                <span
                                  className={`lbl text-[8.5px] px-1.5 py-0.5 border ${
                                    u.status === 'pending_confirmation'
                                      ? 'border-[var(--vermilion)] text-[var(--vermilion)]'
                                      : 'border-[#173A2B] bg-[#173A2B]/10 text-[#173A2B]'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                              <div className="text-[12px] text-[var(--muted)] truncate">
                                {u.email}
                              </div>
                            </div>
                            <div className="text-left sm:text-right space-y-0.5 shrink-0">
                              <div className="lbl text-[9.5px] text-[var(--ink)]">
                                {u.ordersCount} Orders
                                {typeof u.paidOrdersCount === 'number' && u.paidOrdersCount > 0
                                  ? ` (${u.paidOrdersCount} Paid)`
                                  : ''}{' '}
                                · Registered {new Date(u.joinedAt).toLocaleDateString()}
                              </div>
                              <div className="text-[11px] text-[var(--muted)]">
                                {u.lastLoginAt
                                  ? `Last login: ${new Date(u.lastLoginAt).toLocaleString()}`
                                  : 'No login timestamp recorded yet'}
                              </div>
                            </div>
                          </div>
                        );
                      })}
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

                <div className="pt-4 border-t border-[var(--rule-soft)] space-y-3">
                  <div className="lbl text-[10px] text-[var(--cobalt)]">
                    Storefront Section Visibility Toggles
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    {(
                      [
                        ['showOnlineVisitorsBanner', 'Online Visitors Top Banner'],
                        ['showHighlights', 'Featured Edition Showcase'],
                        ['showInsights', 'Insights & Social Proof'],
                        ['showConsultancy', '1:1 Personal Consultancy'],
                        ['showCatalog', 'All Curated Editions Catalog'],
                        ['showAiWorkspace', 'AI Workspace Section'],
                        ['showAboutUs', 'About Us Section'],
                        ['showHelpSupport', 'Help & FAQ Section'],
                        ['showWorkWithUs', 'Work With Us Section'],
                      ] as const
                    ).map(([key, label]) => {
                      const vis = {
                        ...DEFAULT_SECTION_VISIBILITY_CONFIG,
                        ...(contentDraft.sectionVisibility || {}),
                      };
                      return (
                        <label
                          key={key}
                          className="inline-flex items-center gap-2 text-[12px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={vis[key] !== false}
                            onChange={(e) =>
                              setContentDraft({
                                ...contentDraft,
                                sectionVisibility: {
                                  ...vis,
                                  [key]: e.target.checked,
                                },
                              })
                            }
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>

                  {/* Homepage Section Order */}
                  <div className="pt-2 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="lbl text-[9.5px] text-[var(--muted)]">
                        Homepage Section Order (1:1 Consultancy &amp; AI Workspace Separate)
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setContentDraft({
                            ...contentDraft,
                            sectionVisibility: {
                              ...DEFAULT_SECTION_VISIBILITY_CONFIG,
                              ...(contentDraft.sectionVisibility || {}),
                              sectionOrder: [...DEFAULT_SECTION_ORDER],
                            },
                          })
                        }
                        className="h-7 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[9px] text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                      >
                        Reset Default Order
                      </button>
                    </div>
                    <div className="space-y-1.5 p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
                      {normalizeSectionOrder(contentDraft.sectionVisibility?.sectionOrder).map(
                        (secKey: StorefrontSectionKey, idx: number, arr: StorefrontSectionKey[]) => {
                          const sectionLabels: Record<StorefrontSectionKey, string> = {
                            highlights: 'Featured Edition Showcase',
                            insights: 'Insights & Social Proof',
                            catalog: 'All Curated Editions Catalog',
                            consultancy: '1:1 Personal Consultancy',
                            aiWorkspace: 'AI Workspace',
                            aboutUs: 'About Us',
                            helpSupport: 'Help & FAQ Support',
                            workWithUs: 'Work With Us',
                          };
                          const moveSection = (delta: -1 | 1) => {
                            const nextIdx = idx + delta;
                            if (nextIdx < 0 || nextIdx >= arr.length) return;
                            const next = [...arr];
                            const [item] = next.splice(idx, 1);
                            next.splice(nextIdx, 0, item);
                            setContentDraft({
                              ...contentDraft,
                              sectionVisibility: {
                                ...DEFAULT_SECTION_VISIBILITY_CONFIG,
                                ...(contentDraft.sectionVisibility || {}),
                                sectionOrder: next,
                              },
                            });
                          };
                          return (
                            <div
                              key={secKey}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[var(--sheet)] border border-[var(--rule-soft)]"
                            >
                              <span className="text-[12px] font-medium text-[var(--ink)]">
                                {idx + 1}. {sectionLabels[secKey]}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  aria-label={`Move ${sectionLabels[secKey]} up`}
                                  onClick={() => moveSection(-1)}
                                  className="h-6 w-6 inline-flex items-center justify-center border border-[var(--rule-soft)] bg-[var(--paper)] text-[var(--ink)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === arr.length - 1}
                                  aria-label={`Move ${sectionLabels[secKey]} down`}
                                  onClick={() => moveSection(1)}
                                  className="h-6 w-6 inline-flex items-center justify-center border border-[var(--rule-soft)] bg-[var(--paper)] text-[var(--ink)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        },
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-[var(--rule-soft)] space-y-3">
                  <div className="lbl text-[10px] text-[var(--cobalt)]">
                    AI Studio Modules Configuration (Server-Side GEMINI_API_KEY Only)
                  </div>
                  <p className="text-[11.5px] text-[var(--muted)] m-0">
                    All AI keys remain strictly inside Supabase Edge Function Secrets (<code className="font-mono">GEMINI_API_KEY</code>). Toggle modules individually here without exposing credentials.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    {(
                      [
                        ['enabled', 'Master AI Studio Toggle'],
                        ['chatbotEnabled', 'Floating Support Chatbot'],
                        ['documentAnalyzerEnabled', 'Document Analyzer'],
                        ['semanticSearchEnabled', 'Semantic Catalog Search'],
                        ['audioTranscriptionEnabled', 'Audio Studio (Transcription & Voice)'],
                        ['researchEnabled', 'Grounded Web Research'],
                      ] as const
                    ).map(([key, label]) => {
                      const aiCfg = {
                        ...DEFAULT_AI_MODULES_CONFIG,
                        ...(contentDraft.aiSettings || {}),
                      };
                      return (
                        <label
                          key={key}
                          className="inline-flex items-center gap-2 text-[12px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={aiCfg[key] !== false}
                            onChange={(e) =>
                              setContentDraft({
                                ...contentDraft,
                                aiSettings: {
                                  ...aiCfg,
                                  [key]: e.target.checked,
                                },
                              })
                            }
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 border-t border-[var(--rule-soft)] space-y-3">
                  <div className="lbl text-[10px] text-[var(--cobalt)]">
                    Website Compliance, Legal Policies &amp; Grievance Officer
                  </div>
                  {(() => {
                    const comp = {
                      ...DEFAULT_COMPLIANCE_CONFIG,
                      ...(contentDraft.compliance || {}),
                    };
                    const setComp = (patch: Partial<typeof comp>) =>
                      setContentDraft({
                        ...contentDraft,
                        compliance: { ...comp, ...patch },
                      });
                    return (
                      <div className="space-y-3 p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Consent Version Tag
                            </label>
                            <input
                              type="text"
                              value={comp.consentVersion}
                              onChange={(e) => setComp({ consentVersion: e.target.value })}
                              className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Cookie Banner Heading
                            </label>
                            <input
                              type="text"
                              value={comp.cookieBannerTitle}
                              onChange={(e) => setComp({ cookieBannerTitle: e.target.value })}
                              className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                            Cookie Banner Notice Copy
                          </label>
                          <textarea
                            rows={2}
                            value={comp.cookieBannerDescription}
                            onChange={(e) => setComp({ cookieBannerDescription: e.target.value })}
                            className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Grievance Officer Name / Desk
                            </label>
                            <input
                              type="text"
                              value={comp.grievanceOfficerName}
                              onChange={(e) => setComp({ grievanceOfficerName: e.target.value })}
                              className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Grievance Officer Role
                            </label>
                            <input
                              type="text"
                              value={comp.grievanceOfficerRole}
                              onChange={(e) => setComp({ grievanceOfficerRole: e.target.value })}
                              className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Grievance Email
                            </label>
                            <input
                              type="email"
                              value={comp.grievanceOfficerEmail}
                              onChange={(e) => setComp({ grievanceOfficerEmail: e.target.value })}
                              className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Response Window
                            </label>
                            <input
                              type="text"
                              value={comp.grievanceResponseWindow}
                              onChange={(e) => setComp({ grievanceResponseWindow: e.target.value })}
                              className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Privacy Policy
                            </label>
                            <textarea
                              rows={4}
                              value={comp.privacyPolicyText}
                              onChange={(e) => setComp({ privacyPolicyText: e.target.value })}
                              className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Terms &amp; Conditions
                            </label>
                            <textarea
                              rows={4}
                              value={comp.termsConditionsText}
                              onChange={(e) => setComp({ termsConditionsText: e.target.value })}
                              className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Refund &amp; Cancellation Policy
                            </label>
                            <textarea
                              rows={4}
                              value={comp.refundPolicyText}
                              onChange={(e) => setComp({ refundPolicyText: e.target.value })}
                              className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              E-Commerce Seller Disclosures
                            </label>
                            <textarea
                              rows={4}
                              value={comp.ecommerceDisclosuresText}
                              onChange={(e) => setComp({ ecommerceDisclosuresText: e.target.value })}
                              className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={cmsSaving}
                    className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {cmsSaving ? 'Publishing...' : 'Publish Content Changes'}
                  </button>
                  {contentSaved && (
                    <span className="lbl text-[var(--cobalt)]">Saved & updated live!</span>
                  )}
                </div>
              </form>
            )}

            {/* 5b. PRODUCT REVIEWS & INDIVIDUAL CUSTOMER UNLOCKS */}
            {activeTab === 'REVIEWS' && (() => {
              const reviewRowsSource = supabaseReady
                ? adminReviews
                : reviews.map((r, i) => ({
                    id: r.id,
                    productId: r.productId,
                    customerId: r.customerId || null,
                    author: r.author,
                    rating: r.rating,
                    comment: r.comment,
                    isAdminCurated: Boolean(r.isAdminCurated),
                    sortOrder: i,
                    createdAt: r.createdAt,
                  }));

              const filteredReviewRows = reviewRowsSource
                .filter((r) => reviewFilterProd === 'ALL' || r.productId === reviewFilterProd)
                .sort((a, b) => {
                  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
                  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                });

              const selectedProdObj =
                reviewFilterProd !== 'ALL'
                  ? products.find((p) => p.id === reviewFilterProd) || null
                  : null;

              const unlockableCustomers = effectiveCustomers.filter((c) => {
                if (!c.userId) return false;
                const q = unlockCustomerSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  c.name.toLowerCase().includes(q) ||
                  c.email.toLowerCase().includes(q) ||
                  c.userId.toLowerCase().includes(q)
                );
              });

              return (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="lbl text-[var(--cobalt)]">
                        Admin Curated Reviews &amp; Access Control
                      </div>
                      <h3 className="font-serif-editorial text-2xl m-0">
                        Product Reviews ({reviewRowsSource.length})
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {supabaseReady && (
                        <button
                          type="button"
                          disabled={reviewsWorkspaceLoading}
                          onClick={() => void loadAdminReviewsWorkspace()}
                          className="box lbl"
                        >
                          <RefreshCw
                            className={`w-3 h-3 mr-1 ${reviewsWorkspaceLoading ? 'animate-spin' : ''}`}
                          />
                          Refresh
                        </button>
                      )}
                      <select
                        value={reviewFilterProd}
                        onChange={(e) => {
                          const nextProd = e.target.value;
                          setReviewFilterProd(nextProd);
                          if (nextProd !== 'ALL' && !editingReviewId) {
                            setRevProdId(nextProd);
                          }
                        }}
                        aria-label="Filter reviews by product"
                        className="h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[var(--ink)]"
                      >
                        <option value="ALL">All Products ({reviewRowsSource.length})</option>
                        {products.map((p) => {
                          const countForProd = reviewRowsSource.filter(
                            (r) => r.productId === p.id,
                          ).length;
                          return (
                            <option key={p.id} value={p.id}>
                              {p.title} ({countForProd})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  {reviewsWorkspaceError && (
                    <div
                      role="alert"
                      className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)]"
                    >
                      {reviewsWorkspaceError}
                    </div>
                  )}

                  {/* Per-Product Visibility Limit & Customer Review Unlock Manager */}
                  {supabaseReady && selectedProdObj && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Visibility Settings */}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setReviewsWorkspaceError('');
                          setSettingsNotice('');
                          const visCount =
                            settingsVisibleCountDraft.trim() === ''
                              ? null
                              : Math.min(
                                  10000,
                                  Math.max(0, Math.round(Number(settingsVisibleCountDraft))),
                                );
                          const dispTotal =
                            settingsDisplayTotalDraft.trim() === ''
                              ? null
                              : Math.max(0, Math.round(Number(settingsDisplayTotalDraft)));
                          const dispRating =
                            settingsDisplayRatingDraft.trim() === ''
                              ? null
                              : Math.min(
                                  5,
                                  Math.max(
                                    1,
                                    Math.round(Number(settingsDisplayRatingDraft) * 10) / 10,
                                  ),
                                );
                          setSettingsBusy(true);
                          const res = await adminSaveReviewVisibilitySettings({
                            productId: selectedProdObj.id,
                            visibleReviewCount: visCount,
                            displayReviewCount: dispTotal,
                            displayRating: dispRating,
                          });
                          if (!res.ok) {
                            setSettingsBusy(false);
                            setReviewsWorkspaceError(
                              res.error || 'Failed to save review visibility settings.',
                            );
                            return;
                          }
                          await onSaveProduct({
                            ...selectedProdObj,
                            visibleReviewCount: visCount ?? undefined,
                            displayReviewCount: dispTotal ?? undefined,
                            displayRating: dispRating ?? undefined,
                          });
                          setSettingsBusy(false);
                          setSettingsNotice('Visibility settings saved.');
                          window.setTimeout(() => setSettingsNotice(''), 3000);
                          await loadAdminReviewsWorkspace();
                          onReviewsChanged?.();
                        }}
                        className="p-4 bg-[var(--paper)] border border-[var(--rule)] space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="lbl text-[var(--cobalt)]">
                            Visibility Settings · {selectedProdObj.title}
                          </div>
                          {settingsNotice && (
                            <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                              {settingsNotice}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Public Visible Count
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={settingsVisibleCountDraft}
                              placeholder="Blank = all"
                              onChange={(e) =>
                                setSettingsVisibleCountDraft(
                                  e.target.value.replace(/[^0-9]/g, ''),
                                )
                              }
                              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Display Total Count
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={settingsDisplayTotalDraft}
                              placeholder="Auto"
                              onChange={(e) =>
                                setSettingsDisplayTotalDraft(
                                  e.target.value.replace(/[^0-9]/g, ''),
                                )
                              }
                              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                              Display Rating
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={settingsDisplayRatingDraft}
                              placeholder="1.0 - 5.0"
                              onChange={(e) =>
                                setSettingsDisplayRatingDraft(
                                  e.target.value
                                    .replace(/[^0-9.]/g, '')
                                    .replace(/(\..*)\./g, '$1'),
                                )
                              }
                              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] tabular-nums"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-[var(--muted)] m-0 leading-relaxed">
                          Public storefront receives only the first N reviews; locked reviews stay hidden on the server until manually unlocked for a specific customer.
                        </p>
                        <button
                          type="submit"
                          disabled={settingsBusy}
                          className="h-8 px-4 bg-[var(--cobalt)] text-white lbl text-[9.5px] border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
                        >
                          {settingsBusy ? 'Saving...' : 'Save Visibility Settings'}
                        </button>
                      </form>

                      {/* Individual Customer Review Unlocks */}
                      <div className="p-4 bg-[var(--paper)] border border-[var(--rule)] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="lbl text-[var(--cobalt)]">
                            Customer Review Unlocks (Manual Only)
                          </div>
                          <span className="lbl text-[9px] text-[var(--muted)]">
                            {
                              adminReviewUnlocks.filter(
                                (u) => u.productId === selectedProdObj.id && u.unlocked,
                              ).length
                            }{' '}
                            unlocked
                          </span>
                        </div>
                        <input
                          type="text"
                          value={unlockCustomerSearch}
                          onChange={(e) => setUnlockCustomerSearch(e.target.value)}
                          placeholder="Filter registered customers by name or email..."
                          className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                        />
                        <div className="max-h-40 overflow-y-auto divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--sheet)]">
                          {unlockableCustomers.length === 0 ? (
                            <div className="p-3 text-[12px] text-[var(--muted)]">
                              No verified customer profiles found.
                            </div>
                          ) : (
                            unlockableCustomers.map((cust) => {
                              const cid = cust.userId!;
                              const isUnlocked = adminReviewUnlocks.some(
                                (u) =>
                                  u.customerId === cid &&
                                  u.productId === selectedProdObj.id &&
                                  u.unlocked,
                              );
                              const busyKey = `${cid}:${selectedProdObj.id}`;
                              return (
                                <div
                                  key={cid}
                                  className="px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium truncate">{cust.name}</div>
                                    <div className="text-[11px] text-[var(--muted)] truncate">
                                      {cust.email}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={unlockBusyKey === busyKey}
                                    onClick={async () => {
                                      setReviewsWorkspaceError('');
                                      setUnlockBusyKey(busyKey);
                                      const res = await adminSetCustomerReviewUnlock({
                                        customerId: cid,
                                        productId: selectedProdObj.id,
                                        unlocked: !isUnlocked,
                                      });
                                      setUnlockBusyKey(null);
                                      if (!res.ok) {
                                        setReviewsWorkspaceError(
                                          res.error || 'Failed to toggle review unlock.',
                                        );
                                        return;
                                      }
                                      await loadAdminReviewsWorkspace();
                                      onReviewsChanged?.();
                                    }}
                                    className={`h-7 px-2.5 lbl text-[9px] border cursor-pointer shrink-0 disabled:opacity-50 ${
                                      isUnlocked
                                        ? 'border-[#173A2B] bg-[#173A2B] text-[#E9F7EF]'
                                        : 'border-[var(--rule)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--cobalt)]'
                                    }`}
                                  >
                                    {unlockBusyKey === busyKey
                                      ? '...'
                                      : isUnlocked
                                        ? 'Unlocked · Lock'
                                        : 'Locked · Unlock'}
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {supabaseReady && !selectedProdObj && (
                    <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px] text-[var(--muted)]">
                      Select a specific product above to configure public visible review count, reorder reviews, or unlock locked reviews for individual customers.
                    </div>
                  )}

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
                        <span className="lbl text-[10px] text-[var(--cobalt)]">
                          {revSavedNotice}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                          Reviewer Display Name
                        </label>
                        <input
                          type="text"
                          value={revAuthor}
                          onChange={(e) => setRevAuthor(e.target.value)}
                          placeholder="Reviewer name"
                          className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                        />
                      </div>

                      <div>
                        <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                          Review Date
                        </label>
                        <input
                          type="date"
                          value={revCreatedAt}
                          onChange={(e) => setRevCreatedAt(e.target.value)}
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
                                activeStar
                                  ? 'text-[var(--cobalt)]'
                                  : 'text-[var(--muted)] opacity-40'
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
                        disabled={cmsSaving}
                        className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {cmsSaving
                          ? 'Saving...'
                          : editingReviewId
                            ? 'Update Review'
                            : 'Add Review'}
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
                    {filteredReviewRows.length === 0 ? (
                      <div className="p-6 text-center text-[13px] text-[var(--muted)]">
                        No reviews found for this selection.
                      </div>
                    ) : (
                      filteredReviewRows.map((rev, idx) => {
                        const prodTitle =
                          products.find((p) => p.id === rev.productId)?.title || rev.productId;
                        const canReorder = supabaseReady && reviewFilterProd !== 'ALL';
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
                                  {Array.from({ length: 5 }, (_, sIdx) => (
                                    <Star
                                      key={sIdx}
                                      className={`w-3 h-3 ${
                                        sIdx < rev.rating ? 'fill-current' : 'opacity-25'
                                      }`}
                                    />
                                  ))}
                                </span>
                                <span className="lbl text-[9.5px] text-[var(--ink)]">
                                  {rev.author}
                                </span>
                                <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)] text-[var(--muted)]">
                                  {rev.isAdminCurated ? 'Curated' : 'Customer'}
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
                              {canReorder && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0 || cmsSaving}
                                    onClick={async () => {
                                      if (idx === 0) return;
                                      const ids = filteredReviewRows.map((r) => r.id);
                                      [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                                      setReviewsWorkspaceError('');
                                      const res = await adminReorderManagedReviews(
                                        reviewFilterProd,
                                        ids,
                                      );
                                      if (!res.ok) {
                                        setReviewsWorkspaceError(
                                          res.error || 'Failed to reorder reviews.',
                                        );
                                        return;
                                      }
                                      await loadAdminReviewsWorkspace();
                                      onReviewsChanged?.();
                                    }}
                                    aria-label="Move review up"
                                    className="box lbl disabled:opacity-40"
                                  >
                                    ↑
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === filteredReviewRows.length - 1 || cmsSaving}
                                    onClick={async () => {
                                      if (idx === filteredReviewRows.length - 1) return;
                                      const ids = filteredReviewRows.map((r) => r.id);
                                      [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]];
                                      setReviewsWorkspaceError('');
                                      const res = await adminReorderManagedReviews(
                                        reviewFilterProd,
                                        ids,
                                      );
                                      if (!res.ok) {
                                        setReviewsWorkspaceError(
                                          res.error || 'Failed to reorder reviews.',
                                        );
                                        return;
                                      }
                                      await loadAdminReviewsWorkspace();
                                      onReviewsChanged?.();
                                    }}
                                    aria-label="Move review down"
                                    className="box lbl disabled:opacity-40"
                                  >
                                    ↓
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingReviewId(rev.id);
                                  setRevProdId(rev.productId);
                                  setRevAuthor(rev.author);
                                  setRevRating(rev.rating);
                                  setRevComment(rev.comment);
                                  setRevCreatedAt(
                                    rev.createdAt ? rev.createdAt.slice(0, 10) : '',
                                  );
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
                                  setReviewsWorkspaceError('');
                                  if (editingReviewId === rev.id) resetReviewForm();
                                  if (supabaseReady) {
                                    const res = await adminDeleteManagedReview(rev.id);
                                    if (!res.ok) {
                                      setReviewsWorkspaceError(
                                        res.error || 'Failed to delete review.',
                                      );
                                      return;
                                    }
                                    await loadAdminReviewsWorkspace();
                                    onReviewsChanged?.();
                                  } else {
                                    const res = await onDeleteReview(rev.id);
                                    if (!res.ok && res.error) setActionError(res.error);
                                  }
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
              );
            })()}

            {/* 6. FAQS & DIRECT ASSISTANCE ADMIN INBOX */}
            {activeTab === 'SUPPORT' && (
              <div className="space-y-8">
                {/* Direct Assistance Inbox (Supabase support_requests) */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="lbl text-[var(--vermilion)]">
                        Direct Assistance Inbox ({supportRequestsList.length})
                      </div>
                      <p className="text-[12px] text-[var(--muted)] m-0 mt-0.5">
                        Customer submissions from Help &amp; Support persist here. Replies appear in the signed-in customer&apos;s Vault Inbox.
                      </p>
                    </div>
                    {supabaseReady && (
                      <button
                        type="button"
                        disabled={supportRequestsLoading}
                        onClick={() => void loadAdminSupportRequests()}
                        className="box lbl"
                      >
                        <RefreshCw
                          className={`w-3 h-3 mr-1 ${supportRequestsLoading ? 'animate-spin' : ''}`}
                        />
                        Refresh
                      </button>
                    )}
                  </div>

                  {supportRequestsError && (
                    <div
                      role="alert"
                      className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)]"
                    >
                      {supportRequestsError}
                    </div>
                  )}

                  {supportNotice && (
                    <div className="p-3 bg-[var(--paper)] border border-[var(--cobalt)] text-[12.5px] text-[var(--cobalt)]">
                      {supportNotice}
                    </div>
                  )}

                  {supportRequestsLoading && !supportRequestsLoaded ? (
                    <p className="text-[13px] text-[var(--muted)]">
                      Loading Direct Assistance requests...
                    </p>
                  ) : supportRequestsList.length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)]">
                      No Direct Assistance requests submitted yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {supportRequestsList.map((sr) => {
                        const statusColor =
                          sr.status === 'resolved'
                            ? 'border-[#173A2B] text-[#173A2B]'
                            : sr.status === 'in_progress'
                              ? 'border-[var(--cobalt)] text-[var(--cobalt)]'
                              : 'border-[var(--vermilion)] text-[var(--vermilion)]';
                        return (
                          <div
                            key={sr.id}
                            className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="lbl text-[var(--cobalt)]">{sr.ticketCode}</span>
                                  <span className={`lbl text-[9px] px-1.5 py-0.5 border ${statusColor}`}>
                                    {sr.status === 'in_progress' ? 'In Progress' : sr.status}
                                  </span>
                                  <span className="lbl text-[9px] px-1.5 py-0.5 border border-[var(--rule-soft)] text-[var(--muted)]">
                                    {sr.customerId ? 'Verified Account' : 'Guest'}
                                  </span>
                                  <span className="lbl text-[9px] text-[var(--muted)]">
                                    {sr.topic}
                                  </span>
                                  {sr.productId && (
                                    <span className="lbl text-[9px] px-1.5 py-0.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[var(--ink)]">
                                      Product: {sr.productId}
                                    </span>
                                  )}
                                  {sr.orderId && (
                                    <span className="lbl text-[9px] px-1.5 py-0.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[var(--ink)]">
                                      Order: {sr.orderId}
                                    </span>
                                  )}
                                  <span className="lbl text-[9px] text-[var(--muted)]">
                                    {new Date(sr.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <div className="text-[13.5px] font-medium">
                                  {sr.requesterName} ·{' '}
                                  <span className="text-[var(--muted)] font-normal">
                                    {sr.requesterEmail}
                                  </span>
                                </div>
                                <p className="text-[13px] text-[var(--ink)] m-0 leading-relaxed whitespace-pre-wrap">
                                  {sr.message}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <select
                                  value={sr.status}
                                  disabled={supportStatusBusyId === sr.id}
                                  aria-label={`Status for ${sr.ticketCode}`}
                                  onChange={async (e) => {
                                    const nextStatus = e.target.value as
                                      | 'open'
                                      | 'in_progress'
                                      | 'resolved';
                                    setSupportRequestsError('');
                                    setSupportStatusBusyId(sr.id);
                                    const res = await adminUpdateSupportRequestStatus({
                                      requestId: sr.id,
                                      supportStatus: nextStatus,
                                    });
                                    setSupportStatusBusyId(null);
                                    if (!res.ok) {
                                      setSupportRequestsError(
                                        res.error || 'Failed to update status.',
                                      );
                                      return;
                                    }
                                    await loadAdminSupportRequests();
                                  }}
                                  className="h-8 px-2 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                                >
                                  <option value="open">Open</option>
                                  <option value="in_progress">In Progress</option>
                                  <option value="resolved">Resolved</option>
                                </select>
                              </div>
                            </div>

                            {/* Admin Reply Composer */}
                            <div className="pt-2.5 border-t border-[var(--rule-soft)] space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                                  {sr.adminReply ? 'Admin Reply' : 'Compose Admin Reply'}
                                </span>
                                {sr.adminReply && (
                                  <span className="lbl text-[9px] text-[var(--muted)]">
                                    {sr.customerReadAt
                                      ? `Customer Read (${new Date(sr.customerReadAt).toLocaleDateString()})`
                                      : 'Unread by Customer'}
                                  </span>
                                )}
                              </div>
                              <textarea
                                rows={2}
                                value={supportReplyDrafts[sr.id] ?? ''}
                                onChange={(e) =>
                                  setSupportReplyDrafts((prev) => ({
                                    ...prev,
                                    [sr.id]: e.target.value,
                                  }))
                                }
                                placeholder="Write a response visible to this customer in their Vault Inbox..."
                                className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={
                                    supportReplyBusyId === sr.id ||
                                    !(supportReplyDrafts[sr.id] || '').trim()
                                  }
                                  onClick={async () => {
                                    const replyText = (supportReplyDrafts[sr.id] || '').trim();
                                    if (!replyText) return;
                                    setSupportRequestsError('');
                                    setSupportNotice('');
                                    setSupportReplyBusyId(sr.id);
                                    const res = await adminReplySupportRequest({
                                      requestId: sr.id,
                                      adminReply: replyText,
                                      supportStatus:
                                        sr.status === 'open' ? 'resolved' : sr.status,
                                    });
                                    setSupportReplyBusyId(null);
                                    if (!res.ok) {
                                      setSupportRequestsError(
                                        res.error || 'Failed to send reply.',
                                      );
                                      return;
                                    }
                                    setSupportNotice(`Reply saved for ${sr.ticketCode}.`);
                                    window.setTimeout(() => setSupportNotice(''), 3000);
                                    await loadAdminSupportRequests();
                                  }}
                                  className="h-8 px-4 bg-[var(--cobalt)] text-white lbl text-[9.5px] border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-50"
                                >
                                  {supportReplyBusyId === sr.id
                                    ? 'Sending...'
                                    : sr.adminReply
                                      ? 'Update Reply'
                                      : 'Send Reply & Resolve'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {!supabaseReady && supportTickets.length > 0 && (
                    <div className="space-y-3 pt-2">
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
                        disabled={cmsSaving}
                        className="h-9 px-4 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {cmsSaving ? 'Saving...' : editingFaqId ? 'Update FAQ' : 'Add FAQ'}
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

            {/* 7. CASHBACK COUPONS & REDEMPTIONS */}
            {activeTab === 'COUPONS' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="lbl text-[var(--cobalt)]">Test-Only Cashback Coupons</div>
                    <h3 className="font-serif-editorial text-2xl m-0">
                      Cashback Coupons ({coupons.length})
                    </h3>
                    <p className="text-[12px] text-[var(--muted)] m-0 mt-0.5">
                      Customers pay the full ToroPay checkout total; redemptions and cashback amounts are logged in test mode only (no UPI details collected, no real payouts initiated).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={couponsLoading}
                    onClick={() => void loadAdminCoupons()}
                    className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${couponsLoading ? 'animate-spin' : ''}`} />
                    <span>{couponsLoading ? 'Loading...' : 'Refresh Coupons'}</span>
                  </button>
                </div>

                {couponsError && (
                  <div
                    role="alert"
                    className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)]"
                  >
                    {couponsError}
                  </div>
                )}

                {couponNotice && (
                  <div className="p-3 bg-[var(--paper)] border border-[var(--cobalt)] text-[12.5px] text-[var(--cobalt)]">
                    {couponNotice}
                  </div>
                )}

                <form
                  onSubmit={handleSaveCouponSubmit}
                  className="p-5 bg-[var(--paper)] border border-[var(--rule)] space-y-3"
                >
                  <div className="lbl text-[var(--cobalt)]">
                    {editingCouponId ? 'Edit Cashback Coupon' : 'Create Cashback Coupon'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Coupon Code *
                      </label>
                      <input
                        type="text"
                        required
                        value={couponCodeInput}
                        onChange={(e) => setCouponCodeInput(e.target.value.toUpperCase())}
                        placeholder="AURAX10"
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Cashback (%) *
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={couponPercentInput}
                        onChange={(e) =>
                          setCouponPercentInput(
                            e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'),
                          )
                        }
                        placeholder="10"
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Max Total Redemptions *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={couponMaxRedemptionsInput}
                        onChange={(e) =>
                          setCouponMaxRedemptionsInput(e.target.value.replace(/[^0-9]/g, ''))
                        }
                        placeholder="100"
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Min Order Total (₹)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={couponMinInrInput}
                        onChange={(e) =>
                          setCouponMinInrInput(e.target.value.replace(/[^0-9]/g, ''))
                        }
                        placeholder="0"
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Expires At (Optional)
                      </label>
                      <input
                        type="datetime-local"
                        value={couponExpiresAtInput}
                        onChange={(e) => setCouponExpiresAtInput(e.target.value)}
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Description (Optional)
                      </label>
                      <input
                        type="text"
                        value={couponDescInput}
                        onChange={(e) => setCouponDescInput(e.target.value)}
                        placeholder="Test cashback promo description"
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-5 pt-1">
                    <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={couponOnePerCustomer}
                        onChange={(e) => setCouponOnePerCustomer(e.target.checked)}
                      />
                      <span>Limit 1 per customer</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={couponEnabled}
                        onChange={(e) => setCouponEnabled(e.target.checked)}
                      />
                      <span>Coupon Active / Enabled</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={couponBusy}
                      className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
                    >
                      {couponBusy
                        ? 'Saving...'
                        : editingCouponId
                          ? 'Update Coupon'
                          : 'Create Coupon'}
                    </button>
                    {editingCouponId && (
                      <button type="button" onClick={resetCouponForm} className="box lbl">
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                {/* Active Coupons List */}
                <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                  {coupons.length === 0 ? (
                    <div className="p-5 text-[13px] text-[var(--muted)]">
                      No cashback coupons configured yet.
                    </div>
                  ) : (
                    coupons.map((c) => (
                      <div
                        key={c.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[13.5px] text-[var(--cobalt)]">
                              {c.code}
                            </span>
                            <span className="lbl text-[9px] px-2 py-0.5 border border-[var(--cobalt)] text-[var(--cobalt)]">
                              {c.cashbackPercent}% Cashback
                            </span>
                            <span
                              className={`lbl text-[9px] px-2 py-0.5 border ${
                                c.enabled
                                  ? 'border-[#173A2B] text-[#173A2B]'
                                  : 'border-[var(--rule-soft)] text-[var(--muted)]'
                              }`}
                            >
                              {c.enabled ? 'Enabled' : 'Disabled'}
                            </span>
                          </div>
                          <div className="text-[12px] text-[var(--muted)]">
                            Redemptions: {c.successfulRedemptions} / {c.maxRedemptions}
                            {c.minPurchaseInr > 0 ? ` · Min ₹${c.minPurchaseInr}` : ''}
                            {c.onePerCustomer ? ' · 1/customer' : ''}
                            {c.expiresAt
                              ? ` · Expires ${new Date(c.expiresAt).toLocaleDateString()}`
                              : ''}
                          </div>
                          {c.description && (
                            <div className="text-[12px] text-[var(--ink)]">{c.description}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={couponBusy}
                            onClick={async () => {
                              setCouponBusy(true);
                              await adminUpsertCoupon({
                                couponId: c.id,
                                code: c.code,
                                cashbackPercent: c.cashbackPercent,
                                enabled: !c.enabled,
                                maxRedemptions: c.maxRedemptions,
                                onePerCustomer: c.onePerCustomer,
                                minPurchaseInr: c.minPurchaseInr,
                                expiresAt: c.expiresAt,
                                description: c.description,
                              });
                              setCouponBusy(false);
                              await loadAdminCoupons();
                            }}
                            className="box lbl"
                          >
                            {c.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCouponId(c.id);
                              setCouponCodeInput(c.code);
                              setCouponPercentInput(String(c.cashbackPercent));
                              setCouponMaxRedemptionsInput(String(c.maxRedemptions || 100));
                              setCouponMinInrInput(String(c.minPurchaseInr || 0));
                              setCouponExpiresAtInput(
                                c.expiresAt
                                  ? new Date(c.expiresAt).toISOString().slice(0, 16)
                                  : '',
                              );
                              setCouponOnePerCustomer(Boolean(c.onePerCustomer));
                              setCouponEnabled(c.enabled);
                              setCouponDescInput(c.description || '');
                            }}
                            className="box lbl"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={couponBusy}
                            onClick={async () => {
                              setCouponBusy(true);
                              const res = await adminDeleteCoupon(c.id);
                              setCouponBusy(false);
                              if (!res.ok) {
                                setCouponsError(res.error || 'Failed to delete coupon.');
                              } else {
                                if (editingCouponId === c.id) resetCouponForm();
                                await loadAdminCoupons();
                              }
                            }}
                            className="box lbl text-[var(--vermilion)]"
                          >
                            Del
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Recent Redemptions */}
                <div className="space-y-2.5">
                  <div className="lbl text-[var(--cobalt)]">
                    Cashback Redemptions Log ({redemptions.length})
                  </div>
                  {redemptions.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--muted)] m-0">
                      No coupon redemptions recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                      {redemptions.map((r) => (
                        <div
                          key={r.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="lbl text-[var(--cobalt)]">{r.orderId}</span>
                              <span className="font-mono font-semibold">{r.couponCode}</span>
                              <span>
                                {r.cashbackPercent}% ({formatInrExact(r.cashbackAmountInr)})
                              </span>
                            </div>
                            <div className="text-[var(--muted)]">
                              Test Mode · Paid ₹{Math.round(r.paidAmountInr).toLocaleString('en-IN')}
                              {r.payoutReference ? ` · Ref: ${r.payoutReference}` : ''}
                            </div>
                          </div>
                          <span className="lbl text-[9px] px-2 py-0.5 border border-[var(--rule-soft)] capitalize shrink-0">
                            {r.cashbackStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 8. PRIVATE CUSTOMER INBOX MESSAGES */}
            {activeTab === 'MESSAGES' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="lbl text-[var(--cobalt)]">Private Customer Inbox</div>
                    <h3 className="font-serif-editorial text-2xl m-0">
                      Direct Account Messages ({adminMessages.length})
                    </h3>
                    <p className="text-[12px] text-[var(--muted)] m-0 mt-0.5">
                      Send private account notifications directly into a verified customer&apos;s Library → Inbox tab.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={messagesLoading}
                    onClick={() => void loadAdminMessages()}
                    className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${messagesLoading ? 'animate-spin' : ''}`} />
                    <span>{messagesLoading ? 'Loading...' : 'Refresh Messages'}</span>
                  </button>
                </div>

                {messagesError && (
                  <div
                    role="alert"
                    className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)]"
                  >
                    {messagesError}
                  </div>
                )}

                {messageNotice && (
                  <div className="p-3 bg-[var(--paper)] border border-[var(--cobalt)] text-[12.5px] text-[var(--cobalt)]">
                    {messageNotice}
                  </div>
                )}

                <form
                  onSubmit={handleSendMessageSubmit}
                  className="p-5 bg-[var(--paper)] border border-[var(--rule)] space-y-3"
                >
                  <div className="lbl text-[var(--cobalt)]">Send New Message</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Filter Customers
                      </label>
                      <input
                        type="text"
                        value={recipientFilter}
                        onChange={(e) => setRecipientFilter(e.target.value)}
                        placeholder="Search by customer email or name..."
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      />
                    </div>
                    <div>
                      <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                        Recipient Account *
                      </label>
                      <select
                        required
                        value={selectedRecipientUserId}
                        onChange={(e) => setSelectedRecipientUserId(e.target.value)}
                        className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                      >
                        <option value="">Select customer...</option>
                        {effectiveCustomers
                          .filter((c) => {
                            if (!c.userId) return false;
                            const q = recipientFilter.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              c.email.toLowerCase().includes(q) ||
                              c.name.toLowerCase().includes(q)
                            );
                          })
                          .map((c) => (
                            <option key={c.userId} value={c.userId}>
                              {c.name} ({c.email})
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Subject *
                    </label>
                    <input
                      type="text"
                      required
                      value={msgSubject}
                      onChange={(e) => setMsgSubject(e.target.value)}
                      placeholder="e.g. Order update or Bonus Edition access"
                      className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Message Body *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={msgBody}
                      onChange={(e) => setMsgBody(e.target.value)}
                      placeholder="Write a clear message visible only inside this customer's Inbox..."
                      className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={messageBusy}
                    className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
                  >
                    {messageBusy ? 'Sending...' : 'Send Message to Customer'}
                  </button>
                </form>

                {/* Sent Messages Log */}
                <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                  {adminMessages.length === 0 ? (
                    <div className="p-5 text-[13px] text-[var(--muted)]">
                      No direct customer messages sent yet.
                    </div>
                  ) : (
                    adminMessages.map((msg) => {
                      const recip = effectiveCustomers.find(
                        (c) => c.userId === msg.recipientUserId,
                      );
                      const isEditing = editingMessageId === msg.id;
                      return (
                        <div key={msg.id} className="p-4 space-y-2">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                                  To: {recip ? `${recip.name} (${recip.email})` : msg.recipientUserId}
                                </span>
                                <span
                                  className={`lbl text-[8.5px] px-1.5 py-0.5 border ${
                                    msg.readAt
                                      ? 'border-[#173A2B] text-[#173A2B]'
                                      : 'border-[var(--vermilion)] text-[var(--vermilion)]'
                                  }`}
                                >
                                  {msg.readAt
                                    ? `Read ${new Date(msg.readAt).toLocaleDateString()}`
                                    : 'Unread'}
                                </span>
                                <span className="text-[11px] text-[var(--muted)]">
                                  Sent {new Date(msg.createdAt).toLocaleString()}
                                </span>
                              </div>
                              {!isEditing && (
                                <>
                                  <div className="font-medium text-[13.5px]">{msg.subject}</div>
                                  <p className="text-[12.5px] text-[var(--muted)] m-0 whitespace-pre-line">
                                    {msg.body}
                                  </p>
                                </>
                              )}
                            </div>

                            {!isEditing && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMessageId(msg.id);
                                    setEditMsgSubject(msg.subject);
                                    setEditMsgBody(msg.body);
                                  }}
                                  className="box lbl"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={messageBusy}
                                  onClick={async () => {
                                    setMessageBusy(true);
                                    const res = await adminDeleteCustomerMessage(msg.id);
                                    setMessageBusy(false);
                                    if (!res.ok) {
                                      setMessagesError(
                                        res.error || 'Failed to delete message.',
                                      );
                                    } else {
                                      await loadAdminMessages();
                                    }
                                  }}
                                  className="box lbl text-[var(--vermilion)]"
                                >
                                  Del
                                </button>
                              </div>
                            )}
                          </div>

                          {isEditing && (
                            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-2">
                              <input
                                type="text"
                                value={editMsgSubject}
                                onChange={(e) => setEditMsgSubject(e.target.value)}
                                className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                              />
                              <textarea
                                rows={2}
                                value={editMsgBody}
                                onChange={(e) => setEditMsgBody(e.target.value)}
                                className="w-full p-2 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={messageBusy}
                                  onClick={async () => {
                                    setMessageBusy(true);
                                    const res = await adminUpdateCustomerMessage({
                                      messageId: msg.id,
                                      subject: editMsgSubject.trim(),
                                      body: editMsgBody.trim(),
                                    });
                                    setMessageBusy(false);
                                    if (!res.ok) {
                                      setMessagesError(
                                        res.error || 'Failed to update message.',
                                      );
                                    } else {
                                      setEditingMessageId(null);
                                      await loadAdminMessages();
                                    }
                                  }}
                                  className="h-8 px-3 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer"
                                >
                                  Save Changes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingMessageId(null)}
                                  className="box lbl"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
