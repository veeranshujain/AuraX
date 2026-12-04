import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Cloud, Pencil, Upload, X } from 'lucide-react';
import type { FaqItem, Product, SiteContent } from '../data/products';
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
  const [imageData, setImageData] = useState<string>('');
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
    } else if (target.kind === 'PRODUCT_IMAGE') {
      const prod = products.find((p) => p.id === target.productId);
      setImageData(prod?.coverImageUrl || target.currentUrl || '');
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
      } else if (target.kind === 'PRODUCT_IMAGE') {
        res = await onApplyProduct(target.productId, {
          coverImageUrl: imageData.trim() || undefined,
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
