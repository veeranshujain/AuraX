import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, BarChart3, Calendar, RefreshCw, ShieldCheck, TrendingUp } from 'lucide-react';
import type { Product } from '../data/products';
import {
  type WebsiteAnalyticsSummary,
  adminFetchWebsiteAnalytics,
} from '../utils/siteHub';
import { formatInrAmount } from '../utils/supabaseOrders';

interface AdminAnalyticsPanelProps {
  products: Product[];
}

function getIsoDateDaysAgo(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export const AdminAnalyticsPanel: React.FC<AdminAnalyticsPanelProps> = ({ products }) => {
  const [fromDate, setFromDate] = useState<string>(() => getIsoDateDaysAgo(29));
  const [toDate, setToDate] = useState<string>(() => getIsoDateDaysAgo(0));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<WebsiteAnalyticsSummary | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await adminFetchWebsiteAnalytics({ fromDate, toDate });
    setLoading(false);
    if (!res.ok || !res.analytics) {
      setError(
        res.error ||
          'Unable to load consented analytics from Supabase. Ensure site-hub/admin-orders Edge Functions and migration 20261208000001 are deployed.',
      );
      return;
    }
    setSummary(res.analytics);
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const maxProductViews = Math.max(
    1,
    ...(summary?.mostViewedProducts.map((p) => p.views) || [1]),
  );

  return (
    <div className="p-5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Consented Website Analytics &amp; Real Conversion Funnel</span>
          </div>
          <p className="text-[12px] text-[var(--muted)] m-0 max-w-2xl">
            Measures real opted-in visitor events and verified paid orders (<code className="font-mono">payment_status = &apos;paid&apos;</code>). Completely isolated from the estimated promotional counters on the storefront.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
            <Calendar className="w-3.5 h-3.5" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="Analytics start date"
              className="h-8 px-2 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px] text-[var(--ink)]"
            />
          </label>
          <span className="text-[11px] text-[var(--muted)]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="Analytics end date"
            className="h-8 px-2 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px] text-[var(--ink)]"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAnalytics()}
            className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Loading...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {summary ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <div className="lbl text-[9px] text-[var(--muted)]">Daily Visitors</div>
              <div className="font-serif-editorial text-2xl text-[var(--ink)] tabular-nums mt-0.5">
                {summary.dailyVisitors}
              </div>
            </div>
            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <div className="lbl text-[9px] text-[var(--muted)]">Weekly Visitors</div>
              <div className="font-serif-editorial text-2xl text-[var(--ink)] tabular-nums mt-0.5">
                {summary.weeklyVisitors}
              </div>
            </div>
            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <div className="lbl text-[9px] text-[var(--muted)]">Monthly Visitors</div>
              <div className="font-serif-editorial text-2xl text-[var(--ink)] tabular-nums mt-0.5">
                {summary.monthlyVisitors}
              </div>
            </div>
            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <div className="lbl text-[9px] text-[var(--muted)]">Range Page Views</div>
              <div className="font-serif-editorial text-2xl text-[var(--cobalt)] tabular-nums mt-0.5">
                {summary.totalPageViews}
              </div>
            </div>
            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <div className="lbl text-[9px] text-[var(--muted)]">Paid Orders (Range)</div>
              <div className="font-serif-editorial text-2xl text-[#173A2B] tabular-nums mt-0.5">
                {summary.paidPurchasesCount}
              </div>
            </div>
            <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <div className="lbl text-[9px] text-[var(--muted)]">Conversion Rate</div>
              <div className="font-serif-editorial text-2xl text-[var(--cobalt)] tabular-nums mt-0.5">
                {summary.conversionRatePercent.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Funnel */}
            <div className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="lbl text-[10px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Conversion Funnel ({summary.fromDate} – {summary.toDate})</span>
                </span>
                <span className="text-[11px] text-[#173A2B] inline-flex items-center gap-1 tabular-nums">
                  <ShieldCheck className="w-3 h-3" />
                  <span>{formatInrAmount(summary.paidRevenueInr)} verified</span>
                </span>
              </div>
              <div className="space-y-2.5">
                {[
                  { label: 'Consented Unique Visitors', count: summary.uniqueVisitors, tone: 'bg-[var(--ink)]' },
                  { label: 'Product Views', count: summary.productViews, tone: 'bg-[var(--cobalt)]' },
                  { label: 'Add to Cart', count: summary.addToCartCount, tone: 'bg-[#8A6B24]' },
                  { label: 'Checkout Initiated', count: summary.checkoutInitiatedCount, tone: 'bg-[var(--vermilion)]' },
                  { label: 'Verified Paid Orders', count: summary.paidPurchasesCount, tone: 'bg-[#173A2B]' },
                ].map((step) => {
                  const baseMax = Math.max(
                    1,
                    summary.uniqueVisitors,
                    summary.productViews,
                    summary.paidPurchasesCount,
                  );
                  const widthPct = Math.min(100, Math.round((step.count / baseMax) * 100));
                  return (
                    <div key={step.label} className="space-y-1">
                      <div className="flex justify-between text-[12px]">
                        <span>{step.label}</span>
                        <strong className="tabular-nums">{step.count}</strong>
                      </div>
                      <div className="h-2 bg-[var(--paper)] border border-[var(--rule-soft)]">
                        <div
                          className={`h-full ${step.tone}`}
                          style={{ width: `${step.count > 0 ? Math.max(4, widthPct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Most Viewed Products */}
            <div className="p-4 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
              <div className="lbl text-[10px] text-[var(--cobalt)]">
                Most Viewed &amp; Purchased Products
              </div>
              {summary.mostViewedProducts.length === 0 ? (
                <p className="text-[12.5px] text-[var(--muted)] m-0">
                  No consented product interactions or paid orders recorded in the selected date range yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {summary.mostViewedProducts.map((row) => {
                    const matched = products.find((p) => p.id === row.productId);
                    const pct = Math.round((row.views / maxProductViews) * 100);
                    return (
                      <div
                        key={row.productId}
                        className="p-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <strong className="truncate">{matched?.title || row.productId}</strong>
                          <span className="text-[11px] text-[var(--muted)] tabular-nums shrink-0">
                            {row.views} views · {row.addToCart} bag · {row.paidOrders} paid ({formatInrAmount(row.revenueInr)})
                          </span>
                        </div>
                        <div className="h-1.5 bg-[var(--sheet)] border border-[var(--rule-soft)]">
                          <div
                            className="h-full bg-[var(--cobalt)]"
                            style={{ width: `${row.views > 0 ? Math.max(5, pct) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      ) : loading ? (
        <p className="text-[12.5px] text-[var(--muted)] m-0">Loading consented analytics metrics...</p>
      ) : null}
    </div>
  );
};
