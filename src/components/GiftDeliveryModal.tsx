import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Gift,
  Sparkles,
  X,
} from 'lucide-react';
import { Product, validateSafeImageUrl } from '../data/products';
import { OrderCashbackSummary, OwnedEdition } from '../utils/storage';
import { formatInrExact } from '../data/products';
import { ProductTextures } from '../utils/textures';
import { getBookCoverAspectRatio, useCoverAspectRatios } from '../utils/coverAspect';

interface GiftDeliveryModalProps {
  open: boolean;
  edition: OwnedEdition | null;
  product?: Product | null;
  textures: Record<string, ProductTextures>;
  cashback?: OrderCashbackSummary;
  onClose: () => void;
  onOpenProduct: (edition: OwnedEdition) => Promise<{
    ok?: boolean;
    deliverableMissing?: boolean;
    externalUrl?: string | null;
    error?: string;
  } | void> | void;
  onDownloadLicense?: (edition: OwnedEdition) => void;
  onOpenLibrary?: () => void;
}

type RevealStage = 'BOX_CLOSED' | 'OPENING' | 'REVEALED';

export const GiftDeliveryModal: React.FC<GiftDeliveryModalProps> = ({
  open,
  edition,
  product,
  textures,
  cashback,
  onClose,
  onOpenProduct,
  onDownloadLicense,
  onOpenLibrary,
}) => {
  const [stage, setStage] = useState<RevealStage>('BOX_CLOSED');
  const [openingBusy, setOpeningBusy] = useState(false);
  const [unlockedExternalUrl, setUnlockedExternalUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    if (!open || !edition) {
      setStage('BOX_CLOSED');
      setOpeningBusy(false);
      setUnlockedExternalUrl(null);
      setErrorMsg('');
      setCopiedKey(false);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      setStage('REVEALED');
      return;
    }

    setStage('BOX_CLOSED');
    const t1 = window.setTimeout(() => {
      setStage('OPENING');
    }, 180);
    const t2 = window.setTimeout(() => {
      setStage('REVEALED');
    }, 1020);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open, edition?.orderId, edition?.productId]);

  const rawCover =
    open && edition ? product?.coverImageUrl || textures[edition.productId]?.coverUrl : undefined;
  const coverCheck = rawCover ? validateSafeImageUrl(rawCover) : null;
  const coverSrc = coverCheck?.valid ? coverCheck.normalized : undefined;
  const coverRatios = useCoverAspectRatios([product?.coverImageUrl ? coverSrc : undefined]);
  const coverAr = getBookCoverAspectRatio(
    product?.coverImageUrl ? coverSrc : undefined,
    coverRatios,
  );

  if (!open || !edition) return null;

  const handleCopyKey = () => {
    navigator.clipboard?.writeText(edition.licenseKey).catch(() => {});
    setCopiedKey(true);
    window.setTimeout(() => setCopiedKey(false), 1600);
  };

  const handleOpenProductClick = async () => {
    if (openingBusy) return;
    setOpeningBusy(true);
    setErrorMsg('');
    try {
      const res = await onOpenProduct(edition);
      if (res && typeof res === 'object') {
        if (res.externalUrl) {
          setUnlockedExternalUrl(res.externalUrl);
        }
        if (res.error) {
          setErrorMsg(res.error);
        }
      }
    } finally {
      setOpeningBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[92] bg-black/70 backdrop-blur-[4px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Unlocked Edition Reveal — ${edition.title}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gift-modal-shell relative w-full max-w-lg bg-[#151412] text-[#F4EFE4] border border-[#D8B66B]/55 shadow-[0_38px_90px_-24px_rgba(0,0,0,0.85)] overflow-hidden"
      >
        <div className="gift-ambient-glow" aria-hidden="true" />

        {/* Header */}
        <div className="relative z-10 px-6 py-4 border-b border-[#D8B66B]/25 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="lbl text-[9.5px] text-[#E7C983] inline-flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" />
              <span>Verified Paid Delivery · {edition.orderId}</span>
            </div>
            <h2 className="font-serif-editorial text-2xl m-0 mt-0.5 text-[#F4EFE4] truncate">
              {stage === 'REVEALED' ? 'Your Edition Is Unlocked' : 'Unsealing Your Edition'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close reveal modal"
            className="h-8 px-3 bg-transparent border border-[#D8B66B]/45 text-[#E7C983] lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer hover:bg-[#D8B66B] hover:text-[#151412] transition-colors shrink-0"
          >
            <X className="w-3 h-3" />
            <span>Close</span>
          </button>
        </div>

        {/* 3D Mystery Box -> Edition Reveal Stage */}
        <div className="relative z-10 px-6 py-6 space-y-5">
          <div className={`gift-stage is-${stage.toLowerCase()}`}>
            <div className="gift-glow-rays" aria-hidden="true" />

            {/* 3D Lid + Base Box */}
            <div
              className="gift-box-3d"
              role="button"
              tabIndex={stage === 'BOX_CLOSED' ? 0 : -1}
              aria-label="Open gift box"
              onClick={() => {
                if (stage === 'BOX_CLOSED') setStage('REVEALED');
              }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && stage === 'BOX_CLOSED') {
                  e.preventDefault();
                  setStage('REVEALED');
                }
              }}
            >
              <div className="gift-box-lid">
                <div className="gift-ribbon-top" />
                <div className="gift-bow">
                  <Gift className="w-5 h-5 text-[#151412]" strokeWidth={1.8} />
                </div>
              </div>
              <div className="gift-box-base">
                <div className="gift-ribbon-front" />
                <span className="lbl text-[8.5px] tracking-[0.2em] text-[#E7C983]/85">
                  AURAX VAULT
                </span>
              </div>
            </div>

            {/* Emerging 3D Edition Cover */}
            <div className="gift-cover-reveal">
              <div
                className="gift-cover-card"
                style={
                  product?.coverImageUrl
                    ? {
                        backgroundColor: product?.coverBgColor || '#1D1B18',
                        width: `${Math.round(202 * coverAr)}px`,
                      }
                    : { backgroundColor: product?.coverBgColor || '#1D1B18' }
                }
              >
                {coverSrc ? (
                  <img
                    src={coverSrc}
                    alt={edition.title}
                    className={`w-full h-full ${product?.coverImageUrl ? 'object-contain' : 'object-cover'}`}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                    <span className="lbl text-[8.5px] text-[#E7C983] mb-1">
                      {edition.categoryLabel}
                    </span>
                    <span className="font-serif-editorial text-lg text-[#F4EFE4] leading-tight">
                      {edition.title}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Edition Details (revealed cleanly once box opens) */}
          <div
            className={`space-y-4 transition-all duration-500 ${
              stage === 'REVEALED'
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
          >
            <div className="text-center space-y-1">
              <div className="lbl text-[9.5px] text-[#D8B66B]">
                {edition.categoryLabel} · {edition.shortFormat} · {edition.version}
              </div>
              <h3 className="font-serif-editorial text-3xl leading-tight m-0 text-[#F4EFE4]">
                {edition.title}
              </h3>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#1D1B17] border border-[#D8B66B]/30">
              <div className="min-w-0">
                <div className="lbl text-[8.5px] text-[#B6AF9F]">License Key</div>
                <code className="text-[11.5px] font-mono text-[#F4EFE4] tracking-wider break-all">
                  {edition.licenseKey}
                </code>
              </div>
              <button
                type="button"
                onClick={handleCopyKey}
                className="h-7 px-2.5 bg-transparent border border-[#D8B66B]/45 text-[#E7C983] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer hover:bg-[#D8B66B] hover:text-[#151412] transition-colors shrink-0"
              >
                {copiedKey ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {cashback && (
              <div className="px-3 py-2 bg-[#1D1B17] border border-[#D8B66B]/30 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="text-[#D0C8B8]">
                  Test cashback coupon <strong className="text-[#E7C983]">{cashback.couponCode}</strong> (
                  {formatInrExact(cashback.cashbackAmountInr)} · Test-Only)
                </span>
                <span className="lbl text-[9px] px-2 py-0.5 bg-[#D8B66B]/15 text-[#E7C983] border border-[#D8B66B]/40">
                  {cashback.cashbackStatus}
                </span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-2.5 bg-[#2A1412] border border-[var(--vermilion)] text-[12px] text-[#FFD8D3] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--vermilion)]" />
                <span>{errorMsg}</span>
              </div>
            )}

            {unlockedExternalUrl && (
              <a
                href={unlockedExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 px-4 bg-[#1F3FB0] text-white lbl inline-flex items-center justify-center gap-2 hover:bg-[#2F53D0] transition-colors no-underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open External Edition Link</span>
              </a>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={openingBusy}
                onClick={() => void handleOpenProductClick()}
                className="flex-1 h-11 px-5 bg-[#D8B66B] border border-[#D8B66B] text-[#151412] lbl cursor-pointer hover:bg-[#F4EFE4] hover:border-[#F4EFE4] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{openingBusy ? 'Preparing Download...' : 'Download Product File'}</span>
              </button>

              {onDownloadLicense && (
                <button
                  type="button"
                  onClick={() => onDownloadLicense(edition)}
                  className="h-11 px-4 bg-transparent border border-[#D8B66B]/40 text-[#E7C983] lbl cursor-pointer hover:border-[#D8B66B] hover:text-[#F4EFE4] transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>License (.txt)</span>
                </button>
              )}

              {onOpenLibrary && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLibrary();
                  }}
                  className="h-11 px-4 bg-transparent border border-[#D8B66B]/50 text-[#F4EFE4] lbl cursor-pointer hover:border-[#D8B66B] hover:text-[#E7C983] transition-colors"
                >
                  Open Library
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
