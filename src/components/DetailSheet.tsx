import React, { useEffect, useId, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Crown,
  Download,
  ExternalLink,
  FileText,
  Heart,
  Lock,
  Pencil,
  Share2,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import {
  Currency,
  Product,
  ProductReview,
  buildProductWhatsAppShareUrl,
  formatDisplayRating,
  formatInrPrice,
  getBasePriceInr,
  getEffectivePriceInr,
  sliceReviewsForStorefront,
  validateSafeImageUrl,
} from '../data/products';
import { OwnedEdition } from '../utils/storage';
import { ProductTextures } from '../utils/textures';
import { isSupabaseConfigured } from '../utils/supabaseCms';
import {
  downloadProtectedChapterFile,
  fetchProductChapters,
  fetchStorefrontProductReviews,
  type ProductChapterItem,
  type StorefrontReviewsResult,
} from '../utils/supabaseOrders';
import { EditableWrapper, type EditTarget } from './EditableOverlay';

interface DetailSheetProps {
  product: Product | null;
  originRect: DOMRect | null;
  textures: Record<string, ProductTextures>;
  currency: Currency;
  bagCount: number;
  productQtyInBag: number;
  isWishlisted: boolean;
  ownedEdition?: OwnedEdition;
  reviews: ProductReview[];
  reviewsRefreshKey?: number;
  defaultReviewerName?: string;
  currentUserId?: string;
  editMode?: boolean;
  isAdmin?: boolean;
  isSignedIn?: boolean;
  chapterViewerOpen?: boolean;
  onChapterViewerOpenChange?: (open: boolean) => void;
  onRequestLogin?: () => void;
  onEditTarget?: (target: EditTarget) => void;
  onOpenFullProductEditor?: (product: Product) => void;
  onClose: () => void;
  onAddToBag: (productId: string) => void;
  onBuyNow?: (productId: string) => void;
  onToggleWishlist: (productId: string) => void;
  onOpenBag: () => void;
  onDownloadOwned: (edition: OwnedEdition) => Promise<{
    ok?: boolean;
    deliverableMissing?: boolean;
    externalUrl?: string | null;
    error?: string;
  } | void> | void;
  onDownloadLicense?: (edition: OwnedEdition) => void;
  onAddReview: (review: {
    productId: string;
    author: string;
    rating: number;
    comment: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const BLOB_COORDS = [
  { cx: 237, cy: 450, baseR: 0 },
  { cx: 110, cy: 190, baseR: 0 },
  { cx: 365, cy: 230, baseR: 0 },
  { cx: 145, cy: 690, baseR: 0 },
  { cx: 350, cy: 650, baseR: 0 },
  { cx: 240, cy: 120, baseR: 0 },
  { cx: 230, cy: 810, baseR: 0 },
];

type SheetPhase = 'CLOSED' | 'OPENING' | 'OPENED' | 'CLOSING';

export const DetailSheet: React.FC<DetailSheetProps> = ({
  product,
  originRect,
  textures,
  currency: _currency,
  bagCount,
  productQtyInBag,
  isWishlisted,
  ownedEdition,
  reviews,
  reviewsRefreshKey = 0,
  defaultReviewerName = '',
  currentUserId,
  editMode = false,
  isAdmin = false,
  isSignedIn = false,
  chapterViewerOpen: controlledChapterViewerOpen,
  onChapterViewerOpenChange,
  onRequestLogin,
  onEditTarget,
  onOpenFullProductEditor,
  onClose,
  onAddToBag,
  onBuyNow,
  onToggleWishlist,
  onOpenBag,
  onDownloadOwned,
  onDownloadLicense,
  onAddReview,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const circleRefs = useRef<(SVGCircleElement | null)[]>([]);
  const dispRef = useRef<SVGFEDisplacementMapElement | null>(null);
  const maskId = useId();
  const blotFilterId = useId();

  const [renderedProduct, setRenderedProduct] = useState<Product | null>(product);
  const [phase, setPhase] = useState<SheetPhase>(product ? 'OPENING' : 'CLOSED');
  const [selectedMediaIdx, setSelectedMediaIdx] = useState<number>(0);

  const [reviewRating, setReviewRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [reviewAuthor, setReviewAuthor] = useState<string>(defaultReviewerName);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewError, setReviewError] = useState<string>('');
  const [reviewSubmitted, setReviewSubmitted] = useState<boolean>(false);
  const [reviewSubmitting, setReviewSubmitting] = useState<boolean>(false);
  const [remoteReviewsState, setRemoteReviewsState] = useState<StorefrontReviewsResult | null>(null);
  const [downloadingOwned, setDownloadingOwned] = useState<boolean>(false);
  const [unlockedExternalUrl, setUnlockedExternalUrl] = useState<string | null>(null);
  const [downloadErr, setDownloadErr] = useState<string>('');
  const [internalChapterViewerOpen, setInternalChapterViewerOpen] = useState<boolean>(false);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [downloadingChapterId, setDownloadingChapterId] = useState<string | null>(null);
  const [chapterDownloadErr, setChapterDownloadErr] = useState<string>('');
  const [chapterExternalLinks, setChapterExternalLinks] = useState<Record<string, string>>({});
  const [chapterState, setChapterState] = useState<{
    loading: boolean;
    hasChapterConfig: boolean;
    unlocked: boolean;
    totalCount: number;
    visibleBeforePurchase: number;
    chapters: ProductChapterItem[];
  }>({
    loading: false,
    hasChapterConfig: false,
    unlocked: false,
    totalCount: 0,
    visibleBeforePurchase: 2,
    chapters: [],
  });

  const isChapterViewerOpen =
    controlledChapterViewerOpen !== undefined
      ? controlledChapterViewerOpen
      : internalChapterViewerOpen;

  const setChapterViewerOpen = (nextOpen: boolean) => {
    setInternalChapterViewerOpen(nextOpen);
    onChapterViewerOpenChange?.(nextOpen);
  };

  useEffect(() => {
    setSelectedMediaIdx(0);
    setReviewRating(5);
    setHoverRating(0);
    setReviewAuthor(defaultReviewerName || '');
    setReviewComment('');
    setReviewError('');
    setReviewSubmitted(false);
    setReviewSubmitting(false);
    setRemoteReviewsState(null);
    setDownloadingOwned(false);
    setUnlockedExternalUrl(null);
    setDownloadErr('');
    setInternalChapterViewerOpen(false);
    onChapterViewerOpenChange?.(false);
    setActiveChapterId(null);
    setDownloadingChapterId(null);
    setChapterDownloadErr('');
    setChapterExternalLinks({});
  }, [product?.id, defaultReviewerName]);

  // Manage open -> 3D book-opening -> editorial reveal -> smooth closing transitions
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let timerId = 0;

    if (product) {
      setRenderedProduct(product);
      if (reducedMotion) {
        setPhase('OPENED');
      } else {
        setPhase('OPENING');
        timerId = window.setTimeout(() => {
          setPhase('OPENED');
        }, 560);
      }
      return () => {
        if (timerId) window.clearTimeout(timerId);
      };
    }

    if (renderedProduct) {
      if (reducedMotion) {
        setPhase('CLOSED');
        setRenderedProduct(null);
      } else {
        setPhase('CLOSING');
        timerId = window.setTimeout(() => {
          setPhase('CLOSED');
          setRenderedProduct(null);
        }, 320);
      }
    } else {
      setPhase('CLOSED');
    }

    return () => {
      if (timerId) window.clearTimeout(timerId);
    };
  }, [product]);

  // Animate editorial content reveal & ink-blot cover once book-opening phase completes
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet || !renderedProduct) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (phase === 'OPENING') {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const r = originRect || {
        left: vw * 0.42,
        top: vh * 0.25,
        right: vw * 0.58,
        bottom: vh * 0.72,
      };
      const topInset = Math.max(0, r.top);
      const rightInset = Math.max(0, vw - r.right);
      const bottomInset = Math.max(0, vh - r.bottom);
      const leftInset = Math.max(0, r.left);

      if (!reducedMotion) {
        sheet.animate(
          [
            {
              clipPath: `inset(${topInset}px ${rightInset}px ${bottomInset}px ${leftInset}px round 4px)`,
              opacity: 0.75,
            },
            {
              clipPath: 'inset(0px 0px 0px 0px round 0px)',
              opacity: 1,
            },
          ],
          {
            duration: 460,
            easing: 'cubic-bezier(.2,.8,.2,1)',
            fill: 'both',
          },
        );
      }
      circleRefs.current.forEach((c) => c?.setAttribute('r', '0'));
      if (dispRef.current) dispRef.current.setAttribute('scale', '120');
      return;
    }

    if (phase !== 'OPENED') return;

    if (!reducedMotion) {
      const lines = Array.from(sheet.querySelectorAll('.d-line')) as HTMLElement[];
      lines.forEach((line, idx) => {
        line.animate(
          [
            { transform: 'translateY(112%)' },
            { transform: 'translateY(0%)' },
          ],
          {
            duration: 540,
            delay: idx * 45,
            easing: 'cubic-bezier(.2,.8,.2,1)',
            fill: 'both',
          },
        );
      });
    }

    let rafId = 0;
    if (reducedMotion) {
      circleRefs.current.forEach((c) => c?.setAttribute('r', '760'));
      if (dispRef.current) dispRef.current.setAttribute('scale', '0');
    } else {
      const start = performance.now();
      const dur = 920;
      circleRefs.current.forEach((c) => c?.setAttribute('r', '0'));
      if (dispRef.current) dispRef.current.setAttribute('scale', '120');

      const tick = (now: number) => {
        const raw = Math.min(1, Math.max(0, (now - start - 60) / dur));
        const eased = 1 - Math.pow(1 - raw, 3);
        circleRefs.current.forEach((c, idx) => {
          if (!c) return;
          const lag = Math.max(0, eased - idx * 0.045);
          const radius = Math.min(760, lag * 840);
          c.setAttribute('r', radius.toFixed(1));
        });
        if (dispRef.current) {
          const scale = Math.max(0, 120 * (1 - eased * 0.72));
          dispRef.current.setAttribute('scale', scale.toFixed(1));
        }
        if (raw < 1) {
          rafId = window.requestAnimationFrame(tick);
        }
      };
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [phase, renderedProduct, originRect]);

  const active = renderedProduct;
  const rawPrimaryCover = active
    ? active.coverImageUrl || textures[active.id]?.coverUrl
    : undefined;
  const primaryCoverUrl =
    rawPrimaryCover && validateSafeImageUrl(rawPrimaryCover).valid
      ? validateSafeImageUrl(rawPrimaryCover).normalized
      : undefined;
  const galleryImages = active
    ? Array.from(
        new Set(
          [primaryCoverUrl, ...(active.additionalImages || [])]
            .map((u) => (u ? validateSafeImageUrl(u) : null))
            .filter((res): res is { valid: true; normalized: string } =>
              Boolean(res && res.valid && res.normalized),
            )
            .map((res) => res.normalized),
        ),
      )
    : [];
  const displayedCoverUrl = galleryImages[selectedMediaIdx] || galleryImages[0];
  const isPremium = active?.category === 'PREMIUM';
  const baseInr = active ? getBasePriceInr(active) : 0;
  const effectiveInr = active ? getEffectivePriceInr(active) : 0;
  const hasDiscount = Boolean(active?.discountPercent && active.discountPercent > 0);
  const isAvailable = active?.available !== false;
  const isVisible = phase !== 'CLOSED' && Boolean(active);
  const canInlineEdit = Boolean(editMode && isAdmin && onEditTarget && active);

  useEffect(() => {
    if (!isVisible || !active) return;
    let cancelled = false;
    setChapterState((prev) => ({
      ...prev,
      loading: true,
    }));
    void fetchProductChapters(active.id).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setChapterState({
          loading: false,
          hasChapterConfig: res.hasChapterConfig,
          unlocked: res.unlocked,
          totalCount: res.totalCount,
          visibleBeforePurchase: res.visibleBeforePurchase,
          chapters: res.chapters,
        });
      } else {
        setChapterState({
          loading: false,
          hasChapterConfig: false,
          unlocked: false,
          totalCount: 0,
          visibleBeforePurchase: 2,
          chapters: [],
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isVisible, active?.id, ownedEdition?.orderId, isAdmin]);

  useEffect(() => {
    if (!isVisible || !active || !isSupabaseConfigured()) {
      setRemoteReviewsState(null);
      return;
    }
    let cancelled = false;
    void fetchStorefrontProductReviews(active.id).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setRemoteReviewsState(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isVisible, active?.id, isSignedIn, isAdmin, reviewsRefreshKey, ownedEdition?.orderId]);

  const useServerReviews = Boolean(
    remoteReviewsState && remoteReviewsState.ok && active && remoteReviewsState.productId === active.id,
  );
  const fallbackProductReviews = active
    ? reviews.filter(
        (r) =>
          r.productId === active.id ||
          (active.id === 'editorialos' && r.productId === 'editorial-os'),
      )
    : [];
  const fallbackVisibleReviews = active
    ? sliceReviewsForStorefront(
        fallbackProductReviews,
        isAdmin ? undefined : active.visibleReviewCount,
      )
    : [];
  const visibleProductReviews = useServerReviews
    ? remoteReviewsState!.reviews
    : fallbackVisibleReviews;
  const totalDisplayReviewCount = useServerReviews
    ? remoteReviewsState!.totalCount
    : active
      ? typeof active.displayReviewCount === 'number' && Number.isFinite(active.displayReviewCount)
        ? Math.max(fallbackVisibleReviews.length, Math.floor(active.displayReviewCount))
        : fallbackProductReviews.length
      : 0;
  const reviewsLockedForStorefront = useServerReviews
    ? !isAdmin && !remoteReviewsState!.unlockedForCustomer && remoteReviewsState!.lockedCount > 0
    : !isAdmin &&
      (fallbackVisibleReviews.length < totalDisplayReviewCount ||
        fallbackVisibleReviews.length < fallbackProductReviews.length);
  const adminDisplayRating =
    active?.displayRating !== undefined
      ? active.displayRating
      : useServerReviews && typeof remoteReviewsState?.displayRating === 'number'
        ? remoteReviewsState.displayRating
        : undefined;
  const adminRatingLabel = formatDisplayRating(adminDisplayRating);
  const averageRating = useServerReviews
    ? remoteReviewsState!.averageRating
    : fallbackProductReviews.length > 0
      ? fallbackProductReviews.reduce((sum, r) => sum + r.rating, 0) /
        fallbackProductReviews.length
      : 0;
  const hasAlreadyReviewed = Boolean(
    !isAdmin &&
      currentUserId &&
      ((useServerReviews && remoteReviewsState!.reviews.some((r) => r.isOwnReview)) ||
        fallbackProductReviews.some((r) => r.customerId === currentUserId && !r.isAdminCurated)),
  );

  const handleDownloadChapterClick = async (chap: ProductChapterItem) => {
    if (!active || downloadingChapterId) return;
    setDownloadingChapterId(chap.id);
    setChapterDownloadErr('');
    try {
      const res = await downloadProtectedChapterFile(active.id, chap.id);
      if (res.externalUrl) {
        setChapterExternalLinks((prev) => ({
          ...prev,
          [chap.id]: res.externalUrl as string,
        }));
      }
      if (!res.ok) {
        setChapterDownloadErr(res.error || 'No downloadable file attached for this chapter.');
      }
    } finally {
      setDownloadingChapterId(null);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || reviewSubmitting) return;
    const cleanComment = reviewComment.trim();
    if (!cleanComment) {
      setReviewError('Please write a review comment before submitting.');
      return;
    }
    setReviewError('');
    setReviewSubmitted(false);
    setReviewSubmitting(true);
    try {
      const res = await onAddReview({
        productId: active.id,
        author: reviewAuthor.trim() || 'AuraX Reader',
        rating: Math.min(5, Math.max(1, reviewRating)),
        comment: cleanComment,
      });
      if (res && !res.ok) {
        setReviewError(res.error || 'Could not save review. Please try again.');
        return;
      }
      setReviewComment('');
      setReviewRating(5);
      setHoverRating(0);
      setReviewSubmitted(true);
      if (isSupabaseConfigured()) {
        const refreshed = await fetchStorefrontProductReviews(active.id);
        if (refreshed.ok) {
          setRemoteReviewsState(refreshed);
        }
      }
      window.setTimeout(() => setReviewSubmitted(false), 3500);
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleDownloadOwnedClick = async () => {
    if (!ownedEdition || downloadingOwned) return;
    setDownloadingOwned(true);
    setDownloadErr('');
    try {
      const res = await onDownloadOwned(ownedEdition);
      if (res && typeof res === 'object') {
        if (res.externalUrl) {
          setUnlockedExternalUrl(res.externalUrl);
        }
        if (res.error) {
          setDownloadErr(res.error);
        }
      }
    } finally {
      setDownloadingOwned(false);
    }
  };

  return (
    <div
      ref={sheetRef}
      className={`detail ${isVisible ? 'is-active' : ''} ${phase === 'CLOSING' ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={active ? `${active.title} Edition Sheet` : undefined}
      style={{ visibility: isVisible ? 'visible' : 'hidden' }}
    >
      {/* Top Bar Inside Sheet */}
      <button
        type="button"
        className="box lbl detail-close flex items-center gap-1.5"
        onClick={onClose}
      >
        <X className="w-3 h-3" />
        <span>Close</span>
      </button>

      <div className="detail-logo">
        <span className="logo-brand text-[var(--cobalt)] !text-[22px]">AuraX</span>
      </div>

      <div className="detail-bag flex items-center gap-2">
        {isAdmin && active && onOpenFullProductEditor && (
          <button
            type="button"
            onClick={() => onOpenFullProductEditor(active)}
            className="box lbl inline-flex items-center gap-1.5 border-[var(--cobalt)] text-[var(--cobalt)]"
          >
            <Pencil className="w-3 h-3" />
            <span>Edit Product</span>
          </button>
        )}

        <button
          type="button"
          className={`box lbl flex items-center gap-1.5 ${
            bagCount > 0 ? 'has-items' : ''
          }`}
          onClick={onOpenBag}
        >
          <ShoppingBag className="w-3 h-3" />
          <span>Cart ({bagCount})</span>
        </button>
      </div>

      {/* Phase 1: 3D Pick-Up & Hardcover Book-Opening Stage */}
      {active && (phase === 'OPENING' || phase === 'OPENED') && (
        <div
          key={`stage-${active.id}`}
          className={`book-open-stage ${phase === 'OPENED' ? 'is-fading' : ''}`}
          aria-hidden="true"
        >
          <div className="book-open-shell">
            <div className="book-open-shadow" />
            <div className="book-open-page">
              <div>
                <div className="lbl text-[8.5px] text-[var(--cobalt)] mb-1">
                  {active.categoryLabel} · {active.shortFormat}
                </div>
                <div className="font-serif-editorial text-lg leading-tight text-[var(--ink)] line-clamp-3">
                  {active.title}
                </div>
              </div>
              <div className="book-open-page-lines">
                <span className="w-full" />
                <span className="w-[88%]" />
                <span className="w-[94%]" />
                <span className="w-[72%]" />
              </div>
            </div>
            <div className="book-open-cover">
              <div
                className="book-open-cover-front"
                style={{ backgroundColor: active.coverBgColor || '#1b1a17' }}
              >
                {primaryCoverUrl && (
                  <img
                    src={primaryCoverUrl}
                    alt=""
                    className={`w-full h-full ${active.coverImageUrl ? 'object-contain' : 'object-cover'}`}
                  />
                )}
              </div>
              <div className="book-open-cover-inner" />
            </div>
          </div>
          <span className="lbl text-[var(--muted)] text-[10px]">
            Opening {active.title}
          </span>
        </div>
      )}

      {/* Phase 2: Editorial Product Sheet & Ink-Blot Artwork */}
      {active && (
        <div
          className={`detail-grid ${
            phase === 'OPENED' ? 'is-revealed' : 'is-staging'
          }`}
        >
          {/* Left Copy Column */}
          <div className="detail-copy">
            <div className="d-mask">
              <div className="d-line flex flex-wrap items-center gap-2">
                {isPremium && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#171614] text-[#D8B66B] border border-[#D8B66B]/60 lbl text-[9.5px]">
                    <Crown className="w-3 h-3" />
                    <span>Premium Reserve</span>
                  </span>
                )}
                {active.bestseller && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[var(--vermilion)] text-white border border-[var(--vermilion)] lbl text-[9.5px]">
                    <span>Bestseller</span>
                  </span>
                )}
                <span className="lbl text-[var(--cobalt)]">
                  {active.categoryLabel}
                  {active.subcategory ? ` · ${active.subcategory}` : ''}
                  {active.shortFormat ? ` · ${active.shortFormat}` : ''}
                  {active.version ? ` · ${active.version}` : ''}
                </span>
                {adminRatingLabel && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 border lbl text-[9.5px] tabular-nums ${
                      isPremium
                        ? 'bg-[#171614] text-[#E7C983] border-[#D8B66B]/60'
                        : 'bg-[var(--paper)] text-[var(--ink)] border-[var(--rule-soft)]'
                    }`}
                    aria-label={`Rated ${adminRatingLabel} out of 5`}
                  >
                    <Star
                      className={`w-2.5 h-2.5 fill-current ${
                        isPremium ? 'text-[#D8B66B]' : 'text-[var(--cobalt)]'
                      }`}
                    />
                    <span>{adminRatingLabel}</span>
                  </span>
                )}
              </div>
            </div>

            {canInlineEdit && active && (
              <div className="p-2.5 bg-[var(--paper)] border border-[var(--cobalt)]/40 flex flex-wrap items-center justify-between gap-2">
                <span className="lbl text-[9.5px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                  <Pencil className="w-3 h-3" />
                  <span>Admin Edit Mode Active — Click any pencil to edit inline</span>
                </span>
              </div>
            )}

            <div className="d-mask">
              <h2 className="d-line detail-title">
                <EditableWrapper
                  active={canInlineEdit}
                  label="Edition Title"
                  badgePosition="inline"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'PRODUCT_TEXT',
                      productId: active.id,
                      field: 'title',
                      label: 'Edition Title',
                      value: active.title,
                    })
                  }
                >
                  <span>{active.title}</span>
                </EditableWrapper>
              </h2>
            </div>

            {(active.subtitle || canInlineEdit) && (
              <div className="d-mask">
                <p className="d-line font-serif-editorial text-xl sm:text-2xl text-[var(--ink)]/85 m-0">
                  <EditableWrapper
                    active={canInlineEdit}
                    label="Edition Subtitle"
                    badgePosition="inline"
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'PRODUCT_TEXT',
                        productId: active.id,
                        field: 'subtitle',
                        label: 'Edition Subtitle',
                        value: active.subtitle || '',
                      })
                    }
                  >
                    <span>{active.subtitle || 'Add edition subtitle...'}</span>
                  </EditableWrapper>
                </p>
              </div>
            )}

            {(active.editionLine || active.author || canInlineEdit) && (
              <div className="d-mask">
                <div className="d-line lbl text-[var(--muted)]">
                  <EditableWrapper
                    active={canInlineEdit}
                    label="Edition Byline"
                    badgePosition="inline"
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'PRODUCT_TEXT',
                        productId: active.id,
                        field: 'editionLine',
                        label: 'Edition Byline',
                        value: active.editionLine,
                      })
                    }
                  >
                    <span>
                      {[active.editionLine, active.author ? `By ${active.author}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </EditableWrapper>
                </div>
              </div>
            )}

            {(active.shortDescription || active.synopsis) && (
              <div className="d-mask">
                <p className="d-line detail-syn">
                  <EditableWrapper
                    active={canInlineEdit}
                    label="Edition Summary"
                    badgePosition="inline"
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'PRODUCT_TEXT',
                        productId: active.id,
                        field: active.shortDescription ? 'shortDescription' : 'synopsis',
                        label: 'Edition Summary',
                        value: active.shortDescription || active.synopsis,
                        multiline: true,
                      })
                    }
                  >
                    <span>{active.shortDescription || active.synopsis}</span>
                  </EditableWrapper>
                </p>
              </div>
            )}

            {((active.fullDescription &&
              active.fullDescription.trim() !==
                (active.shortDescription || active.synopsis || '').trim()) ||
              canInlineEdit) && (
                <div className="d-mask">
                  <p className="d-line text-[14.5px] leading-relaxed text-[var(--ink)]/90 m-0">
                    <EditableWrapper
                      active={canInlineEdit}
                      label="Full Editorial Description"
                      badgePosition="inline"
                      onEdit={() =>
                        onEditTarget?.({
                          kind: 'PRODUCT_TEXT',
                          productId: active.id,
                          field: 'fullDescription',
                          label: 'Full Editorial Description',
                          value: active.fullDescription || '',
                          multiline: true,
                        })
                      }
                    >
                      <span>{active.fullDescription || 'Add detailed description...'}</span>
                    </EditableWrapper>
                  </p>
                </div>
              )}

            {(active.detailsOverview || canInlineEdit) && (
              <div className="d-mask">
                <div className="d-line p-3.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13.5px] leading-relaxed text-[var(--ink)]">
                  <EditableWrapper
                    active={canInlineEdit}
                    label="Details Overview"
                    badgePosition="inline"
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'PRODUCT_TEXT',
                        productId: active.id,
                        field: 'detailsOverview',
                        label: 'Details Overview',
                        value: active.detailsOverview || '',
                        multiline: true,
                      })
                    }
                  >
                    <span>{active.detailsOverview || 'Add reader overview box...'}</span>
                  </EditableWrapper>
                </div>
              </div>
            )}

            {(active.includes || canInlineEdit) && (
              <div className="d-mask">
                <p className="d-line detail-includes">
                  <EditableWrapper
                    active={canInlineEdit}
                    label="Included Package Line"
                    badgePosition="inline"
                    onEdit={() =>
                      onEditTarget?.({
                        kind: 'PRODUCT_TEXT',
                        productId: active.id,
                        field: 'includes',
                        label: 'Included Package Summary',
                        value: active.includes || '',
                        multiline: true,
                      })
                    }
                  >
                    <span>{active.includes || 'Add included package summary...'}</span>
                  </EditableWrapper>
                </p>
              </div>
            )}

            {((active.highlights && active.highlights.length > 0) || canInlineEdit) && (
              <EditableWrapper
                active={canInlineEdit}
                label="Edition Highlights"
                badgePosition="top-right"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'PRODUCT_LIST',
                    productId: active.id,
                    field: 'highlights',
                    label: 'Edition Highlights',
                    mode: 'lines',
                  })
                }
              >
                <div className="d-mask">
                  <ul className="d-line m-0 p-0 list-none border-t border-[var(--rule-soft)] pt-3 space-y-2">
                    {active.highlights && active.highlights.length > 0 ? (
                      active.highlights.map((item) => (
                        <li
                          key={item}
                          className="text-[13.5px] leading-snug text-[var(--ink)] flex items-start gap-2.5"
                        >
                          <span className="text-[var(--cobalt)] font-semibold mt-0.5">—</span>
                          <span>{item}</span>
                        </li>
                      ))
                    ) : (
                      <li className="text-[12.5px] text-[var(--muted)]">
                        Click pencil to add edition highlights...
                      </li>
                    )}
                  </ul>
                </div>
              </EditableWrapper>
            )}

            {((active.whatsIncluded && active.whatsIncluded.length > 0) || canInlineEdit) && (
              <EditableWrapper
                active={canInlineEdit}
                label="What's Included"
                badgePosition="top-right"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'PRODUCT_LIST',
                    productId: active.id,
                    field: 'whatsIncluded',
                    label: "What's Included",
                    mode: 'lines',
                  })
                }
              >
                <div className="border-t border-[var(--rule-soft)] pt-3 space-y-2">
                  <div className="lbl text-[10px] text-[var(--cobalt)]">What&apos;s Included</div>
                  {active.whatsIncluded && active.whatsIncluded.length > 0 ? (
                    <ul className="m-0 p-0 list-none space-y-1.5">
                      {active.whatsIncluded.map((item, idx) => (
                        <li
                          key={`${item}-${idx}`}
                          className="text-[13.5px] leading-snug text-[var(--ink)] flex items-start gap-2"
                        >
                          <Check className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[12.5px] text-[var(--muted)] m-0">
                      Click pencil to list included files &amp; bonuses...
                    </p>
                  )}
                </div>
              </EditableWrapper>
            )}

            {(chapterState.hasChapterConfig ||
              (active.tableOfContents && active.tableOfContents.length > 0) ||
              canInlineEdit) && (
              <EditableWrapper
                active={canInlineEdit}
                label="Chapters & Curriculum"
                badgePosition="top-right"
                onEdit={() => {
                  if (chapterState.hasChapterConfig && onOpenFullProductEditor) {
                    onOpenFullProductEditor(active);
                  } else {
                    onEditTarget?.({
                      kind: 'PRODUCT_LIST',
                      productId: active.id,
                      field: 'tableOfContents',
                      label: 'Chapters & Curriculum',
                      mode: 'lines',
                    });
                  }
                }}
              >
                <div className="border-t border-[var(--rule-soft)] pt-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="lbl text-[10px] text-[var(--cobalt)]">
                      Chapters &amp; Curriculum
                      {chapterState.hasChapterConfig && chapterState.totalCount > 0
                        ? ` (${chapterState.totalCount})`
                        : ''}
                    </div>
                    {chapterState.hasChapterConfig && chapterState.unlocked && (
                      <span className="lbl text-[9px] px-2 py-0.5 bg-[#173A2B] text-[#E9F7EF]">
                        Full Access Unlocked
                      </span>
                    )}
                  </div>

                  {chapterState.hasChapterConfig ? (
                    <>
                      {chapterState.chapters.length > 0 ? (
                        <ol className="m-0 pl-5 space-y-1.5 text-[13.5px] leading-snug text-[var(--ink)]">
                          {chapterState.chapters.map((entry) => (
                            <li key={entry.id}>
                              {chapterState.unlocked ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveChapterId(entry.id);
                                    setChapterViewerOpen(true);
                                  }}
                                  className="text-left bg-transparent border-0 p-0 text-[13.5px] text-[var(--ink)] hover:text-[var(--cobalt)] cursor-pointer inline-flex items-center gap-1.5"
                                >
                                  <span>{entry.title}</span>
                                  {(entry.hasFile || entry.externalUrl || entry.description) && (
                                    <ChevronRight className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                                  )}
                                </button>
                              ) : (
                                <span>{entry.title}</span>
                              )}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="text-[12.5px] text-[var(--muted)] m-0">
                          Chapter names are hidden before purchase.
                        </p>
                      )}

                      {chapterState.unlocked && chapterState.chapters.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveChapterId(chapterState.chapters[0]?.id || null);
                            setChapterViewerOpen(true);
                          }}
                          className="h-9 px-4 bg-[var(--cobalt)] text-white lbl border-0 inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--ink)] transition-colors"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Read Chapters &amp; Download Files</span>
                        </button>
                      )}

                      {!chapterState.unlocked &&
                        chapterState.totalCount > chapterState.chapters.length && (
                          <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-start gap-2 text-[12px] text-[var(--muted)]">
                            <Lock className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0 mt-0.5" />
                            <span>
                              Showing {chapterState.chapters.length} of {chapterState.totalCount}{' '}
                              chapters. Purchase this edition to unlock all chapters, descriptions, and files.
                            </span>
                          </div>
                        )}
                    </>
                  ) : active.tableOfContents && active.tableOfContents.length > 0 ? (
                    <>
                      <ol className="m-0 pl-5 space-y-1.5 text-[13.5px] leading-snug text-[var(--ink)]">
                        {(!ownedEdition && !isAdmin
                          ? active.tableOfContents.slice(0, 2)
                          : active.tableOfContents
                        ).map((entry, idx) => (
                          <li key={`${entry}-${idx}`}>{entry}</li>
                        ))}
                      </ol>
                      {!ownedEdition && !isAdmin && active.tableOfContents.length > 2 && (
                        <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-start gap-2 text-[12px] text-[var(--muted)]">
                          <Lock className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0 mt-0.5" />
                          <span>
                            Showing 2 of {active.tableOfContents.length} chapters. Purchase this edition to unlock all chapters.
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-[12.5px] text-[var(--muted)] m-0">
                      Click pencil to add chapters or curriculum...
                    </p>
                  )}
                </div>
              </EditableWrapper>
            )}

            {((active.specifications && active.specifications.length > 0) || canInlineEdit) && (
              <EditableWrapper
                active={canInlineEdit}
                label="Specifications"
                badgePosition="top-right"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'PRODUCT_SPECS',
                    productId: active.id,
                    label: `Specifications · ${active.title}`,
                  })
                }
              >
                <div className="border-t border-[var(--rule-soft)] pt-3 space-y-2">
                  <div className="lbl text-[10px] text-[var(--cobalt)]">Specifications</div>
                  {active.specifications && active.specifications.length > 0 ? (
                    <dl className="m-0 border border-[var(--rule-soft)] bg-[var(--paper)] divide-y divide-[var(--rule-soft)]">
                      {active.specifications.map((spec, idx) => (
                        <div
                          key={`${spec.label}-${idx}`}
                          className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-1 px-3 py-2 text-[12.5px]"
                        >
                          <dt className="lbl text-[9.5px] text-[var(--muted)]">{spec.label}</dt>
                          <dd className="m-0 text-[var(--ink)] font-medium">{spec.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="text-[12.5px] text-[var(--muted)] m-0">
                      Click pencil to add specification rows...
                    </p>
                  )}
                </div>
              </EditableWrapper>
            )}

            {((active.customSections && active.customSections.length > 0) || canInlineEdit) && (
              <EditableWrapper
                active={canInlineEdit}
                label="Custom Editorial Blocks"
                badgePosition="top-right"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'PRODUCT_CUSTOM_SECTIONS',
                    productId: active.id,
                    label: `Custom Sections · ${active.title}`,
                  })
                }
              >
                <div className="space-y-3">
                  {active.customSections && active.customSections.length > 0 ? (
                    active.customSections.map((sec, idx) => (
                      <div
                        key={sec.id || `${sec.heading}-${idx}`}
                        className="border-t border-[var(--rule-soft)] pt-3 space-y-1.5"
                      >
                        {sec.heading && (
                          <div className="lbl text-[10px] text-[var(--cobalt)]">{sec.heading}</div>
                        )}
                        {sec.content && (
                          <p className="text-[13.5px] leading-relaxed text-[var(--ink)] m-0 whitespace-pre-line">
                            {sec.content}
                          </p>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="border-t border-[var(--rule-soft)] pt-3 text-[12.5px] text-[var(--muted)]">
                      Click pencil to add custom editorial blocks...
                    </div>
                  )}
                </div>
              </EditableWrapper>
            )}

            <div className="d-mask pt-2">
              <div className="d-line flex flex-wrap items-center gap-3">
                <EditableWrapper
                  active={canInlineEdit}
                  label="INR Pricing & Discount"
                  badgePosition="inline"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'PRODUCT_PRICING',
                      productId: active.id,
                      label: `Pricing · ${active.title}`,
                    })
                  }
                >
                  <div className="flex items-baseline gap-2 mr-1">
                    <span className="font-serif-editorial text-3xl text-[var(--ink)] tabular-nums">
                      {formatInrPrice(effectiveInr)}
                    </span>
                    {hasDiscount ? (
                      <>
                        <span className="text-sm text-[var(--muted)] line-through tabular-nums">
                          {formatInrPrice(baseInr)}
                        </span>
                        <span className="lbl text-[9.5px] px-1.5 py-0.5 bg-[var(--vermilion)] text-white">
                          -{active.discountPercent}%
                        </span>
                      </>
                    ) : (
                      active.originalPriceLabel && (
                        <span className="text-sm text-[var(--muted)] line-through">
                          {active.originalPriceLabel}
                        </span>
                      )
                    )}
                  </div>
                </EditableWrapper>

                <button
                  type="button"
                  disabled={!isAvailable}
                  onClick={() => onAddToBag(active.id)}
                  className={`h-10 px-5 lbl inline-flex items-center gap-2 border transition-colors ${
                    !isAvailable
                      ? 'bg-transparent border-[var(--rule-soft)] text-[var(--muted)] cursor-not-allowed'
                      : isPremium
                        ? 'bg-[#171614] text-[#E7C983] border-[#D8B66B] hover:bg-[var(--cobalt)] hover:text-white hover:border-[var(--cobalt)] cursor-pointer'
                        : 'bg-[var(--cobalt)] text-white border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>
                    {!isAvailable
                      ? 'Currently Unavailable'
                      : productQtyInBag > 0
                        ? `In Cart (${productQtyInBag}) · Add Another`
                        : 'Add to Cart'}
                  </span>
                </button>

                {isAvailable && onBuyNow && (
                  <button
                    type="button"
                    onClick={() => onBuyNow(active.id)}
                    className="h-10 px-5 bg-[var(--ink)] text-[var(--paper)] lbl inline-flex items-center gap-2 border border-[var(--ink)] hover:bg-[var(--vermilion)] hover:border-[var(--vermilion)] transition-colors cursor-pointer"
                  >
                    <span>Buy Now</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleWishlist(active.id)}
                  className={`h-10 px-4 lbl inline-flex items-center gap-2 border transition-colors cursor-pointer ${
                    isWishlisted
                      ? 'bg-[var(--vermilion)] text-white border-[var(--vermilion)]'
                      : 'bg-transparent text-[var(--ink)] border-[var(--rule)] hover:bg-[var(--ink)] hover:text-[var(--paper)]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-current' : ''}`} />
                  <span>{isWishlisted ? 'Saved' : 'Wishlist'}</span>
                </button>

                <a
                  href={buildProductWhatsAppShareUrl(active)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Share ${active.title} on WhatsApp`}
                  className="h-10 px-4 bg-transparent text-[var(--ink)] lbl inline-flex items-center gap-2 border border-[var(--rule)] hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors no-underline"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share on WhatsApp</span>
                </a>

                {ownedEdition && (
                  <>
                    <button
                      type="button"
                      disabled={downloadingOwned}
                      onClick={() => void handleDownloadOwnedClick()}
                      className="h-10 px-4 bg-transparent text-[var(--ink)] lbl inline-flex items-center gap-2 border border-[var(--rule)] hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingOwned ? 'Preparing...' : 'Download File'}</span>
                    </button>
                    {onDownloadLicense && (
                      <button
                        type="button"
                        onClick={() => onDownloadLicense(ownedEdition)}
                        className="h-10 px-3.5 bg-transparent text-[var(--muted)] lbl inline-flex items-center gap-1.5 border border-[var(--rule-soft)] hover:text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>License (.txt)</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {unlockedExternalUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={unlockedExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-4 bg-[var(--cobalt)] text-white lbl inline-flex items-center gap-2 no-underline hover:bg-[var(--ink)] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open External Download Link</span>
                </a>
              </div>
            )}

            {downloadErr && (
              <div
                role="alert"
                className="p-2.5 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)]"
              >
                {downloadErr}
              </div>
            )}

            {(active.deliverableNote || canInlineEdit) && (
              <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--ink)]">
                <EditableWrapper
                  active={canInlineEdit}
                  label="Delivery Note"
                  badgePosition="inline"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'PRODUCT_TEXT',
                      productId: active.id,
                      field: 'deliverableNote',
                      label: 'Delivery Note',
                      value: active.deliverableNote || '',
                      multiline: true,
                    })
                  }
                >
                  <span>
                    <span className="lbl text-[9.5px] text-[var(--cobalt)] mr-2">Delivery Note:</span>
                    <span>{active.deliverableNote || 'Add customer delivery note...'}</span>
                  </span>
                </EditableWrapper>
              </div>
            )}

            <div className="d-mask">
              <div className="d-line lbl text-[var(--muted)] text-[10px]">
                <EditableWrapper
                  active={canInlineEdit}
                  label="Format & File Metadata"
                  badgePosition="inline"
                  onEdit={() =>
                    onEditTarget?.({
                      kind: 'PRODUCT_META',
                      productId: active.id,
                      label: `Format & Metadata · ${active.title}`,
                    })
                  }
                >
                  <span>
                    {[
                      active.formatInfo,
                      active.pagesOrSpecs,
                      active.fileSize,
                      active.language,
                      'Instant DRM-free download',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </EditableWrapper>
              </div>
            </div>

            {((active.tags && active.tags.length > 0) || canInlineEdit) && (
              <EditableWrapper
                active={canInlineEdit}
                label="Edition Tags"
                badgePosition="inline"
                onEdit={() =>
                  onEditTarget?.({
                    kind: 'PRODUCT_LIST',
                    productId: active.id,
                    field: 'tags',
                    label: 'Edition Tags',
                    mode: 'comma',
                  })
                }
              >
                <div className="flex flex-wrap gap-1.5">
                  {active.tags && active.tags.length > 0 ? (
                    active.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 border border-[var(--rule-soft)] bg-[var(--paper)] lbl text-[9px] text-[var(--muted)]"
                      >
                        #{tag}
                      </span>
                    ))
                  ) : (
                    <span className="lbl text-[9.5px] text-[var(--muted)]">
                      Click pencil to add searchable tags...
                    </span>
                  )}
                </div>
              </EditableWrapper>
            )}

            {/* Product Reviews & Rating Submission */}
            <div className="border-t border-[var(--rule)] pt-5 mt-2 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="lbl text-[var(--cobalt)] mb-1">Reader Reviews</div>
                  <h3 className="font-serif-editorial text-2xl m-0 text-[var(--ink)]">
                    Reviews ({totalDisplayReviewCount})
                  </h3>
                </div>
                {(adminRatingLabel || (totalDisplayReviewCount > 0 && averageRating > 0)) && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--rule-soft)] bg-[var(--paper)]">
                    <div className="flex items-center gap-0.5 text-[var(--cobalt)]">
                      {Array.from({ length: 5 }, (_, idx) => (
                        <Star
                          key={idx}
                          className={`w-3 h-3 ${
                            idx < Math.round(Number(adminRatingLabel || averageRating))
                              ? 'fill-current'
                              : 'opacity-30'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="lbl text-[10px] tabular-nums text-[var(--ink)]">
                      {adminRatingLabel || averageRating.toFixed(1)} / 5
                    </span>
                  </div>
                )}
              </div>

              {/* Existing Reviews List */}
              {visibleProductReviews.length === 0 ? (
                reviewsLockedForStorefront ? (
                  <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-start gap-2.5 text-[13px] text-[var(--muted)]">
                    <Lock className="w-4 h-4 text-[var(--cobalt)] shrink-0 mt-0.5" />
                    <span>
                      Reviews ({totalDisplayReviewCount}) are locked for this account until an Admin unlocks reader reviews for you.
                    </span>
                  </div>
                ) : (
                  <p className="text-[13px] text-[var(--muted)] m-0 p-4 bg-[var(--paper)] border border-[var(--rule-soft)]">
                    No reader reviews visible for this edition yet.
                  </p>
                )
              ) : (
                <div className="space-y-3">
                  <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
                    {visibleProductReviews.map((rev) => (
                      <article
                        key={rev.id}
                        className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div
                              className="flex items-center gap-0.5 text-[var(--cobalt)]"
                              aria-label={`${rev.rating} out of 5 stars`}
                            >
                              {Array.from({ length: 5 }, (_, idx) => (
                                <Star
                                  key={idx}
                                  className={`w-3 h-3 ${idx < rev.rating ? 'fill-current' : 'opacity-25'}`}
                                />
                              ))}
                            </div>
                            <span className="lbl text-[10px] text-[var(--ink)]">{rev.author}</span>
                          </div>
                          <span className="lbl text-[9px] text-[var(--muted)]">
                            {new Date(rev.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="text-[13.5px] leading-relaxed text-[var(--ink)] m-0">
                          {rev.comment}
                        </p>
                      </article>
                    ))}
                  </div>

                  {reviewsLockedForStorefront && (
                    <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-start gap-2 text-[12px] text-[var(--muted)]">
                      <Lock className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0 mt-0.5" />
                      <span>
                        Showing {visibleProductReviews.length} of {totalDisplayReviewCount} reviews ·
                        Additional reviews remain locked until unlocked by Admin for your account.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Star Rating & Comment Form */}
              {!isSignedIn ? (
                <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="lbl text-[10px] text-[var(--ink)]">Rate This Edition</div>
                    <p className="text-[12.5px] text-[var(--muted)] m-0">
                      Sign in to share a verified reader review.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRequestLogin?.()}
                    className="h-9 px-4 bg-[var(--cobalt)] text-white lbl border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer transition-colors"
                  >
                    Sign In to Review
                  </button>
                </div>
              ) : hasAlreadyReviewed ? (
                <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
                  <Check className="w-4 h-4 text-[var(--cobalt)] shrink-0" />
                  <span>You have already published a reader review for this edition.</span>
                </div>
              ) : (
                <form
                  noValidate
                  onSubmit={(e) => void handleReviewSubmit(e)}
                  className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="lbl text-[10px] text-[var(--ink)]">Rate This Edition</span>
                    <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                      {[1, 2, 3, 4, 5].map((starVal) => {
                        const activeStar = starVal <= (hoverRating || reviewRating);
                        return (
                          <button
                            key={starVal}
                            type="button"
                            role="radio"
                            disabled={reviewSubmitting}
                            aria-checked={reviewRating === starVal}
                            aria-label={`Rate ${starVal} out of 5 stars`}
                            onMouseEnter={() => setHoverRating(starVal)}
                            onMouseLeave={() => setHoverRating(0)}
                            onClick={() => setReviewRating(starVal)}
                            className={`p-1 bg-transparent border-0 cursor-pointer transition-transform hover:scale-110 ${
                              activeStar ? 'text-[var(--cobalt)]' : 'text-[var(--muted)] opacity-45'
                            }`}
                          >
                            <Star className={`w-4 h-4 ${activeStar ? 'fill-current' : ''}`} />
                          </button>
                        );
                      })}
                      <span className="lbl text-[9.5px] text-[var(--muted)] ml-1 tabular-nums">
                        {reviewRating}/5
                      </span>
                    </div>
                  </div>

                  <input
                    type="text"
                    disabled={reviewSubmitting}
                    value={reviewAuthor}
                    onChange={(e) => setReviewAuthor(e.target.value)}
                    placeholder="Your name (optional)"
                    aria-label="Reviewer name"
                    className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--cobalt)] focus:outline-none"
                  />

                  <textarea
                    rows={3}
                    required
                    disabled={reviewSubmitting}
                    value={reviewComment}
                    onChange={(e) => {
                      setReviewComment(e.target.value);
                      if (reviewError) setReviewError('');
                    }}
                    placeholder="Write your review or feedback on this edition..."
                    aria-label="Review comment"
                    className="w-full p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--cobalt)] focus:outline-none resize-y"
                  />

                  {reviewError && (
                    <p role="alert" className="text-[12px] text-[var(--vermilion)] m-0">
                      {reviewError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="submit"
                      disabled={reviewSubmitting}
                      className="h-9 px-4 bg-[var(--ink)] text-[var(--paper)] lbl border border-[var(--ink)] hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)] cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {reviewSubmitting ? 'Submitting...' : 'Submit Review'}
                    </button>
                    {reviewSubmitted && (
                      <span role="status" className="lbl text-[10px] text-[var(--cobalt)] inline-flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        <span>Review added</span>
                      </span>
                    )}
                  </div>
                </form>
              )}
            </div>
          </div>

          {/* Right Ink-Blot Artwork Column */}
          <div className="detail-media flex flex-col items-center justify-center lg:sticky lg:top-24">
            <EditableWrapper
              active={canInlineEdit}
              label="Cover Artwork"
              onEdit={() =>
                onEditTarget?.({
                  kind: 'PRODUCT_IMAGE',
                  productId: active.id,
                  label: `Cover Artwork · ${active.title}`,
                  currentUrl: active.coverImageUrl,
                })
              }
            >
              <svg
                className="poster-svg"
                viewBox="0 0 474 900"
                role="img"
                aria-label={`${active.title} cover artwork`}
              >
                <defs>
                  <filter id={blotFilterId} x="-25%" y="-25%" width="150%" height="150%">
                    <feTurbulence
                      type="fractalNoise"
                      baseFrequency="0.014"
                      numOctaves={3}
                      seed={7}
                      result="noise"
                    />
                    <feDisplacementMap
                      ref={dispRef}
                      in="SourceGraphic"
                      in2="noise"
                      scale={120}
                      xChannelSelector="R"
                      yChannelSelector="G"
                    />
                  </filter>
                  <mask id={maskId}>
                    <rect width="474" height="900" fill="black" />
                    <g filter={`url(#${blotFilterId})`}>
                      {BLOB_COORDS.map((b, i) => (
                        <circle
                          key={i}
                          ref={(el) => {
                            circleRefs.current[i] = el;
                          }}
                          cx={b.cx}
                          cy={b.cy}
                          r={b.baseR}
                          fill="white"
                        />
                      ))}
                    </g>
                  </mask>
                </defs>
                {active.coverBgColor && (
                  <rect
                    width="474"
                    height="900"
                    fill={active.coverBgColor}
                    mask={`url(#${maskId})`}
                  />
                )}
                {displayedCoverUrl && (
                  <image
                    href={displayedCoverUrl}
                    width="474"
                    height="900"
                    mask={`url(#${maskId})`}
                    preserveAspectRatio={
                      selectedMediaIdx === 0 && !active.coverImageUrl
                        ? 'xMidYMid slice'
                        : 'xMidYMid meet'
                    }
                  />
                )}
              </svg>
            </EditableWrapper>

            {galleryImages.length > 1 && (
              <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    onClick={() => setSelectedMediaIdx(idx)}
                    aria-label={`View gallery image ${idx + 1}`}
                    className={`w-12 h-16 p-0.5 bg-[var(--paper)] border cursor-pointer transition-colors ${
                      idx === selectedMediaIdx
                        ? 'border-[var(--cobalt)] ring-1 ring-[var(--cobalt)]'
                        : 'border-[var(--rule-soft)] hover:border-[var(--ink)]'
                    }`}
                  >
                    <img
                      src={imgUrl}
                      alt=""
                      className="w-full h-full object-contain"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Unlocked Chapter Reader & Protected File Download Modal */}
      {active && isChapterViewerOpen && chapterState.unlocked && chapterState.chapters.length > 0 && (
        <div
          className="fixed inset-0 z-[94] bg-black/65 backdrop-blur-[3px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${active.title} Chapters`}
          onClick={() => setChapterViewerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85vh] bg-[var(--sheet)] border border-[var(--rule)] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--rule)] flex items-center justify-between gap-3 bg-[var(--paper)]">
              <div className="min-w-0">
                <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                  Unlocked Chapters ({chapterState.chapters.length})
                </div>
                <h3 className="font-serif-editorial text-2xl m-0 mt-0.5 truncate">
                  {active.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setChapterViewerOpen(false)}
                className="box lbl shrink-0"
              >
                <X className="w-3 h-3 mr-1" />
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {chapterDownloadErr && (
                <div
                  role="alert"
                  className="p-3 bg-[var(--paper)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)]"
                >
                  {chapterDownloadErr}
                </div>
              )}

              {chapterState.chapters.map((chap, idx) => {
                const isSelected = activeChapterId === chap.id;
                const hasChapterFile = Boolean(chap.hasFile || chap.externalUrl || chap.fileName);
                const extLink = chapterExternalLinks[chap.id] || chap.externalUrl;
                return (
                  <div
                    key={chap.id}
                    className={`p-4 border transition-colors space-y-2.5 ${
                      isSelected
                        ? 'bg-[var(--paper)] border-[var(--cobalt)]'
                        : 'bg-[var(--paper)] border-[var(--rule-soft)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveChapterId(isSelected ? null : chap.id)}
                        className="text-left bg-transparent border-0 p-0 cursor-pointer flex-1 min-w-0"
                      >
                        <div className="lbl text-[9px] text-[var(--cobalt)]">
                          Chapter {String(idx + 1).padStart(2, '0')}
                        </div>
                        <div className="font-serif-editorial text-xl text-[var(--ink)] leading-snug">
                          {chap.title}
                        </div>
                      </button>

                      {hasChapterFile && (
                        <button
                          type="button"
                          disabled={downloadingChapterId === chap.id}
                          onClick={() => void handleDownloadChapterClick(chap)}
                          className="h-8 px-3 bg-[var(--cobalt)] text-white lbl text-[9.5px] border-0 inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 shrink-0"
                        >
                          <Download className="w-3 h-3" />
                          <span>
                            {downloadingChapterId === chap.id
                              ? 'Preparing...'
                              : chap.fileName
                                ? `Download ${chap.fileName}`
                                : 'Download Chapter File'}
                          </span>
                        </button>
                      )}
                    </div>

                    {chap.description ? (
                      <p className="text-[13.5px] leading-relaxed text-[var(--ink)] m-0 whitespace-pre-line">
                        {chap.description}
                      </p>
                    ) : (
                      <p className="text-[12px] text-[var(--muted)] m-0">
                        Chapter unlocked in your edition library.
                      </p>
                    )}

                    {extLink && (
                      <a
                        href={extLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 lbl text-[9.5px] text-[var(--cobalt)] underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open External Chapter Resource</span>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
