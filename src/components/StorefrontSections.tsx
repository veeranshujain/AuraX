import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Check,
  ChevronDown,
  Crown,
  Download,
  Flame,
  Heart,
  HelpCircle,
  Mail,
  Plus,
  Search,
  Send,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  CATEGORY_DEFINITIONS,
  CRAFT_PILLARS,
  Category,
  Currency,
  FaqItem,
  Product,
  SiteContent,
  TESTIMONIALS,
  buildProductWhatsAppShareUrl,
  formatDisplayRating,
  formatDynamicCopyright,
  formatInrPrice,
  getBasePriceInr,
  getEffectivePriceInr,
} from '../data/products';
import { HomepageInsightsConfig } from '../data/insights';
import { type StorefrontSectionKey, normalizeSectionOrder } from '../data/upgradeDefaults';
import { OrderRecord, OwnedEdition } from '../utils/storage';
import { ProductTextures } from '../utils/textures';
import { getBookCoverAspectRatio, useCoverAspectRatios } from '../utils/coverAspect';
import { EditTarget, EditableWrapper } from './EditableOverlay';
import { type ComplianceDocType } from './ComplianceUi';
import { runAiSemanticSearch } from '../utils/aiStudio';
import {
  AnimatedHairline,
  InteractiveTiltSurface,
  RevealBlock,
  StaggerGrid,
  StaggerItem,
} from './CinematicMotion';

const CONTACT_TOKEN_RE =
  /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\+?\d(?:[\d\s()-]{6,})\d)/g;

function renderTextWithLinks(text: string): React.ReactNode {
  if (!text) return text;
  const parts = text.split(CONTACT_TOKEN_RE);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(part)) {
      return (
        <a
          key={`mail-${idx}`}
          href={`mailto:${part}`}
          onClick={(e) => e.stopPropagation()}
          className="text-[var(--cobalt)] underline decoration-[var(--cobalt)]/45 hover:decoration-[var(--cobalt)]"
        >
          {part}
        </a>
      );
    }
    const digitsOnly = part.replace(/\D/g, '');
    if (digitsOnly.length >= 7 && digitsOnly.length <= 15 && /[+\s()-]/.test(part)) {
      const telTarget = part.trim().startsWith('+') ? `+${digitsOnly}` : digitsOnly;
      return (
        <a
          key={`tel-${idx}`}
          href={`tel:${telTarget}`}
          onClick={(e) => e.stopPropagation()}
          className="text-[var(--cobalt)] underline decoration-[var(--cobalt)]/45 hover:decoration-[var(--cobalt)]"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={`txt-${idx}`}>{part}</React.Fragment>;
  });
}

interface StorefrontSectionsProps {
  products: Product[];
  textures: Record<string, ProductTextures>;
  currency: Currency;
  bag: Record<string, number>;
  wishlist: string[];
  library: OwnedEdition[];
  orders?: OrderRecord[];
  isSignedIn?: boolean;
  siteContent: SiteContent;
  insights: HomepageInsightsConfig;
  faqs: FaqItem[];
  editMode?: boolean;
  onEditTarget?: (target: EditTarget) => void;
  onInspect: (productId: string, originRect: DOMRect | null) => void;
  onFocusOnShelf: (productId: string) => void;
  onAddToBag: (productId: string) => void;
  onToggleWishlist: (productId: string) => void;
  onDownloadOwned: (edition: OwnedEdition) => void;
  onSubmitSupportTicket: (ticket: {
    name: string;
    email: string;
    topic: string;
    message: string;
    productId?: string | null;
    orderId?: string | null;
  }) => Promise<{ ok: boolean; ticketCode?: string; error?: string }> | void;
  onNavigateSection?: (sectionId: string) => void;
  livePurchasedTodayCount?: number | null;
  consultancyNode?: React.ReactNode;
  aiWorkspaceNode?: React.ReactNode;
  extraAfterCatalog?: React.ReactNode;
  onOpenComplianceDoc?: (doc: ComplianceDocType) => void;
}

type SortMode = 'FEATURED' | 'PRICE_ASC' | 'PRICE_DESC';
type HighlightLane = 'FEATURED' | 'TRENDING' | 'NEW' | 'RECOMMENDED' | 'PREMIUM';

export const StorefrontSections: React.FC<StorefrontSectionsProps> = ({
  products,
  textures,
  currency: _currency,
  bag,
  wishlist,
  library,
  orders = [],
  isSignedIn = false,
  siteContent,
  insights,
  faqs,
  editMode = false,
  onEditTarget,
  onInspect,
  onFocusOnShelf,
  onAddToBag,
  onToggleWishlist,
  onDownloadOwned,
  onSubmitSupportTicket,
  onNavigateSection,
  livePurchasedTodayCount,
  consultancyNode,
  aiWorkspaceNode,
  extraAfterCatalog,
  onOpenComplianceDoc,
}) => {
  const [highlightLane, setHighlightLane] = useState<HighlightLane>('FEATURED');
  const [filterCat, setFilterCat] = useState<Category>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [semanticEnabled, setSemanticEnabled] = useState(false);
  const [semanticRankedIds, setSemanticRankedIds] = useState<string[] | null>(null);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('FEATURED');
  const CATALOG_PAGE_SIZE = 6;
  const [visibleCount, setVisibleCount] = useState<number>(CATALOG_PAGE_SIZE);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [showWorkEmailNote, setShowWorkEmailNote] = useState(false);

  const sectionVis = siteContent.sectionVisibility;
  const sectionOrder = useMemo(
    () => normalizeSectionOrder(sectionVis?.sectionOrder),
    [sectionVis?.sectionOrder],
  );
  const canSemanticSearch = Boolean(
    siteContent.aiSettings?.enabled !== false &&
      siteContent.aiSettings?.semanticSearchEnabled !== false,
  );
  const coverRatios = useCoverAspectRatios(
    useMemo(() => products.map((p) => p.coverImageUrl), [products]),
  );

  // Support request form state
  const [ticketName, setTicketName] = useState('');
  const [ticketEmail, setTicketEmail] = useState('');
  const [ticketTopic, setTicketTopic] = useState('Purchase & Checkout');
  const [ticketProductId, setTicketProductId] = useState('');
  const [ticketOrderId, setTicketOrderId] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');
  const [ticketError, setTicketError] = useState('');
  const [ticketSent, setTicketSent] = useState(false);
  const [ticketSubmitting, setTicketSubmitting] = useState(false);
  const [submittedTicketCode, setSubmittedTicketCode] = useState('');

  const wishlistSet = useMemo(() => new Set(wishlist), [wishlist]);

  const ownedByProductId = useMemo(() => {
    const map: Record<string, OwnedEdition> = {};
    for (const item of library) {
      map[item.productId] = item;
    }
    return map;
  }, [library]);

  const categoryCounts = useMemo(() => {
    const counts: Record<Category, number> = {
      ALL: products.length,
      EBOOKS: 0,
      NOTES: 0,
      TEMPLATES: 0,
      COURSES: 0,
      SOFTWARE: 0,
      CERTIFICATES: 0,
      BUNDLES: 0,
      PREMIUM: 0,
    };
    for (const p of products) {
      if (counts[p.category] !== undefined) {
        counts[p.category] += 1;
      }
    }
    return counts;
  }, [products]);

  const highlightProducts = useMemo(() => {
    let list: Product[] = [];
    if (highlightLane === 'FEATURED') {
      list = products.filter((p) => p.featured);
    } else if (highlightLane === 'TRENDING') {
      list = products.filter((p) => p.trending);
    } else if (highlightLane === 'NEW') {
      list = products.filter((p) => p.isNew);
    } else if (highlightLane === 'RECOMMENDED') {
      list = products.filter((p) => p.recommended);
    } else {
      list = products.filter((p) => p.category === 'PREMIUM');
    }
    if (list.length === 0) list = products.slice(0, 3);
    return list.slice(0, 3);
  }, [products, highlightLane]);

  const premiumShowcaseItems = useMemo(
    () => products.filter((p) => p.category === 'PREMIUM'),
    [products],
  );

  useEffect(() => {
    if (!semanticEnabled || !canSemanticSearch) {
      setSemanticRankedIds(null);
      setSemanticError(null);
      return;
    }
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSemanticRankedIds(null);
      return;
    }
    let cancelled = false;
    const handle = window.setTimeout(() => {
      setSemanticLoading(true);
      setSemanticError(null);
      void runAiSemanticSearch(q).then((res) => {
        if (cancelled) return;
        setSemanticLoading(false);
        if (!res.ok || !res.rankedIds) {
          setSemanticRankedIds(null);
          setSemanticError(res.error || 'Semantic search unavailable right now.');
          return;
        }
        setSemanticRankedIds(res.rankedIds);
      });
    }, 360);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [semanticEnabled, canSemanticSearch, searchQuery]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const semanticRankMap = semanticRankedIds
      ? new Map<string, number>(semanticRankedIds.map((id, idx) => [id, idx]))
      : null;

    const list = products.filter((p) => {
      if (filterCat !== 'ALL' && p.category !== filterCat) return false;
      if (!q) return true;
      if (semanticRankMap && semanticRankMap.size > 0) {
        return semanticRankMap.has(p.id);
      }
      return (
        p.title.toLowerCase().includes(q) ||
        (p.subtitle || '').toLowerCase().includes(q) ||
        (p.author || '').toLowerCase().includes(q) ||
        p.editionLine.toLowerCase().includes(q) ||
        p.synopsis.toLowerCase().includes(q) ||
        (p.shortDescription || '').toLowerCase().includes(q) ||
        (p.fullDescription || '').toLowerCase().includes(q) ||
        p.shortFormat.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        (p.subcategory || '').toLowerCase().includes(q) ||
        (p.tags || []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
    if (semanticRankMap && semanticRankMap.size > 0 && sortMode === 'FEATURED') {
      return [...list].sort(
        (a, b) => (semanticRankMap.get(a.id) ?? 999) - (semanticRankMap.get(b.id) ?? 999),
      );
    }
    if (sortMode === 'PRICE_ASC') {
      return [...list].sort((a, b) => getEffectivePriceInr(a) - getEffectivePriceInr(b));
    }
    if (sortMode === 'PRICE_DESC') {
      return [...list].sort((a, b) => getEffectivePriceInr(b) - getEffectivePriceInr(a));
    }
    return list;
  }, [products, filterCat, searchQuery, sortMode, semanticRankedIds]);

  useEffect(() => {
    setVisibleCount(CATALOG_PAGE_SIZE);
  }, [filterCat, searchQuery, sortMode]);

  const displayedProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount],
  );
  const remainingCatalogCount = Math.max(0, filteredProducts.length - displayedProducts.length);
  const workWithUsEmail = (siteContent.workWithUsEmail || '').trim();

  const targetPurchasedToday =
    typeof livePurchasedTodayCount === 'number' && livePurchasedTodayCount >= 0
      ? livePurchasedTodayCount
      : insights.purchasedTodayCount;

  const [purchasedTodayCount, setPurchasedTodayCount] = useState<number>(targetPurchasedToday);
  const purchasedTodayRef = useRef<HTMLDivElement | null>(null);
  const counterAnimatedRef = useRef(false);

  const topRatedItems = useMemo(() => {
    const resolved: {
      index: number;
      product: Product;
      rating: number;
      reviewCount: number;
      reviewer: string;
      reviewQuote: string;
    }[] = [];

    insights.topRatedItems.forEach((item, index) => {
      const match = products.find((p) => p.id === item.productId) || products[index % Math.max(1, products.length)];
      if (match) {
        resolved.push({
          index,
          product: match,
          rating: item.rating,
          reviewCount: item.reviewCount,
          reviewer: item.reviewer,
          reviewQuote: item.reviewQuote,
        });
      }
    });

    return resolved;
  }, [products, insights.topRatedItems]);

  const bestsellerProduct = useMemo(() => {
    return (
      products.find((p) => p.id === insights.bestsellerProductId) ||
      products[0] ||
      null
    );
  }, [products, insights.bestsellerProductId]);

  useEffect(() => {
    if (counterAnimatedRef.current) {
      setPurchasedTodayCount(targetPurchasedToday);
    }
  }, [targetPurchasedToday]);

  useEffect(() => {
    const el = purchasedTodayRef.current;
    if (!el || counterAnimatedRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPurchasedTodayCount(targetPurchasedToday);
      counterAnimatedRef.current = true;
      return;
    }

    let rafId = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || counterAnimatedRef.current) return;
        counterAnimatedRef.current = true;
        observer.disconnect();

        const to = targetPurchasedToday;
        const from = Math.max(0, Math.round(to * 0.72));
        const duration = 1150;
        const start = performance.now();

        const tick = (now: number) => {
          const progress = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - progress, 3);
          setPurchasedTodayCount(Math.round(from + (to - from) * eased));
          if (progress < 1) {
            rafId = window.requestAnimationFrame(tick);
          }
        };

        setPurchasedTodayCount(from);
        rafId = window.requestAnimationFrame(tick);
      },
      { threshold: 0.25 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [targetPurchasedToday]);

  const handleQuickAdd = (productId: string) => {
    onAddToBag(productId);
    setJustAddedId(productId);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === productId ? null : curr));
    }, 1100);
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ticketSubmitting) return;
    const cleanName = ticketName.trim();
    const cleanEmail = ticketEmail.trim();
    const cleanMsg = ticketMsg.trim();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

    if (cleanName.length < 2) {
      setTicketError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!validEmail) {
      setTicketError('Please enter a valid email address.');
      return;
    }
    if (cleanMsg.length < 5) {
      setTicketError('Please describe your request or order ID (at least 5 characters).');
      return;
    }

    setTicketError('');
    setTicketSent(false);
    setSubmittedTicketCode('');
    setTicketSubmitting(true);
    try {
      const res = await onSubmitSupportTicket({
        name: cleanName,
        email: cleanEmail,
        topic: ticketTopic,
        message: cleanMsg,
        productId: ticketProductId.trim() || null,
        orderId: ticketOrderId.trim() || null,
      });
      if (res && !res.ok) {
        setTicketError(res.error || 'Could not submit support request. Please try again.');
        return;
      }
      setTicketName('');
      setTicketEmail('');
      setTicketProductId('');
      setTicketOrderId('');
      setTicketMsg('');
      setSubmittedTicketCode(res?.ticketCode || '');
      setTicketSent(true);
      window.setTimeout(() => setTicketSent(false), 7000);
    } finally {
      setTicketSubmitting(false);
    }
  };

  const renderProductCard = (product: Product, index = 0) => {
    const tex = textures[product.id];
    const owned = ownedByProductId[product.id];
    const inBagQty = bag[product.id] || 0;
    const justAdded = justAddedId === product.id;
    const isSaved = wishlistSet.has(product.id);
    const isPremium = product.category === 'PREMIUM';
    const isAvailable = product.available !== false;
    const effectiveInr = getEffectivePriceInr(product);
    const baseInr = getBasePriceInr(product);
    const hasDiscount = Boolean(product.discountPercent && product.discountPercent > 0 && baseInr > effectiveInr);
    const ratingBadgeText = formatDisplayRating(product.displayRating);

    return (
      <RevealBlock key={product.id} delay={(index % 3) * 0.055} yOffset={22} className="h-full">
        <InteractiveTiltSurface isPremium={isPremium} className="h-full">
          <article
            className={`group h-full flex flex-col justify-between ${
              isPremium
                ? 'premium-card'
                : 'card-3d pb-6 border-b border-[var(--rule-soft)]'
            }`}
          >
            {isPremium && <div className="premium-foil" aria-hidden="true" />}

        <div>
          {/* Cover Frame */}
          <div
            className={`relative p-5 pt-12 sm:p-8 sm:pt-12 flex flex-col items-center justify-center mb-5 overflow-hidden ${
              isPremium
                ? 'bg-[#100F0D] border border-[#D8B66B]/30'
                : 'bg-[var(--sheet)] border border-[var(--rule-soft)]'
            }`}
          >
            {(ratingBadgeText || editMode) && (
              <div className="mb-2.5 flex justify-center relative z-[1]">
                <EditableWrapper
                  active={editMode}
                  label={`${product.title} Display Rating`}
                  badgePosition="inline"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'PRODUCT_RATING',
                      productId: product.id,
                      label: `${product.title} Rating`,
                    })
                  }
                >
                  {ratingBadgeText ? (
                    <div
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 border text-[11px] font-medium tabular-nums tracking-wide ${
                        isPremium
                          ? 'bg-[#171614]/95 border-[#D8B66B]/60 text-[#E7C983]'
                          : 'bg-[var(--paper)]/95 border-[var(--rule-soft)] text-[var(--ink)]'
                      }`}
                      aria-label={`Rated ${ratingBadgeText} out of 5`}
                    >
                      <Star
                        className={`w-3 h-3 fill-current ${
                          isPremium ? 'text-[#D8B66B]' : 'text-[var(--cobalt)]'
                        }`}
                      />
                      <span>{ratingBadgeText}</span>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 border border-dashed border-[var(--cobalt)]/45 text-[9.5px] lbl text-[var(--cobalt)]">
                      + Set Rating
                    </span>
                  )}
                </EditableWrapper>
              </div>
            )}

            <div className="w-[46%] max-w-[160px] sm:w-[58%] sm:max-w-[200px]">
              <EditableWrapper
                active={editMode}
                label={`${product.title} Cover Image`}
                className="w-full"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'PRODUCT_IMAGE',
                    productId: product.id,
                    label: `${product.title} Cover Image`,
                    currentUrl: product.coverImageUrl,
                  })
                }
              >
                <button
                  type="button"
                  onClick={(e) => {
                    const img = e.currentTarget.querySelector('img');
                    onInspect(product.id, img ? img.getBoundingClientRect() : null);
                  }}
                  className="block w-full aspect-[474/900] overflow-hidden cursor-pointer transition-transform duration-500 ease-out group-hover:-translate-y-2 group-hover:rotate-[-1.8deg] bg-transparent border-0 p-0 shadow-[0_24px_44px_-18px_rgba(12,10,8,0.55)]"
                  style={{
                    aspectRatio: product.coverImageUrl
                      ? String(getBookCoverAspectRatio(product.coverImageUrl, coverRatios))
                      : '474 / 900',
                    backgroundColor: product.coverBgColor || undefined,
                  }}
                  aria-label={`Inspect ${product.title}`}
                >
                  {(product.coverImageUrl || tex?.coverUrl) && (
                    <img
                      src={product.coverImageUrl || tex.coverUrl}
                      alt={`${product.title} cover`}
                      className={`w-full h-full ${product.coverImageUrl ? 'object-contain' : 'object-cover'}`}
                      loading="lazy"
                    />
                  )}
                </button>
              </EditableWrapper>
            </div>

            {/* Top Badges */}
            <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
              {isPremium && (
                <span className="h-6 px-2 bg-[#171614] border border-[#D8B66B]/70 text-[#E7C983] lbl text-[9px] inline-flex items-center gap-1">
                  <Crown className="w-2.5 h-2.5" />
                  <span>Reserve</span>
                </span>
              )}
              {product.bestseller && (
                <span className="h-6 px-2 bg-[var(--cobalt)] text-white lbl text-[9px] inline-flex items-center gap-1">
                  <Award className="w-2.5 h-2.5" />
                  <span>Bestseller</span>
                </span>
              )}
              {hasDiscount && (
                <span className="h-6 px-2 bg-[var(--vermilion)] text-white lbl text-[9px] inline-flex items-center">
                  -{product.discountPercent}%
                </span>
              )}
              {!isAvailable && (
                <span className="h-6 px-2 bg-[var(--ink)] text-[var(--paper)] lbl text-[9px] inline-flex items-center">
                  Sold Out
                </span>
              )}
            </div>

            {/* Top-Right Shelf & Wishlist Controls */}
            <div className="absolute top-3 right-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                title={isSaved ? 'Remove from Wishlist' : 'Save to Wishlist'}
                aria-label={isSaved ? `Remove ${product.title} from wishlist` : `Save ${product.title} to wishlist`}
                className={`h-7 w-7 flex items-center justify-center border cursor-pointer transition-colors ${
                  isSaved
                    ? 'bg-[var(--vermilion)] border-[var(--vermilion)] text-white'
                    : isPremium
                      ? 'bg-[#1b1916]/90 border-[#D8B66B]/45 text-[#E7C983] hover:bg-[#D8B66B] hover:text-[#151412]'
                      : 'bg-[var(--paper)]/90 border-[var(--rule-soft)] text-[var(--ink)] hover:border-[var(--vermilion)] hover:text-[var(--vermilion)]'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => onFocusOnShelf(product.id)}
                title="View on 3D shelf"
                className={`h-7 px-2.5 border lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  isPremium
                    ? 'bg-[#1b1916]/90 border-[#D8B66B]/45 text-[#E7C983] hover:bg-[#D8B66B] hover:text-[#151412]'
                    : 'bg-[var(--paper)]/90 border-[var(--rule-soft)] text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]'
                }`}
              >
                <span>3D Shelf</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Clean Editorial Metadata */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
            <span className={`lbl ${isPremium ? 'text-[#D8B66B]' : 'text-[var(--cobalt)]'}`}>
              {product.categoryLabel} · {product.shortFormat}
            </span>
            <div className="flex items-baseline gap-1.5">
              {hasDiscount && (
                <span
                  className={`text-xs line-through tabular-nums ${
                    isPremium ? 'text-[#9b9384]' : 'text-[var(--muted)]'
                  }`}
                >
                  {formatInrPrice(baseInr)}
                </span>
              )}
              <span
                className={`font-serif-editorial text-2xl tabular-nums ${
                  isPremium ? 'text-[#F4EFE4]' : 'text-[var(--ink)]'
                }`}
              >
                {formatInrPrice(effectiveInr)}
              </span>
            </div>
          </div>

          <EditableWrapper
            active={editMode}
            label={`${product.title} Title`}
            onEdit={() =>
              onEditTarget?.({
                kind: 'PRODUCT_TEXT',
                productId: product.id,
                field: 'title',
                label: 'Edition Title',
                value: product.title,
              })
            }
          >
            <h3 className="font-serif-editorial text-2xl tracking-tight leading-snug m-0 mb-1">
              <button
                type="button"
                onClick={(e) => onInspect(product.id, e.currentTarget.getBoundingClientRect())}
                className={`text-left bg-transparent border-0 p-0 cursor-pointer transition-colors ${
                  isPremium
                    ? 'text-[#F4EFE4] hover:text-[#E7C983]'
                    : 'text-[var(--ink)] hover:text-[var(--cobalt)]'
                }`}
              >
                {product.title}
              </button>
            </h3>
          </EditableWrapper>

          <EditableWrapper
            active={editMode}
            label={`${product.title} Description`}
            onEdit={() =>
              onEditTarget?.({
                kind: 'PRODUCT_TEXT',
                productId: product.id,
                field: 'synopsis',
                label: `${product.title} Synopsis`,
                value: product.synopsis,
                multiline: true,
              })
            }
          >
            <p
              className={`text-[13.5px] leading-relaxed m-0 mb-5 line-clamp-2 ${
                isPremium ? 'text-[#B6AF9F]' : 'text-[var(--muted)]'
              }`}
            >
              {product.shortDescription || product.synopsis}
            </p>
          </EditableWrapper>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={!isAvailable}
            onClick={() => handleQuickAdd(product.id)}
            className={`flex-1 h-9 px-3 lbl inline-flex items-center justify-center gap-1.5 border transition-colors ${
              !isAvailable
                ? 'bg-transparent border-[var(--rule-soft)] text-[var(--muted)] cursor-not-allowed'
                : justAdded
                  ? 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white cursor-pointer'
                  : isPremium
                    ? 'bg-[#D8B66B] border-[#D8B66B] text-[#151412] hover:bg-[#F4EFE4] hover:border-[#F4EFE4] cursor-pointer'
                    : 'bg-[var(--ink)] border-[var(--ink)] text-[var(--paper)] hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)] cursor-pointer'
            }`}
          >
            {!isAvailable ? (
              <span>Unavailable</span>
            ) : justAdded ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Added to Cart</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>{inBagQty > 0 ? `Add Another (${inBagQty})` : 'Add to Cart'}</span>
              </>
            )}
          </button>

          {owned ? (
            <button
              type="button"
              onClick={() => onDownloadOwned(owned)}
              className={`h-9 px-3 border lbl inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                isPremium
                  ? 'border-[#D8B66B] text-[#E7C983] hover:bg-[#D8B66B] hover:text-[#151412]'
                  : 'border-[var(--cobalt)] text-[var(--cobalt)] hover:bg-[var(--cobalt)] hover:text-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Owned</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                const article = e.currentTarget.closest('article');
                const img = article?.querySelector('img');
                onInspect(product.id, img ? img.getBoundingClientRect() : null);
              }}
              className={`h-9 px-3 border lbl cursor-pointer transition-colors ${
                isPremium
                  ? 'border-[#D8B66B]/50 text-[#F4EFE4] hover:bg-[#D8B66B] hover:text-[#151412]'
                  : 'border-[var(--rule)] text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]'
              }`}
            >
              Inspect
            </button>
          )}

          <a
            href={buildProductWhatsAppShareUrl(product)}
            target="_blank"
            rel="noopener noreferrer"
            title={`Share ${product.title} on WhatsApp`}
            aria-label={`Share ${product.title} on WhatsApp`}
            className={`h-9 px-2.5 border lbl inline-flex items-center justify-center gap-1 no-underline transition-colors ${
              isPremium
                ? 'border-[#D8B66B]/45 text-[#E7C983] hover:bg-[#D8B66B] hover:text-[#151412]'
                : 'border-[var(--rule)] text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline text-[9.5px]">Share</span>
          </a>
        </div>
          </article>
        </InteractiveTiltSurface>
      </RevealBlock>
    );
  };

  const renderSectionByKey = (key: StorefrontSectionKey): React.ReactNode => {
    switch (key) {
      case 'highlights':
        if (sectionVis?.showHighlights === false) return null;
        return (
      <section
        id="home-highlights"
        className="max-w-[1380px] mx-auto px-5 sm:px-8 pt-20 pb-16 border-t border-[var(--rule-soft)]"
      >
        <RevealBlock>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8">
          <div>
            <p className="lbl text-[var(--cobalt)] mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Curated Spotlights</span>
            </p>
            <EditableWrapper
              active={editMode}
              label="Featured Section Heading"
              onEdit={() =>
                onEditTarget?.({
                  kind: 'SITE_CONTENT',
                  field: 'featuredHeading',
                  label: 'Featured Section Heading',
                  value: siteContent.featuredHeading || 'Featured & Trending',
                })
              }
            >
              <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0">
                {siteContent.featuredHeading || 'Featured & Trending'}
              </h2>
            </EditableWrapper>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'FEATURED', label: 'Featured' },
                { id: 'TRENDING', label: 'Trending' },
                { id: 'NEW', label: 'New Arrivals' },
                { id: 'RECOMMENDED', label: 'Recommended' },
                { id: 'PREMIUM', label: 'Premium Reserve' },
              ] as { id: HighlightLane; label: string }[]
            ).map((lane) => {
              const active = highlightLane === lane.id;
              return (
                <button
                  key={lane.id}
                  type="button"
                  onClick={() => setHighlightLane(lane.id)}
                  className={`h-7 px-3 border lbl cursor-pointer transition-colors ${
                    active
                      ? lane.id === 'PREMIUM'
                        ? 'bg-[#171614] border-[#D8B66B] text-[#E7C983]'
                        : 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white'
                      : 'bg-transparent border-[var(--rule-soft)] text-[var(--ink)] hover:border-[var(--ink)]'
                  }`}
                >
                  {lane.label}
                </button>
              );
            })}
          </div>
          </div>
          <AnimatedHairline />
        </RevealBlock>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-10">
          {highlightProducts.map((p, idx) => renderProductCard(p, idx))}
        </div>

        {/* Dedicated Premium Reserve Architectural Callout */}
        {premiumShowcaseItems.length > 0 && (
          <RevealBlock delay={0.08} className="mt-14">
            <InteractiveTiltSurface isPremium>
              <div className="premium-banner p-5 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
                <div className="premium-foil" aria-hidden="true" />
                <div className="max-w-2xl relative z-10">
                  <div className="lbl text-[#D8B66B] mb-2 inline-flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5" />
                    <span>Private Reserve · Collector Editions</span>
                  </div>
                  <h3 className="font-serif-editorial text-3xl sm:text-4xl text-[#F4EFE4] m-0 mb-2.5 leading-tight">
                    AuraX Premium Reserve Collection
                  </h3>
                  <p className="text-[14.5px] leading-relaxed text-[#B6AF9F] m-0">
                    Complete foundry vaults, multi-brand studio licenses, and full source-code editions bound in obsidian & brushed gold.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 relative z-10">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterCat('PREMIUM');
                      document.getElementById('catalog-grid')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="h-10 px-5 bg-[#D8B66B] text-[#151412] border border-[#D8B66B] lbl cursor-pointer hover:bg-[#F4EFE4] hover:border-[#F4EFE4] transition-colors"
                  >
                    Explore Premium ({premiumShowcaseItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspect(premiumShowcaseItems[0].id, null)}
                    className="h-10 px-5 bg-transparent text-[#F4EFE4] border border-[#D8B66B]/60 lbl cursor-pointer hover:bg-[#D8B66B] hover:text-[#151412] transition-colors"
                  >
                    Inspect Flagship
                  </button>
                </div>
              </div>
            </InteractiveTiltSurface>
          </RevealBlock>
        )}
      </section>
        );

      case 'insights':
        if (sectionVis?.showInsights === false) return null;
        return (
      <section
        id="home-insights"
        aria-label="Homepage Shopping Insights"
        className="max-w-[1380px] mx-auto px-5 sm:px-8 pt-6 pb-20 space-y-20"
      >
        {/* 1. Top Rated This Month */}
        <div className="pt-14 border-t border-[var(--rule-soft)]">
          <RevealBlock>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8">
              <div>
                <EditableWrapper
                  active={editMode}
                  label="Top Rated Eyebrow"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'INSIGHTS_META',
                      field: 'topRatedEyebrow',
                      label: 'Top Rated Eyebrow Label',
                      value: insights.topRatedEyebrow,
                    })
                  }
                >
                  <p className="lbl text-[var(--cobalt)] mb-2 flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span>{insights.topRatedEyebrow}</span>
                  </p>
                </EditableWrapper>
                <EditableWrapper
                  active={editMode}
                  label="Top Rated Heading"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'INSIGHTS_META',
                      field: 'topRatedHeading',
                      label: 'Top Rated Heading',
                      value: insights.topRatedHeading,
                    })
                  }
                >
                  <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0">
                    {insights.topRatedHeading}
                  </h2>
                </EditableWrapper>
              </div>
              <EditableWrapper
                active={editMode}
                label="Top Rated Subtitle"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'INSIGHTS_META',
                    field: 'topRatedSubheading',
                    label: 'Top Rated Subtitle',
                    value: insights.topRatedSubheading,
                  })
                }
              >
                <span className="lbl text-[var(--muted)]">
                  {insights.topRatedSubheading}
                </span>
              </EditableWrapper>
            </div>
            <AnimatedHairline />
          </RevealBlock>

          <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-10">
            {topRatedItems.map(({ index, product, rating, reviewCount, reviewer, reviewQuote }) => {
              const tex = textures[product.id];
              const isPremium = product.category === 'PREMIUM';
              const isAvailable = product.available !== false;
              const effectiveInr = getEffectivePriceInr(product);
              const inBagQty = bag[product.id] || 0;
              const justAdded = justAddedId === product.id;

              return (
                <StaggerItem key={`top-rated-${index}-${product.id}`} className="h-full">
                  <EditableWrapper
                    active={editMode}
                    label={`Top Rated Card #${index + 1}`}
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'TOP_RATED_ITEM',
                        index,
                        label: `Top Rated Card #${index + 1}`,
                      })
                    }
                  >
                    <InteractiveTiltSurface isPremium={isPremium} className="h-full">
                      <article
                        className={`flex flex-col justify-between h-full p-5 sm:p-6 border ${
                          isPremium
                            ? 'premium-card'
                            : 'about-3d-card'
                        }`}
                      >
                        {isPremium && <div className="premium-foil" aria-hidden="true" />}
                    <div className="relative z-10">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--rule-soft)]">
                        <div
                          className={`inline-flex items-center gap-1.5 ${
                            isPremium ? 'text-[#E7C983]' : 'text-[var(--cobalt)]'
                          }`}
                        >
                          <div className="flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
                            {Array.from({ length: 5 }, (_, idx) => (
                              <Star key={idx} className="w-3.5 h-3.5 fill-current" />
                            ))}
                          </div>
                          <span className="lbl tabular-nums ml-1">{rating.toFixed(1)}</span>
                        </div>
                        <span
                          className={`lbl tabular-nums ${
                            isPremium ? 'text-[#B6AF9F]' : 'text-[var(--muted)]'
                          }`}
                        >
                          {reviewCount} reviews
                        </span>
                      </div>

                    <div className="flex items-start gap-4 mb-5">
                      <button
                        type="button"
                        onClick={(e) => {
                          const img = e.currentTarget.querySelector('img');
                          onInspect(product.id, img ? img.getBoundingClientRect() : null);
                        }}
                        className="w-20 aspect-[474/900] shrink-0 overflow-hidden border-0 p-0 bg-transparent cursor-pointer shadow-[0_18px_32px_-12px_rgba(12,10,8,0.55)] transition-transform duration-300 hover:-translate-y-1"
                        style={{
                          aspectRatio: product.coverImageUrl
                            ? String(getBookCoverAspectRatio(product.coverImageUrl, coverRatios))
                            : '474 / 900',
                          backgroundColor: product.coverBgColor || undefined,
                        }}
                        aria-label={`Inspect ${product.title}`}
                      >
                        {(product.coverImageUrl || tex?.coverUrl) && (
                          <img
                            src={product.coverImageUrl || tex.coverUrl}
                            alt={`${product.title} cover`}
                            className={`w-full h-full ${product.coverImageUrl ? 'object-contain' : 'object-cover'}`}
                            loading="lazy"
                          />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div
                          className={`lbl mb-1 ${
                            isPremium ? 'text-[#D8B66B]' : 'text-[var(--cobalt)]'
                          }`}
                        >
                          {product.categoryLabel} · {product.shortFormat}
                        </div>
                        <h3 className="font-serif-editorial text-2xl leading-snug m-0 mb-1.5">
                          <button
                            type="button"
                            onClick={(e) =>
                              onInspect(product.id, e.currentTarget.getBoundingClientRect())
                            }
                            className={`text-left bg-transparent border-0 p-0 cursor-pointer transition-colors ${
                              isPremium
                                ? 'text-[#F4EFE4] hover:text-[#E7C983]'
                                : 'text-[var(--ink)] hover:text-[var(--cobalt)]'
                            }`}
                          >
                            {product.title}
                          </button>
                        </h3>
                        <div
                          className={`font-serif-editorial text-xl tabular-nums ${
                            isPremium ? 'text-[#E7C983]' : 'text-[var(--ink)]'
                          }`}
                        >
                          {formatInrPrice(effectiveInr)}
                        </div>
                      </div>
                    </div>

                    <blockquote
                      className={`m-0 mb-5 p-4 border-l-2 ${
                        isPremium
                          ? 'bg-[#100F0D]/80 border-[#D8B66B] text-[#E6DFD1]'
                          : 'bg-[var(--paper)] border-[var(--cobalt)] text-[var(--ink)]'
                      }`}
                    >
                      <p className="text-[13.5px] leading-relaxed m-0 mb-2">
                        &ldquo;{reviewQuote}&rdquo;
                      </p>
                      <footer
                        className={`lbl text-[9.5px] ${
                          isPremium ? 'text-[#B6AF9F]' : 'text-[var(--muted)]'
                        }`}
                      >
                        {reviewer}
                      </footer>
                    </blockquote>
                  </div>

                  <div className="relative z-10 flex flex-wrap sm:flex-nowrap items-center gap-2 pt-2">
                    <button
                      type="button"
                      disabled={!isAvailable}
                      onClick={() => handleQuickAdd(product.id)}
                      className={`flex-1 h-9 px-3 lbl inline-flex items-center justify-center gap-1.5 border transition-colors ${
                        !isAvailable
                          ? 'bg-transparent border-[var(--rule-soft)] text-[var(--muted)] cursor-not-allowed'
                          : justAdded
                            ? 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white cursor-pointer'
                            : isPremium
                              ? 'bg-[#D8B66B] border-[#D8B66B] text-[#151412] hover:bg-[#F4EFE4] cursor-pointer'
                              : 'bg-[var(--ink)] border-[var(--ink)] text-[var(--paper)] hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)] cursor-pointer'
                      }`}
                    >
                      {!isAvailable ? (
                        <span>Unavailable</span>
                      ) : justAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Added to Cart</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>{inBagQty > 0 ? `Add Another (${inBagQty})` : 'Add to Cart'}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspect(product.id, null)}
                      className={`h-9 px-3 border lbl cursor-pointer transition-colors ${
                        isPremium
                          ? 'border-[#D8B66B]/50 text-[#F4EFE4] hover:bg-[#D8B66B] hover:text-[#151412]'
                          : 'border-[var(--rule)] text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--paper)]'
                      }`}
                    >
                      Inspect
                    </button>
                  </div>
                      </article>
                    </InteractiveTiltSurface>
                  </EditableWrapper>
                </StaggerItem>
              );
            })}
          </StaggerGrid>
        </div>

        {/* 2. Last Month's Bestseller — Strictly ONE Bestselling Product */}
        {bestsellerProduct && (
          <div className="pt-14 border-t border-[var(--rule-soft)]">
            <RevealBlock>
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8">
              <div>
                <EditableWrapper
                  active={editMode}
                  label="Bestseller Eyebrow"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'INSIGHTS_META',
                      field: 'bestsellerEyebrow',
                      label: 'Bestseller Eyebrow',
                      value: insights.bestsellerEyebrow,
                    })
                  }
                >
                  <p className="lbl text-[var(--vermilion)] mb-2 flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5" />
                    <span>{insights.bestsellerEyebrow}</span>
                  </p>
                </EditableWrapper>
                <EditableWrapper
                  active={editMode}
                  label="Bestseller Heading"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'INSIGHTS_META',
                      field: 'bestsellerHeading',
                      label: 'Bestseller Heading',
                      value: insights.bestsellerHeading,
                    })
                  }
                >
                  <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0">
                    {insights.bestsellerHeading}
                  </h2>
                </EditableWrapper>
              </div>
              </div>
              <AnimatedHairline />
            </RevealBlock>

            <RevealBlock delay={0.08} className="mt-10">
              <EditableWrapper
                active={editMode}
                label="Last Month's Bestseller Edition & Stats"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'BESTSELLER_ITEM',
                    label: "Last Month's Bestseller Edition",
                  })
                }
              >
                <InteractiveTiltSurface isPremium>
                  <div className="premium-banner p-5 sm:p-12">
                <div className="premium-foil" aria-hidden="true" />
                <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                  {/* 3D Floating Edition Cover */}
                  <div className="lg:col-span-4 flex flex-col items-center justify-center">
                    <div className="relative py-4 flex flex-col items-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          const img = e.currentTarget.querySelector('img');
                          onInspect(
                            bestsellerProduct.id,
                            img ? img.getBoundingClientRect() : null,
                          );
                        }}
                        className="w-44 sm:w-52 aspect-[474/900] overflow-hidden bg-transparent border-0 p-0 cursor-pointer transition-transform duration-500 hover:-translate-y-2 hover:rotate-[-2deg] shadow-[0_34px_56px_-18px_rgba(0,0,0,0.85)]"
                        style={{
                          aspectRatio: bestsellerProduct.coverImageUrl
                            ? String(
                                getBookCoverAspectRatio(
                                  bestsellerProduct.coverImageUrl,
                                  coverRatios,
                                ),
                              )
                            : '474 / 900',
                          backgroundColor: bestsellerProduct.coverBgColor || undefined,
                        }}
                        aria-label={`Inspect ${bestsellerProduct.title}`}
                      >
                        {(bestsellerProduct.coverImageUrl ||
                          textures[bestsellerProduct.id]?.coverUrl) && (
                          <img
                            src={
                              bestsellerProduct.coverImageUrl ||
                              textures[bestsellerProduct.id].coverUrl
                            }
                            alt={`${bestsellerProduct.title} cover`}
                            className={`w-full h-full ${bestsellerProduct.coverImageUrl ? 'object-contain' : 'object-cover'}`}
                          />
                        )}
                      </button>
                      <div
                        className="w-40 h-4 mt-3 rounded-full bg-black/75 blur-md"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  {/* Single Flagship Details */}
                  <div className="lg:col-span-8 space-y-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="min-h-7 py-1.5 sm:py-0 sm:h-7 px-3 bg-[#D8B66B] text-[#151412] lbl inline-flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 shrink-0" />
                        <span>{insights.bestsellerBadgeLabel}</span>
                      </span>
                      <span className="min-h-7 py-1.5 sm:py-0 sm:h-7 px-3 border border-[#D8B66B]/45 text-[#E7C983] lbl inline-flex items-center tabular-nums">
                        {insights.bestsellerPurchaseCount.toLocaleString('en-IN')}{' '}
                        {insights.bestsellerCountLabel}
                      </span>
                    </div>

                  <div>
                    <div className="lbl text-[#D8B66B] mb-2">
                      {bestsellerProduct.categoryLabel} · {bestsellerProduct.shortFormat} ·{' '}
                      {bestsellerProduct.editionLine}
                    </div>
                    <h3 className="font-serif-editorial text-3xl sm:text-5xl text-[#F4EFE4] m-0 leading-tight">
                      {bestsellerProduct.title}
                    </h3>
                  </div>

                  <p className="text-[15px] leading-relaxed text-[#D0C8B8] max-w-2xl m-0">
                    {bestsellerProduct.synopsis}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    {bestsellerProduct.highlights.slice(0, 3).map((hl) => (
                      <div
                        key={hl}
                        className="p-3 bg-[#100F0D]/75 border border-[#D8B66B]/25 text-[12.5px] leading-snug text-[#E6DFD1]"
                      >
                        {hl}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#D8B66B]/25">
                    <div>
                      <div className="lbl text-[#B6AF9F] mb-1">Edition Price</div>
                      <div className="font-serif-editorial text-3xl text-[#F4EFE4] tabular-nums">
                        {formatInrPrice(getEffectivePriceInr(bestsellerProduct))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={bestsellerProduct.available === false}
                        onClick={() => handleQuickAdd(bestsellerProduct.id)}
                        className="h-10 px-5 bg-[#D8B66B] border border-[#D8B66B] text-[#151412] lbl cursor-pointer hover:bg-[#F4EFE4] hover:border-[#F4EFE4] transition-colors inline-flex items-center gap-1.5"
                      >
                        {justAddedId === bestsellerProduct.id ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Added to Cart</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add to Cart</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onInspect(bestsellerProduct.id, null)}
                        className="h-10 px-5 bg-transparent border border-[#D8B66B]/60 text-[#F4EFE4] lbl cursor-pointer hover:bg-[#D8B66B] hover:text-[#151412] transition-colors"
                      >
                        Inspect Edition
                      </button>

                      <button
                        type="button"
                        onClick={() => onFocusOnShelf(bestsellerProduct.id)}
                        className="h-10 px-4 bg-transparent border border-[#D8B66B]/35 text-[#E7C983] lbl cursor-pointer hover:border-[#D8B66B] transition-colors inline-flex items-center gap-1.5"
                      >
                        <span>3D Shelf</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
                </InteractiveTiltSurface>
              </EditableWrapper>
            </RevealBlock>
          </div>
        )}

        {/* 3. Purchased Today — Animated Counter */}
        <div ref={purchasedTodayRef} className="pt-14 border-t border-[var(--rule-soft)]">
          <RevealBlock>
            <div className="about-3d-card p-5 sm:p-11 border border-[var(--rule)]">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5">
                <EditableWrapper
                  active={editMode}
                  label="Purchased Today Eyebrow"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'INSIGHTS_META',
                      field: 'purchasedTodayEyebrow',
                      label: 'Purchased Today Eyebrow',
                      value: insights.purchasedTodayEyebrow,
                    })
                  }
                >
                  <p className="lbl text-[var(--cobalt)] mb-2 flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-[var(--vermilion)]" />
                    <span>{insights.purchasedTodayEyebrow}</span>
                  </p>
                </EditableWrapper>
                <EditableWrapper
                  active={editMode}
                  label="Purchased Today Heading"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'INSIGHTS_META',
                      field: 'purchasedTodayHeading',
                      label: 'Purchased Today Heading',
                      value: insights.purchasedTodayHeading,
                    })
                  }
                >
                  <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0 mb-3">
                    {insights.purchasedTodayHeading}
                  </h2>
                </EditableWrapper>
                <EditableWrapper
                  active={editMode}
                  label="Purchased Today Counter"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'PURCHASED_TODAY_COUNT',
                      label: 'Purchased Today Count',
                    })
                  }
                >
                  <div className="flex flex-col gap-1 my-4">
                    <div className="flex items-baseline gap-3">
                      <span
                        className="font-serif-editorial text-6xl sm:text-7xl leading-none tracking-tight text-[var(--cobalt)] tabular-nums"
                        aria-live="polite"
                      >
                        {purchasedTodayCount.toLocaleString('en-IN')}
                      </span>
                      <span className="lbl text-[var(--muted)]">
                        {insights.purchasedTodayUnitLabel}
                      </span>
                    </div>
                    {siteContent.purchasedTodayAuto?.enabled && (
                      <span className="lbl text-[8.5px] text-[var(--muted)]">
                        {siteContent.purchasedTodayAuto.estimateBadgeText || 'Estimated daily pace counter'} · Daily reset ({siteContent.purchasedTodayAuto.timezone || 'Asia/Kolkata'})
                      </span>
                    )}
                  </div>
                </EditableWrapper>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
                {insights.purchasedTodayHighlights.map((item, idx) => (
                  <EditableWrapper
                    key={`insight-hl-${idx}`}
                    active={editMode}
                    label={`Purchased Today Highlight #${idx + 1}`}
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'INSIGHT_HIGHLIGHT',
                        index: idx,
                        label: `Purchased Today Highlight #${idx + 1}`,
                      })
                    }
                  >
                    <div className="p-5 h-full bg-[var(--paper)] border border-[var(--rule-soft)] flex flex-col justify-between gap-3">
                      <span className="lbl text-[var(--vermilion)]">0{idx + 1}</span>
                      <div>
                        <div className="font-serif-editorial text-xl text-[var(--ink)] mb-1">
                          {item.label}
                        </div>
                        <p className="text-[13px] leading-relaxed text-[var(--muted)] m-0">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  </EditableWrapper>
                ))}
              </div>
            </div>
          </div>
          </RevealBlock>
        </div>
      </section>
        );

      case 'catalog':
        if (sectionVis?.showCatalog === false) return null;
        return (
      <section
        id="catalog-grid"
        className="max-w-[1380px] mx-auto px-5 sm:px-8 pt-20 pb-24 border-t border-[var(--rule-soft)]"
      >
        <RevealBlock>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[var(--rule)]">
          <div>
            <p className="lbl text-[var(--cobalt)] mb-2">Curated Digital Marketplace</p>
            <EditableWrapper
              active={editMode}
              label="Catalog Heading"
              onEdit={() =>
                onEditTarget?.({
                  kind: 'SITE_CONTENT',
                  field: 'catalogHeading',
                  label: 'Catalog Section Heading',
                  value: siteContent.catalogHeading || 'All Editions',
                })
              }
            >
              <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0">
                {siteContent.catalogHeading || 'All Editions'}
              </h2>
            </EditableWrapper>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 w-full lg:w-auto">
            <label className="relative flex items-center w-full sm:w-auto">
              <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  semanticEnabled ? 'AI semantic search (concepts, goals)...' : 'Search editions, formats...'
                }
                aria-label="Search AuraX editions"
                className="h-9 pl-8 pr-3 w-full sm:w-64 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--cobalt)] focus:outline-none"
              />
            </label>

            {canSemanticSearch && (
              <button
                type="button"
                onClick={() => setSemanticEnabled((prev) => !prev)}
                className={`h-9 px-3 border lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  semanticEnabled
                    ? 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white'
                    : 'bg-[var(--sheet)] border-[var(--rule-soft)] text-[var(--ink)] hover:border-[var(--ink)]'
                }`}
                title="Toggle AI conceptual semantic matching over public catalog descriptions"
              >
                <Sparkles className="w-3 h-3" />
                <span>{semanticLoading ? 'Matching...' : semanticEnabled ? 'AI Search On' : 'AI Search'}</span>
              </button>
            )}

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label="Sort editions"
              className="h-9 px-3 w-full sm:w-auto bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[var(--ink)] cursor-pointer focus:border-[var(--cobalt)] focus:outline-none"
            >
              <option value="FEATURED">Sort: Featured</option>
              <option value="PRICE_ASC">Price: Low to High</option>
              <option value="PRICE_DESC">Price: High to Low</option>
            </select>
          </div>
        </div>
        </RevealBlock>
        {semanticError && (
          <div className="pt-2 text-[11.5px] text-[var(--muted)]">
            {semanticError} Showing keyword matches instead.
          </div>
        )}

        {/* 9 Category Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-4 py-5 border-b border-[var(--rule-soft)]">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_DEFINITIONS.map((cat) => {
              const active = filterCat === cat.id;
              const isPremCat = cat.id === 'PREMIUM';
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFilterCat(cat.id)}
                  className={`min-h-8 sm:min-h-0 sm:h-7 px-3 border lbl cursor-pointer transition-colors inline-flex items-center gap-1 ${
                    active
                      ? isPremCat
                        ? 'bg-[#171614] border-[#D8B66B] text-[#E7C983]'
                        : 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white'
                      : isPremCat
                        ? 'bg-[#171614]/90 border-[#D8B66B]/55 text-[#D8B66B] hover:bg-[#171614]'
                        : 'bg-transparent border-[var(--rule-soft)] text-[var(--ink)] hover:border-[var(--ink)]'
                  }`}
                >
                  {isPremCat && <Crown className="w-3 h-3" />}
                  <span>
                    {cat.label} ({categoryCounts[cat.id] ?? 0})
                  </span>
                </button>
              );
            })}
          </div>
          <span className="lbl text-[var(--muted)]">
            Showing {displayedProducts.length} of {filteredProducts.length} editions
          </span>
        </div>

        {/* Exclusive Header when Premium Filter Selected */}
        {filterCat === 'PREMIUM' && (
          <div className="premium-banner p-6 sm:p-8 mt-8">
            <div className="premium-foil" aria-hidden="true" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="lbl text-[#D8B66B] mb-1 inline-flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5" />
                  <span>Exclusive Reserve Tier</span>
                </div>
                <h3 className="font-serif-editorial text-2xl sm:text-3xl text-[#F4EFE4] m-0">
                  Collector Vaults & Commercial Source Editions
                </h3>
              </div>
              <span className="lbl text-[#D8B66B] border border-[#D8B66B]/50 px-3 py-1.5">
                Obsidian & Gold Finish · Multi-Seat Rights
              </span>
            </div>
          </div>
        )}

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="py-20 text-center border-b border-[var(--rule-soft)]">
            <p className="font-serif-editorial text-2xl mb-3">
              No editions match the active filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setFilterCat('ALL');
                setSearchQuery('');
              }}
              className="box lbl"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-14 pt-12">
              {displayedProducts.map((product, idx) => renderProductCard(product, idx))}
            </div>

            {filteredProducts.length > CATALOG_PAGE_SIZE && (
              <div className="pt-12 mt-6 border-t border-[var(--rule-soft)] flex flex-col sm:flex-row items-center justify-between gap-4">
                <span className="lbl text-[var(--muted)]">
                  Viewing {displayedProducts.length} of {filteredProducts.length} editions
                </span>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {remainingCatalogCount > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleCount((prev) =>
                            Math.min(filteredProducts.length, prev + CATALOG_PAGE_SIZE),
                          )
                        }
                        className="h-10 px-6 bg-[var(--ink)] text-[var(--paper)] border border-[var(--ink)] lbl cursor-pointer hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)] transition-colors"
                      >
                        Load More Editions (+{Math.min(CATALOG_PAGE_SIZE, remainingCatalogCount)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleCount(filteredProducts.length)}
                        className="h-10 px-5 bg-transparent text-[var(--ink)] border border-[var(--rule)] lbl cursor-pointer hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors"
                      >
                        View All ({filteredProducts.length})
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleCount(CATALOG_PAGE_SIZE);
                        document
                          .getElementById('catalog-grid')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="h-10 px-5 bg-transparent text-[var(--ink)] border border-[var(--rule)] lbl cursor-pointer hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors"
                    >
                      Show Fewer Editions
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>
        );

      case 'consultancy':
        return consultancyNode || null;

      case 'aiWorkspace':
        return aiWorkspaceNode || null;

      case 'aboutUs':
        if (sectionVis?.showAboutUs === false) return null;
        return (
      <section
        id="about-us"
        className="bg-[var(--sheet)] border-y border-[var(--rule)]"
      >
        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-20">
          <RevealBlock>
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-10">
              <div>
                <p className="lbl text-[var(--cobalt)] mb-2">About AuraX</p>
                <EditableWrapper
                  active={editMode}
                  label="About Us Heading"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'SITE_CONTENT',
                      field: 'aboutHeading',
                      label: 'About Us Heading',
                      value: siteContent.aboutHeading,
                    })
                  }
                >
                  <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight m-0">
                    {siteContent.aboutHeading}
                  </h2>
                </EditableWrapper>
              </div>
              <EditableWrapper
                active={editMode}
                label="Hero Tagline"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'heroTagline',
                    label: 'Hero Tagline',
                    value: siteContent.heroTagline,
                  })
                }
              >
                <p className="text-[14px] text-[var(--muted)] max-w-md m-0">
                  {siteContent.heroTagline}
                </p>
              </EditableWrapper>
            </div>
            <AnimatedHairline />
          </RevealBlock>

          {/* 3D Layered Purpose / Vision / Mission Cards */}
          <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-6 py-10 border-b border-[var(--rule-soft)]">
            <StaggerItem className="h-full">
              <EditableWrapper
                active={editMode}
                label="About Purpose"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'aboutPurpose',
                    label: 'About Purpose',
                    value: siteContent.aboutPurpose,
                    multiline: true,
                  })
                }
              >
                <InteractiveTiltSurface className="h-full">
                  <div className="about-3d-card p-7 h-full">
                    <div className="lbl text-[var(--cobalt)] mb-3">01 · Purpose</div>
                    <h3 className="font-serif-editorial text-2xl m-0 mb-3">Why AuraX Exists</h3>
                    <p className="text-[14px] leading-relaxed text-[var(--muted)] m-0">
                      {renderTextWithLinks(siteContent.aboutPurpose)}
                    </p>
                  </div>
                </InteractiveTiltSurface>
              </EditableWrapper>
            </StaggerItem>

            <StaggerItem className="h-full">
              <EditableWrapper
                active={editMode}
                label="About Vision"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'aboutVision',
                    label: 'About Vision',
                    value: siteContent.aboutVision,
                    multiline: true,
                  })
                }
              >
                <InteractiveTiltSurface className="h-full">
                  <div className="about-3d-card p-7 h-full">
                    <div className="lbl text-[var(--vermilion)] mb-3">02 · Vision</div>
                    <h3 className="font-serif-editorial text-2xl m-0 mb-3">Where We Are Going</h3>
                    <p className="text-[14px] leading-relaxed text-[var(--muted)] m-0">
                      {renderTextWithLinks(siteContent.aboutVision)}
                    </p>
                  </div>
                </InteractiveTiltSurface>
              </EditableWrapper>
            </StaggerItem>

            <StaggerItem className="h-full">
              <EditableWrapper
                active={editMode}
                label="About Mission"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'aboutMission',
                    label: 'About Mission',
                    value: siteContent.aboutMission,
                    multiline: true,
                  })
                }
              >
                <InteractiveTiltSurface className="h-full">
                  <div className="about-3d-card p-7 h-full">
                    <div className="lbl text-[var(--cobalt)] mb-3">03 · Mission</div>
                    <h3 className="font-serif-editorial text-2xl m-0 mb-3">What We Ship</h3>
                    <p className="text-[14px] leading-relaxed text-[var(--muted)] m-0">
                      {renderTextWithLinks(siteContent.aboutMission)}
                    </p>
                  </div>
                </InteractiveTiltSurface>
              </EditableWrapper>
            </StaggerItem>
          </StaggerGrid>

          {/* Craft Pillars */}
          <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--rule-soft)] pt-2">
            {CRAFT_PILLARS.map((pillar) => (
              <StaggerItem key={pillar.code} className="py-8 md:py-10 md:px-8 first:md:pl-0 last:md:pr-0">
                <div className="lbl text-[var(--vermilion)] mb-3">{pillar.code}</div>
                <h3 className="font-serif-editorial text-2xl m-0 mb-2.5">{pillar.title}</h3>
                <p className="text-[14px] leading-relaxed text-[var(--muted)] m-0">
                  {pillar.body}
                </p>
              </StaggerItem>
            ))}
          </StaggerGrid>
        </div>
      </section>
        );

      case 'helpSupport':
        if (sectionVis?.showHelpSupport === false) return null;
        return (
      <section id="help-support" className="max-w-[1380px] mx-auto px-5 sm:px-8 py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-14">
          {/* Customer Notes & Direct Support Desk */}
          <div className="lg:col-span-5 space-y-10">
            <div>
              <RevealBlock>
                <p className="lbl text-[var(--cobalt)] mb-2">Reader & Studio Notes</p>
                <h2 className="font-serif-editorial text-3xl sm:text-4xl tracking-tight m-0 mb-6">
                  Trusted by Makers
                </h2>
              </RevealBlock>
              <StaggerGrid className="space-y-5">
                {TESTIMONIALS.map((t) => (
                  <StaggerItem key={t.author}>
                    <blockquote
                      className="m-0 p-5 bg-[var(--sheet)] border border-[var(--rule-soft)]"
                    >
                      <p className="font-serif-editorial text-[17px] leading-relaxed text-[var(--ink)] m-0 mb-4">
                        &ldquo;{t.quote}&rdquo;
                      </p>
                      <footer className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--rule-soft)]">
                        <div>
                          <div className="lbl text-[var(--ink)]">{t.author}</div>
                          <div className="text-[12px] text-[var(--muted)] mt-0.5">{t.role}</div>
                        </div>
                        <span className="lbl text-[var(--cobalt)]">{t.product}</span>
                      </footer>
                    </blockquote>
                  </StaggerItem>
                ))}
              </StaggerGrid>
            </div>

            {/* Direct Contact & Vault Recovery Desk */}
            <div className="p-6 bg-[var(--sheet)] border border-[var(--rule)] space-y-4">
              <div className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Help & Support Desk</span>
              </div>
              <h3 className="font-serif-editorial text-2xl m-0">
                Purchases, Downloads & Keys
              </h3>
              <EditableWrapper
                active={editMode}
                label="Support Note"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'supportNote',
                    label: 'Support Desk Note',
                    value: siteContent.supportNote,
                    multiline: true,
                  })
                }
              >
                <p className="text-[13.5px] leading-relaxed text-[var(--muted)] m-0">
                  {renderTextWithLinks(siteContent.supportNote)}
                </p>
              </EditableWrapper>
              <div className="pt-2 border-t border-[var(--rule-soft)] space-y-1.5 text-[13px]">
                <EditableWrapper
                  active={editMode}
                  label="Support Email"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'SITE_CONTENT',
                      field: 'supportEmail',
                      label: 'Support Email',
                      value: siteContent.supportEmail,
                    })
                  }
                >
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                    <a
                      href={`mailto:${siteContent.supportEmail}`}
                      onClick={(e) => {
                        if (editMode) e.preventDefault();
                      }}
                      className="font-medium text-[var(--ink)] underline decoration-[var(--cobalt)]/45 hover:text-[var(--cobalt)] break-all"
                    >
                      {siteContent.supportEmail}
                    </a>
                  </div>
                </EditableWrapper>
                <EditableWrapper
                  active={editMode}
                  label="Support Hours"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'SITE_CONTENT',
                      field: 'supportHours',
                      label: 'Support Hours',
                      value: siteContent.supportHours,
                    })
                  }
                >
                  <div className="flex items-center gap-2 text-[var(--muted)]">
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>{siteContent.supportHours}</span>
                  </div>
                </EditableWrapper>
              </div>
            </div>
          </div>

          {/* Right Column: Live FAQ Accordion + Support Ticket Form */}
          <div className="lg:col-span-7 space-y-12">
            <div>
              <p className="lbl text-[var(--cobalt)] mb-2">Help Center</p>
              <h2 className="font-serif-editorial text-3xl sm:text-4xl tracking-tight m-0 mb-8">
                Frequently Asked Questions
              </h2>
              <div className="border-t border-[var(--rule)]">
                {faqs.map((faq, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <EditableWrapper
                      key={faq.id}
                      active={editMode}
                      label={`FAQ: ${faq.q}`}
                      onEdit={() =>
                        onEditTarget?.({
                          kind: 'FAQ',
                          faqId: faq.id,
                          label: 'Edit FAQ Item',
                        })
                      }
                    >
                      <div className="border-b border-[var(--rule-soft)]">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaq(isOpen ? null : idx)}
                          className="w-full py-5 flex items-center justify-between gap-4 text-left bg-transparent border-0 cursor-pointer group"
                        >
                          <span className="font-serif-editorial text-xl text-[var(--ink)] group-hover:text-[var(--cobalt)] transition-colors">
                            {faq.q}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 shrink-0 text-[var(--ink)] transition-transform duration-300 ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        <div className={`faq-accordion ${isOpen ? 'is-open' : ''}`}>
                          <div className="faq-accordion-inner">
                            <div className="pb-5 pr-2 sm:pr-8 text-[14.5px] leading-relaxed text-[var(--muted)]">
                              {renderTextWithLinks(faq.a)}
                            </div>
                          </div>
                        </div>
                      </div>
                    </EditableWrapper>
                  );
                })}
              </div>
            </div>

            {/* Submit Support Request */}
            <form
              noValidate
              onSubmit={handleSupportSubmit}
              className="p-6 sm:p-8 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-4"
            >
              <div>
                <div className="lbl text-[var(--cobalt)] mb-1">Direct Assistance</div>
                <h3 className="font-serif-editorial text-2xl m-0">Send a Support Request</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={ticketName}
                  onChange={(e) => {
                    setTicketName(e.target.value);
                    if (ticketError) setTicketError('');
                  }}
                  placeholder="Your name"
                  aria-label="Support request name"
                  className="h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                />
                <input
                  type="email"
                  required
                  value={ticketEmail}
                  onChange={(e) => {
                    setTicketEmail(e.target.value);
                    if (ticketError) setTicketError('');
                  }}
                  placeholder="Email address"
                  aria-label="Support request email"
                  className="h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                />
              </div>

              <select
                value={ticketTopic}
                onChange={(e) => setTicketTopic(e.target.value)}
                aria-label="Support topic"
                className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
              >
                <option value="Purchase & Checkout">Purchase &amp; Checkout</option>
                <option value="Download & Files">Download &amp; Files</option>
                <option value="License Key & Account">License Key &amp; Account</option>
                <option value="Custom Studio Inquiry">Custom Studio Inquiry</option>
              </select>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={ticketProductId}
                  onChange={(e) => setTicketProductId(e.target.value)}
                  aria-label="Related product (optional)"
                  className="h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
                >
                  <option value="">General Inquiry (No Specific Product)</option>
                  {products.map((prod) => (
                    <option key={prod.id} value={prod.id}>
                      {prod.title}
                    </option>
                  ))}
                </select>
                {isSignedIn && orders.length > 0 ? (
                  <select
                    value={ticketOrderId}
                    onChange={(e) => setTicketOrderId(e.target.value)}
                    aria-label="Related order (optional)"
                    className="h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
                  >
                    <option value="">No Specific Order</option>
                    {orders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        Order {ord.id} ({ord.status})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[11.5px] text-[var(--muted)] flex items-center">
                    No order selection required for general requests
                  </div>
                )}
              </div>

              <textarea
                required
                rows={3}
                value={ticketMsg}
                onChange={(e) => {
                  setTicketMsg(e.target.value);
                  if (ticketError) setTicketError('');
                }}
                placeholder="Describe your order ID, product title, or question..."
                aria-label="Support message"
                className="w-full p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none resize-y"
              />

              {ticketError && (
                <p role="alert" className="text-[12.5px] text-[var(--vermilion)] m-0">
                  {ticketError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="submit"
                  disabled={ticketSubmitting}
                  className="h-10 px-5 bg-[var(--cobalt)] text-white lbl border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{ticketSubmitting ? 'Submitting...' : 'Submit Request'}</span>
                </button>
                {ticketSent && (
                  <span
                    role="status"
                    className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      Submitted
                      {submittedTicketCode ? ` (Ticket ${submittedTicketCode})` : ''}. View replies in your Inbox or check email.
                    </span>
                  </span>
                )}
              </div>
            </form>
          </div>
        </div>
      </section>
        );

      case 'workWithUs':
        if (sectionVis?.showWorkWithUs === false) return null;
        return (
      <section
        id="work-with-us"
        aria-label="Work With Us"
        className="max-w-[1380px] mx-auto px-5 sm:px-8 py-20"
      >
        <RevealBlock>
          <InteractiveTiltSurface isPremium>
            <div className="premium-banner p-6 sm:p-12">
          <div className="premium-foil" aria-hidden="true" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-2xl space-y-3">
              <EditableWrapper
                active={editMode}
                label="Work With Us Title"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'workWithUsEyebrow',
                    label: 'Work With Us Title',
                    value: siteContent.workWithUsEyebrow || 'Work With Us',
                  })
                }
              >
                <div className="lbl text-[#D8B66B] inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{siteContent.workWithUsEyebrow || 'Work With Us'}</span>
                </div>
              </EditableWrapper>

              <EditableWrapper
                active={editMode}
                label="Work With Us Heading"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'workWithUsHeading',
                    label: 'Work With Us Heading',
                    value: siteContent.workWithUsHeading || 'Work With Us & Get Paid',
                  })
                }
              >
                <h2 className="font-serif-editorial text-3xl sm:text-5xl text-[#F4EFE4] tracking-tight leading-tight m-0">
                  {siteContent.workWithUsHeading || 'Work With Us & Get Paid'}
                </h2>
              </EditableWrapper>

              <EditableWrapper
                active={editMode}
                label="Work With Us Description"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'workWithUsDescription',
                    label: 'Work With Us Description',
                    value:
                      siteContent.workWithUsDescription ||
                      'Collaborate with AuraX to publish curated ebooks, notes, templates, courses, or software utilities—and earn revenue directly from your craft while we handle curation, licensing, and delivery.',
                    multiline: true,
                  })
                }
              >
                <p className="text-[14.5px] sm:text-[15px] leading-relaxed text-[#D0C8B8] m-0">
                  {siteContent.workWithUsDescription ||
                    'Collaborate with AuraX to publish curated ebooks, notes, templates, courses, or software utilities—and earn revenue directly from your craft while we handle curation, licensing, and delivery.'}
                </p>
              </EditableWrapper>
            </div>

            <div className="flex flex-col items-start lg:items-end gap-3 shrink-0">
              <EditableWrapper
                active={editMode}
                label="Work With Us Email"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'SITE_CONTENT',
                    field: 'workWithUsEmail',
                    label: 'Work With Us Contact Email',
                    value: workWithUsEmail,
                  })
                }
              >
                {workWithUsEmail ? (
                  <a
                    href={`mailto:${workWithUsEmail}?subject=${encodeURIComponent('Collaborate with AuraX')}`}
                    onClick={(e) => {
                      if (editMode) e.preventDefault();
                    }}
                    className="h-11 px-6 bg-[#D8B66B] text-[#151412] border border-[#D8B66B] lbl inline-flex items-center gap-2 no-underline hover:bg-[#F4EFE4] hover:border-[#F4EFE4] transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Contact Us</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowWorkEmailNote((prev) => !prev)}
                    className="h-11 px-6 bg-[#D8B66B] text-[#151412] border border-[#D8B66B] lbl inline-flex items-center gap-2 cursor-pointer hover:bg-[#F4EFE4] hover:border-[#F4EFE4] transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Contact Us</span>
                  </button>
                )}
              </EditableWrapper>

              {workWithUsEmail ? (
                <span className="lbl text-[9.5px] text-[#E7C983] break-all">
                  {workWithUsEmail}
                </span>
              ) : (
                showWorkEmailNote && (
                  <div
                    role="status"
                    className="p-3.5 bg-[#100F0D]/90 border border-[#D8B66B]/40 text-[12.5px] leading-relaxed text-[#E6DFD1] max-w-xs"
                  >
                    Direct email contact will open here once the contact email address is configured.
                  </div>
                )
              )}
            </div>
          </div>
            </div>
          </InteractiveTiltSurface>
        </RevealBlock>
      </section>
        );

      default:
        return null;
    }
  };

  return (
    <div className="bg-[var(--paper)] text-[var(--ink)]">
      {sectionOrder.map((sectionKey) => (
        <React.Fragment key={sectionKey}>{renderSectionByKey(sectionKey)}</React.Fragment>
      ))}

      {extraAfterCatalog}

      {/* Editorial Footer */}
      <footer className="border-t border-[var(--rule)] bg-[var(--sheet)]">
        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 py-14 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div>
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection?.('home');
              }}
              className="inline-block no-underline group"
              aria-label="AuraX Home"
            >
              <span className="logo-brand text-[var(--cobalt)] !text-[26px] group-hover:opacity-80 transition-opacity">
                AuraX
              </span>
            </a>
            <EditableWrapper
              active={editMode}
              label="Brand Tagline"
              onEdit={() =>
                onEditTarget?.({
                  kind: 'SITE_CONTENT',
                  field: 'brandTagline',
                  label: 'Brand Tagline',
                  value: siteContent.brandTagline || 'BEYOND DIGITAL. BEYOND ORDINARY.',
                })
              }
            >
              <div className="logo-sub text-[var(--cobalt)] mt-1 !pl-0">
                {siteContent.brandTagline || 'BEYOND DIGITAL. BEYOND ORDINARY.'}
              </div>
            </EditableWrapper>
            <EditableWrapper
              active={editMode}
              label="Footer Description"
              onEdit={() =>
                onEditTarget?.({
                  kind: 'SITE_CONTENT',
                  field: 'footerDescription',
                  label: 'Footer Description',
                  value:
                    siteContent.footerDescription ||
                    'Curated ebooks, notes, templates, courses, software, certificates & reserve editions.',
                  multiline: true,
                })
              }
            >
              <p className="text-[13px] text-[var(--muted)] m-0 mt-2 max-w-md">
                {siteContent.footerDescription ||
                  'Curated ebooks, notes, templates, courses, software, certificates & reserve editions.'}
              </p>
            </EditableWrapper>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2">
            <span className="lbl text-[10px] text-[var(--cobalt)]">Direct Store Support</span>
            <a
              href={`mailto:${siteContent.supportEmail}`}
              onClick={(e) => {
                if (editMode) e.preventDefault();
              }}
              className="text-[13px] font-medium text-[var(--ink)] underline decoration-[var(--cobalt)]/45 hover:text-[var(--cobalt)] break-all"
            >
              {siteContent.supportEmail}
            </a>
          </div>
        </div>

        <div className="border-t border-[var(--rule-soft)] max-w-[1380px] mx-auto px-5 sm:px-8 py-4 flex flex-wrap items-center gap-x-5 gap-y-2">
          {(
            [
              ['privacy', 'Privacy Policy'],
              ['terms', 'Terms & Conditions'],
              ['refund', 'Refund Policy'],
              ['ecommerce', 'Seller & Security Disclosures'],
              ['grievance', 'Grievance Officer'],
              ['consent', 'Cookie & Consent Settings'],
              ['deletion', 'Data Deletion Request'],
            ] as const
          ).map(([docId, label]) => (
            <button
              key={docId}
              type="button"
              onClick={() => onOpenComplianceDoc?.(docId)}
              className="bg-transparent border-0 p-0 lbl text-[9.5px] text-[var(--muted)] hover:text-[var(--cobalt)] cursor-pointer underline decoration-[var(--rule-soft)]"
            >
              {label}
            </button>
          ))}
        </div>

        <div className="border-t border-[var(--rule-soft)] max-w-[1380px] mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <EditableWrapper
            active={editMode}
            label="Footer Copyright"
            onEdit={() =>
              onEditTarget?.({
                kind: 'SITE_CONTENT',
                field: 'footerCopyright',
                label: 'Footer Copyright',
                value:
                  siteContent.footerCopyright ||
                  formatDynamicCopyright(),
              })
            }
          >
            <span className="lbl text-[var(--muted)]">
              {formatDynamicCopyright(siteContent.footerCopyright)}
            </span>
          </EditableWrapper>
          <span className="lbl text-[var(--muted)]">
            Instant browser-saved library &amp; commercial receipts
          </span>
        </div>
      </footer>
    </div>
  );
};
