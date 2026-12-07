import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Cloud, Pencil, Upload, X } from 'lucide-react';
import {
  type FaqItem,
  type Product,
  type ProductCustomSection,
  type ProductSpecification,
  type SiteContent,
  computeDiscountPercentFromPrices,
  computeTargetPriceFromDiscount,
  formatDisplayRating,
  formatInrPrice,
  getBasePriceInr,
  getEffectivePriceInr,
  normalizeDiscountPercent,
  normalizeDisplayRating,
  validateSafeImageUrl,
} from '../data/products';
import type { HomepageInsightsConfig } from '../data/insights';
import type { EditTarget } from './EditableOverlay';
import { type CmsWriteResult, isSupabaseConfigured } from '../utils/supabaseCms';
import { compressImageToWebpDataUrl } from '../utils/imageOptimize';

interface ContextualEditModalProps {
  target: EditTarget | null;
  products: Product[];
  siteContent: SiteContent;
  insights: HomepageInsightsConfig;
  faqs: FaqItem[];
  onClose: () => void;
  onApplySiteContent: (patch: Partial<SiteContent>) => Promise<CmsWriteResult>;
  onApplyProduct: (productId: string, patch: Partial<Product>) => Promise<CmsWriteResult>;
  onApplyInsights: (next: HomepageInsightsConfig) => Promise<CmsWriteResult>;
  onApplyFaq: (faq: FaqItem) => Promise<CmsWriteResult>;
}

export const ContextualEditModal: React.FC<ContextualEditModalProps> = ({
  target,
  products,
  siteContent,
  insights,
  faqs,
  onClose,
  onApplySiteContent,
  onApplyProduct,
  onApplyInsights,
  onApplyFaq,
}) => {
  const [textVal, setTextVal] = useState('');
  const [secondaryText, setSecondaryText] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [numPrimary, setNumPrimary] = useState<number>(0);
  const [numSecondary, setNumSecondary] = useState<number>(0);
  const [priceInrStr, setPriceInrStr] = useState<string>('499');
  const [targetPriceInrStr, setTargetPriceInrStr] = useState<string>('499');
  const [discountStr, setDiscountStr] = useState<string>('0');
  const [imageData, setImageData] = useState<string>('');
  const [specsList, setSpecsList] = useState<ProductSpecification[]>([]);
  const [customSectionsList, setCustomSectionsList] = useState<ProductCustomSection[]>([]);
  const [metaFields, setMetaFields] = useState({
    shortFormat: '',
    formatInfo: '',
    pagesOrSpecs: '',
    fileSize: '',
    language: '',
    version: '',
  });
  const [imageOptimizing, setImageOptimizing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!target) return;
    if (target.kind === 'SITE_CONTENT') {
      setTextVal(String(siteContent[target.field] ?? target.value ?? ''));
    } else if (target.kind === 'PRODUCT_TEXT') {
      const prod = products.find((p) => p.id === target.productId);
      setTextVal(String((prod && prod[target.field]) ?? target.value ?? ''));
    } else if (target.kind === 'PRODUCT_PRICING') {
      const prod = products.find((p) => p.id === target.productId);
      const base = prod ? getBasePriceInr(prod) : 499;
      const eff = prod ? getEffectivePriceInr(prod) : base;
      const disc = normalizeDiscountPercent(
        prod?.discountPercent ?? computeDiscountPercentFromPrices(base, eff),
      );
      setPriceInrStr(String(base));
      setTargetPriceInrStr(String(eff));
      setDiscountStr(String(disc));
      setTextVal(prod?.originalPriceLabel || '');
    } else if (target.kind === 'PRODUCT_RATING') {
      const prod = products.find((p) => p.id === target.productId);
      setTextVal(formatDisplayRating(prod?.displayRating) || '');
    } else if (target.kind === 'PRODUCT_IMAGE') {
      const prod = products.find((p) => p.id === target.productId);
      setImageData(prod?.coverImageUrl || target.currentUrl || '');
    } else if (target.kind === 'PRODUCT_LIST') {
      const prod = products.find((p) => p.id === target.productId);
      const arr = (prod && prod[target.field]) || [];
      setTextVal(target.mode === 'comma' ? arr.join(', ') : arr.join('\n'));
    } else if (target.kind === 'PRODUCT_SPECS') {
      const prod = products.find((p) => p.id === target.productId);
      setSpecsList(
        (prod?.specifications || []).map((s) => ({
          label: s.label || '',
          value: s.value || '',
        })),
      );
    } else if (target.kind === 'PRODUCT_CUSTOM_SECTIONS') {
      const prod = products.find((p) => p.id === target.productId);
      setCustomSectionsList(
        (prod?.customSections || []).map((sec) => ({
          id: sec.id || `sec-${Math.random().toString(36).slice(2, 7)}`,
          heading: sec.heading || '',
          content: sec.content || '',
        })),
      );
    } else if (target.kind === 'PRODUCT_META') {
      const prod = products.find((p) => p.id === target.productId);
      setMetaFields({
        shortFormat: prod?.shortFormat || '',
        formatInfo: prod?.formatInfo || '',
        pagesOrSpecs: prod?.pagesOrSpecs || '',
        fileSize: prod?.fileSize || '',
        language: prod?.language || '',
        version: prod?.version || '',
      });
    } else if (target.kind === 'INSIGHTS_META') {
      setTextVal(String(insights[target.field] ?? target.value ?? ''));
    } else if (target.kind === 'TOP_RATED_ITEM') {
      const item = insights.topRatedItems[target.index];
      if (item) {
        setSelectedProductId(item.productId);
        setNumPrimary(item.rating);
        setNumSecondary(item.reviewCount);
        setTextVal(item.reviewQuote);
        setSecondaryText(item.reviewer);
      }
    } else if (target.kind === 'BESTSELLER_ITEM') {
      setSelectedProductId(insights.bestsellerProductId);
      setNumPrimary(insights.bestsellerPurchaseCount);
      setTextVal(insights.bestsellerBadgeLabel);
      setSecondaryText(insights.bestsellerCountLabel);
    } else if (target.kind === 'PURCHASED_TODAY_COUNT') {
      setNumPrimary(insights.purchasedTodayCount);
      setTextVal(insights.purchasedTodayUnitLabel);
    } else if (target.kind === 'INSIGHT_HIGHLIGHT') {
      const hl = insights.purchasedTodayHighlights[target.index];
      if (hl) {
        setTextVal(hl.label);
        setSecondaryText(hl.detail);
      }
    } else if (target.kind === 'FAQ') {
      const fq = faqs.find((f) => f.id === target.faqId);
      if (fq) {
        setTextVal(fq.q);
        setSecondaryText(fq.a);
      }
    }
    setErrorMsg('');
    setImageOptimizing(false);
  }, [target, products, siteContent, insights, faqs]);

  if (!target) return null;

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setImageOptimizing(true);
    setErrorMsg('');
    try {
      const optimized = await compressImageToWebpDataUrl(file, 1400, 0.85);
      if (optimized) {
        setImageData(optimized);
      } else {
        setErrorMsg('Unable to read uploaded image file.');
      }
    } finally {
      setImageOptimizing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || imageOptimizing) return;
    setSaving(true);
    setErrorMsg('');
    try {
      let res: CmsWriteResult = { ok: true };
      if (target.kind === 'SITE_CONTENT') {
        res = await onApplySiteContent({ [target.field]: textVal });
      } else if (target.kind === 'PRODUCT_TEXT') {
        res = await onApplyProduct(target.productId, { [target.field]: textVal });
      } else if (target.kind === 'PRODUCT_PRICING') {
        const parsedInr = Number(priceInrStr);
        if (!priceInrStr.trim() || !Number.isFinite(parsedInr) || parsedInr < 1) {
          setErrorMsg('Please enter a valid positive INR Base Price (₹1 or more, e.g. 149).');
          setSaving(false);
          return;
        }
        const roundedBaseInr = Math.round(parsedInr);
        const parsedTargetRaw = Number(targetPriceInrStr);
        const parsedDiscRaw = normalizeDiscountPercent(discountStr);
        let finalTargetInr: number;
        let finalDiscount: number;
        if (targetPriceInrStr.trim() && Number.isFinite(parsedTargetRaw)) {
          if (parsedTargetRaw < 1 || parsedTargetRaw > roundedBaseInr) {
            setErrorMsg(
              `Target Selling Price must be between ₹1 and Base Price (${formatInrPrice(roundedBaseInr)}).`,
            );
            setSaving(false);
            return;
          }
          finalTargetInr = Math.round(parsedTargetRaw);
          const computedDisc = computeDiscountPercentFromPrices(roundedBaseInr, finalTargetInr);
          // Preserve exact 2-decimal discount typed by admin if it maps to the same integer rupee selling price
          finalDiscount =
            discountStr.trim() &&
            computeTargetPriceFromDiscount(roundedBaseInr, parsedDiscRaw) === finalTargetInr
              ? parsedDiscRaw
              : computedDisc;
        } else {
          finalDiscount = parsedDiscRaw;
          finalTargetInr = computeTargetPriceFromDiscount(roundedBaseInr, finalDiscount);
        }

        res = await onApplyProduct(target.productId, {
          priceInr: roundedBaseInr,
          targetPriceInr: finalTargetInr,
          priceUsd: Math.max(1, Math.round(roundedBaseInr / 85)),
          discountPercent: finalDiscount,
          originalPriceLabel: textVal.trim() || undefined,
        });
      } else if (target.kind === 'PRODUCT_RATING') {
        const trimmed = textVal.trim();
        if (!trimmed) {
          res = await onApplyProduct(target.productId, { displayRating: undefined });
        } else {
          const parsed = Number(trimmed);
          if (!Number.isFinite(parsed) || parsed < 1 || parsed > 5) {
            setErrorMsg('Display rating must be between 1.0 and 5.0 (or leave blank to clear).');
            setSaving(false);
            return;
          }
          res = await onApplyProduct(target.productId, {
            displayRating: normalizeDisplayRating(parsed),
          });
        }
      } else if (target.kind === 'PRODUCT_IMAGE') {
        const imgCheck = validateSafeImageUrl(imageData);
        if (!imgCheck.valid) {
          setErrorMsg(imgCheck.error || 'Please enter a valid https:// or /assets/... image URL.');
          setSaving(false);
          return;
        }
        res = await onApplyProduct(target.productId, {
          coverImageUrl: imgCheck.normalized || undefined,
        });
      } else if (target.kind === 'PRODUCT_LIST') {
        const items = textVal
          .split(target.mode === 'comma' ? ',' : '\n')
          .map((s) => s.trim())
          .filter(Boolean);
        res = await onApplyProduct(target.productId, {
          [target.field]:
            target.field === 'highlights'
              ? items.length > 0
                ? items
                : ['Instant DRM-free download']
              : items.length > 0
                ? items
                : undefined,
        });
      } else if (target.kind === 'PRODUCT_SPECS') {
        const cleanSpecs = specsList
          .map((s) => ({ label: s.label.trim(), value: s.value.trim() }))
          .filter((s) => s.label && s.value);
        res = await onApplyProduct(target.productId, {
          specifications: cleanSpecs.length > 0 ? cleanSpecs : undefined,
        });
      } else if (target.kind === 'PRODUCT_CUSTOM_SECTIONS') {
        const cleanSec = customSectionsList
          .map((sec) => ({
            id: sec.id || `sec-${Date.now().toString(36)}`,
            heading: sec.heading.trim(),
            content: sec.content.trim(),
          }))
          .filter((sec) => sec.heading || sec.content);
        res = await onApplyProduct(target.productId, {
          customSections: cleanSec.length > 0 ? cleanSec : undefined,
        });
      } else if (target.kind === 'PRODUCT_META') {
        res = await onApplyProduct(target.productId, {
          shortFormat: metaFields.shortFormat.trim() || 'Digital',
          formatInfo: metaFields.formatInfo.trim() || undefined,
          pagesOrSpecs: metaFields.pagesOrSpecs.trim() || 'Digital Bundle',
          fileSize: metaFields.fileSize.trim() || 'Digital Archive',
          language: metaFields.language.trim() || undefined,
          version: metaFields.version.trim() || 'v1.0',
        });
      } else if (target.kind === 'INSIGHTS_META') {
        res = await onApplyInsights({ ...insights, [target.field]: textVal });
      } else if (target.kind === 'TOP_RATED_ITEM') {
        const nextItems = [...insights.topRatedItems];
        nextItems[target.index] = {
          productId: selectedProductId,
          rating: Math.min(5, Math.max(1, Number(numPrimary) || 4.8)),
          reviewCount: Math.max(0, Math.round(Number(numSecondary) || 0)),
          reviewQuote: textVal.trim(),
          reviewer: secondaryText.trim(),
        };
        res = await onApplyInsights({ ...insights, topRatedItems: nextItems });
      } else if (target.kind === 'BESTSELLER_ITEM') {
        res = await onApplyInsights({
          ...insights,
          bestsellerProductId: selectedProductId,
          bestsellerPurchaseCount: Math.max(0, Math.round(Number(numPrimary) || 0)),
          bestsellerBadgeLabel: textVal.trim() || '#1 Bestseller',
          bestsellerCountLabel: secondaryText.trim() || 'Purchases Last Month',
        });
      } else if (target.kind === 'PURCHASED_TODAY_COUNT') {
        res = await onApplyInsights({
          ...insights,
          purchasedTodayCount: Math.max(0, Math.round(Number(numPrimary) || 0)),
          purchasedTodayUnitLabel: textVal.trim() || 'Editions Collected Today',
        });
      } else if (target.kind === 'INSIGHT_HIGHLIGHT') {
        const nextHl = [...insights.purchasedTodayHighlights];
        nextHl[target.index] = {
          label: textVal.trim(),
          detail: secondaryText.trim(),
        };
        res = await onApplyInsights({ ...insights, purchasedTodayHighlights: nextHl });
      } else if (target.kind === 'FAQ') {
        res = await onApplyFaq({
          id: target.faqId,
          q: textVal.trim(),
          a: secondaryText.trim(),
        });
      }

      if (!res.ok) {
        setErrorMsg(res.error || 'Failed to publish update to Supabase.');
        return;
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected error saving CMS update.');
    } finally {
      setSaving(false);
    }
  };

  const supabaseEnabled = isSupabaseConfigured();

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${target.label}`}
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--sheet)] text-[var(--ink)] border border-[var(--rule)] shadow-[0_32px_72px_-20px_rgba(10,8,6,0.65)] p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-[var(--rule-soft)]">
          <div>
            <div className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5 mb-1">
              <Pencil className="w-3 h-3" />
              <span>Inline Live Editor</span>
            </div>
            <h3 className="font-serif-editorial text-2xl m-0">{target.label}</h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="box lbl disabled:opacity-50"
          >
            <X className="w-3 h-3 mr-1" />
            Close
          </button>
        </div>

        {/* Dynamic contextual controls */}
        {(target.kind === 'SITE_CONTENT' ||
          target.kind === 'PRODUCT_TEXT' ||
          target.kind === 'INSIGHTS_META') && (
          <div>
            <label className="lbl text-[10px] text-[var(--muted)] block mb-1.5">
              Content Text
            </label>
            {target.kind !== 'INSIGHTS_META' && target.multiline ? (
              <textarea
                rows={4}
                required
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                className="w-full p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[14px] focus:border-[var(--cobalt)] focus:outline-none"
              />
            ) : (
              <input
                type="text"
                required
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[14px] focus:border-[var(--cobalt)] focus:outline-none"
              />
            )}
          </div>
        )}

        {target.kind === 'PRODUCT_PRICING' &&
          (() => {
            const pInr = Math.max(0, Math.round(Number(priceInrStr) || 0));
            const targetInrNum = Math.max(0, Math.round(Number(targetPriceInrStr) || 0));
            const disc = normalizeDiscountPercent(discountStr);
            const effInr =
              pInr > 0
                ? targetPriceInrStr.trim() && targetInrNum >= 1 && targetInrNum <= pInr
                  ? targetInrNum
                  : computeTargetPriceFromDiscount(pInr, disc)
                : 0;
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)]">
                  <span className="lbl text-[10px] text-[var(--muted)]">Storefront Selling Price</span>
                  <span className="font-serif-editorial text-xl text-[var(--cobalt)] tabular-nums">
                    {effInr > 0 ? `${formatInrPrice(effInr)} (-${disc}%)` : 'Enter ₹ amount'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Base Price (INR ₹) *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={priceInrStr}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, '');
                        setPriceInrStr(digits);
                        if (digits !== '') {
                          const baseVal = Number(digits);
                          if (Number.isFinite(baseVal) && baseVal >= 1) {
                            const currDisc = normalizeDiscountPercent(discountStr);
                            setTargetPriceInrStr(
                              String(computeTargetPriceFromDiscount(baseVal, currDisc)),
                            );
                          }
                        }
                      }}
                      placeholder="e.g. 149"
                      className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[14px] focus:border-[var(--cobalt)] focus:outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Target Selling Price (₹)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={targetPriceInrStr}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, '');
                        setTargetPriceInrStr(digits);
                        const baseVal = Number(priceInrStr);
                        if (digits !== '' && Number.isFinite(baseVal) && baseVal >= 1) {
                          const tVal = Number(digits);
                          setDiscountStr(
                            String(computeDiscountPercentFromPrices(baseVal, tVal)),
                          );
                        }
                      }}
                      placeholder="e.g. 49"
                      className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[14px] focus:border-[var(--cobalt)] focus:outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                      Discount (0–99.99%)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={discountStr}
                      onChange={(e) => {
                        let clean = e.target.value.replace(/[^0-9.]/g, '');
                        const parts = clean.split('.');
                        if (parts.length > 2) {
                          clean = `${parts[0]}.${parts.slice(1).join('')}`;
                        }
                        if (parts.length === 2 && parts[1].length > 2) {
                          clean = `${parts[0]}.${parts[1].slice(0, 2)}`;
                        }
                        setDiscountStr(clean);
                        const baseVal = Number(priceInrStr);
                        if (clean !== '' && Number.isFinite(baseVal) && baseVal >= 1) {
                          const norm = normalizeDiscountPercent(clean);
                          setTargetPriceInrStr(
                            String(computeTargetPriceFromDiscount(baseVal, norm)),
                          );
                        } else if (clean === '' && Number.isFinite(baseVal) && baseVal >= 1) {
                          setTargetPriceInrStr(String(Math.round(baseVal)));
                        }
                      }}
                      placeholder="e.g. 67.11"
                      className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[14px] focus:border-[var(--cobalt)] focus:outline-none tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                    Original Price Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={textVal}
                    onChange={(e) => setTextVal(e.target.value)}
                    placeholder="e.g. Launch Offer · Limited"
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                </div>
              </div>
            );
          })()}

        {target.kind === 'PRODUCT_RATING' && (
          <div className="space-y-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1.5">
                Storefront Display Rating (1.0 – 5.0, or leave blank to hide)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={textVal}
                  placeholder="e.g. 4.8"
                  onChange={(e) =>
                    setTextVal(
                      e.target.value
                        .replace(/[^0-9.]/g, '')
                        .replace(/(\..*)\./g, '$1'),
                    )
                  }
                  className="flex-1 h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[14px] focus:border-[var(--cobalt)] focus:outline-none tabular-nums"
                />
                {textVal.trim() && (
                  <button
                    type="button"
                    onClick={() => setTextVal('')}
                    className="h-10 px-3 border border-[var(--rule-soft)] bg-transparent text-[var(--muted)] lbl text-[10px] cursor-pointer hover:text-[var(--vermilion)] hover:border-[var(--vermilion)]"
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="text-[11.5px] text-[var(--muted)] m-0 mt-1.5">
                Shown directly above this book cover on the storefront. Does not alter or create customer reviews.
              </p>
            </div>
          </div>
        )}

        {target.kind === 'PRODUCT_IMAGE' && (
          <div className="space-y-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1.5">
                Cover Image URL
              </label>
              <input
                type="text"
                value={imageData}
                onChange={(e) => setImageData(e.target.value)}
                placeholder="https://... or /assets/..."
                className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
              />
            </div>

            <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2">
              <div className="lbl text-[10px] inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                <span>Or Upload Replacement Cover Image</span>
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void handleImageUpload(e.target.files?.[0])}
                className="text-[12px] w-full"
              />
              {imageOptimizing && (
                <div className="text-[11px] text-[var(--cobalt)]">Optimizing cover to WebP...</div>
              )}
              {imageData && (
                <button
                  type="button"
                  onClick={() => setImageData('')}
                  className="text-[11px] underline text-[var(--vermilion)] bg-transparent border-0 p-0 cursor-pointer"
                >
                  Revert to Procedural Risograph Cover
                </button>
              )}
            </div>
          </div>
        )}

        {target.kind === 'PRODUCT_LIST' && (
          <div>
            <label className="lbl text-[10px] text-[var(--muted)] block mb-1.5">
              {target.mode === 'comma' ? 'Items (comma-separated)' : 'Items (one per line)'}
            </label>
            <textarea
              rows={5}
              value={textVal}
              onChange={(e) => setTextVal(e.target.value)}
              placeholder={
                target.mode === 'comma'
                  ? 'design, architecture, system'
                  : 'Enter one item per line...'
              }
              className="w-full p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13.5px] focus:border-[var(--cobalt)] focus:outline-none"
            />
          </div>
        )}

        {target.kind === 'PRODUCT_SPECS' && (
          <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
            <div className="flex items-center justify-between">
              <span className="lbl text-[10px] text-[var(--muted)]">
                Specifications ({specsList.length})
              </span>
              <button
                type="button"
                onClick={() => setSpecsList((prev) => [...prev, { label: '', value: '' }])}
                className="box lbl"
              >
                + Add Row
              </button>
            </div>
            {specsList.map((spec, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <input
                  type="text"
                  value={spec.label}
                  placeholder="Label"
                  onChange={(e) => {
                    const next = [...specsList];
                    next[idx] = { ...next[idx], label: e.target.value };
                    setSpecsList(next);
                  }}
                  className="col-span-5 h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                />
                <input
                  type="text"
                  value={spec.value}
                  placeholder="Value"
                  onChange={(e) => {
                    const next = [...specsList];
                    next[idx] = { ...next[idx], value: e.target.value };
                    setSpecsList(next);
                  }}
                  className="col-span-5 h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={() => setSpecsList((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-2 h-8 border border-[var(--rule-soft)] text-[var(--vermilion)] bg-transparent lbl text-[9.5px] cursor-pointer"
                >
                  Del
                </button>
              </div>
            ))}
          </div>
        )}

        {target.kind === 'PRODUCT_CUSTOM_SECTIONS' && (
          <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
            <div className="flex items-center justify-between">
              <span className="lbl text-[10px] text-[var(--muted)]">
                Custom Editorial Blocks ({customSectionsList.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setCustomSectionsList((prev) => [
                    ...prev,
                    { id: `sec-${Date.now().toString(36)}`, heading: '', content: '' },
                  ])
                }
                className="box lbl"
              >
                + Add Block
              </button>
            </div>
            {customSectionsList.map((sec, idx) => (
              <div
                key={sec.id || idx}
                className="p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={sec.heading}
                    placeholder="Section heading"
                    onChange={(e) => {
                      const next = [...customSectionsList];
                      next[idx] = { ...next[idx], heading: e.target.value };
                      setCustomSectionsList(next);
                    }}
                    className="flex-1 h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCustomSectionsList((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="h-8 px-2 border border-[var(--rule-soft)] text-[var(--vermilion)] bg-transparent lbl text-[9.5px] cursor-pointer"
                  >
                    Del
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={sec.content}
                  placeholder="Section body text..."
                  onChange={(e) => {
                    const next = [...customSectionsList];
                    next[idx] = { ...next[idx], content: e.target.value };
                    setCustomSectionsList(next);
                  }}
                  className="w-full p-2 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
                />
              </div>
            ))}
          </div>
        )}

        {target.kind === 'PRODUCT_META' && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Short Format Badge
              </label>
              <input
                type="text"
                value={metaFields.shortFormat}
                onChange={(e) => setMetaFields({ ...metaFields, shortFormat: e.target.value })}
                className="w-full h-9 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Format Details
              </label>
              <input
                type="text"
                value={metaFields.formatInfo}
                placeholder="e.g. PDF + Notion"
                onChange={(e) => setMetaFields({ ...metaFields, formatInfo: e.target.value })}
                className="w-full h-9 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Pages / Specs
              </label>
              <input
                type="text"
                value={metaFields.pagesOrSpecs}
                onChange={(e) => setMetaFields({ ...metaFields, pagesOrSpecs: e.target.value })}
                className="w-full h-9 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">File Size</label>
              <input
                type="text"
                value={metaFields.fileSize}
                onChange={(e) => setMetaFields({ ...metaFields, fileSize: e.target.value })}
                className="w-full h-9 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">Language</label>
              <input
                type="text"
                value={metaFields.language}
                placeholder="e.g. English"
                onChange={(e) => setMetaFields({ ...metaFields, language: e.target.value })}
                className="w-full h-9 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">Version</label>
              <input
                type="text"
                value={metaFields.version}
                onChange={(e) => setMetaFields({ ...metaFields, version: e.target.value })}
                className="w-full h-9 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
          </div>
        )}

        {target.kind === 'TOP_RATED_ITEM' && (
          <div className="space-y-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Featured Product
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.categoryLabel})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Star Rating (1.0 - 5.0)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={1}
                  max={5}
                  value={numPrimary}
                  onChange={(e) => setNumPrimary(Number(e.target.value))}
                  className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Review Count
                </label>
                <input
                  type="number"
                  min={0}
                  value={numSecondary}
                  onChange={(e) => setNumSecondary(Number(e.target.value))}
                  className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Reader Review Quote
              </label>
              <textarea
                rows={3}
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Reviewer Name &amp; City
              </label>
              <input
                type="text"
                value={secondaryText}
                onChange={(e) => setSecondaryText(e.target.value)}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
          </div>
        )}

        {target.kind === 'BESTSELLER_ITEM' && (
          <div className="space-y-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                #1 Bestseller Product
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.categoryLabel})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Badge Label
                </label>
                <input
                  type="text"
                  value={textVal}
                  onChange={(e) => setTextVal(e.target.value)}
                  className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Purchase Count
                </label>
                <input
                  type="number"
                  min={0}
                  value={numPrimary}
                  onChange={(e) => setNumPrimary(Number(e.target.value))}
                  className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Count Label
              </label>
              <input
                type="text"
                value={secondaryText}
                onChange={(e) => setSecondaryText(e.target.value)}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
          </div>
        )}

        {target.kind === 'PURCHASED_TODAY_COUNT' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Today&apos;s Purchase Count
              </label>
              <input
                type="number"
                min={0}
                value={numPrimary}
                onChange={(e) => setNumPrimary(Number(e.target.value))}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Counter Subtitle
              </label>
              <input
                type="text"
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
          </div>
        )}

        {(target.kind === 'INSIGHT_HIGHLIGHT' || target.kind === 'FAQ') && (
          <div className="space-y-3">
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                {target.kind === 'FAQ' ? 'Question' : 'Title'}
              </label>
              <input
                type="text"
                required
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                {target.kind === 'FAQ' ? 'Answer' : 'Detail'}
              </label>
              <textarea
                rows={3}
                required
                value={secondaryText}
                onChange={(e) => setSecondaryText(e.target.value)}
                className="w-full p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 bg-[var(--paper)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--rule-soft)] flex flex-wrap items-center justify-between gap-3">
          <span className="lbl text-[9.5px] text-[var(--muted)] inline-flex items-center gap-1.5">
            <Cloud className="w-3.5 h-3.5 text-[var(--cobalt)]" />
            <span>
              {supabaseEnabled
                ? 'Syncs live to Supabase aurax_cms_state & UI'
                : 'Supabase env key required for CMS persistence'}
            </span>
          </span>

          <button
            type="submit"
            disabled={saving || imageOptimizing}
            className="h-9 px-5 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save & Update Live'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
