export interface TopRatedSampleItem {
  productId: string;
  rating: number;
  reviewCount: number;
  reviewer: string;
  reviewQuote: string;
}

export interface PurchasedTodayHighlight {
  label: string;
  detail: string;
}

export interface HomepageInsightsConfig {
  topRatedEyebrow: string;
  topRatedHeading: string;
  topRatedSubheading: string;
  topRatedItems: TopRatedSampleItem[];
  bestsellerEyebrow: string;
  bestsellerHeading: string;
  bestsellerBadgeLabel: string;
  bestsellerProductId: string;
  bestsellerPurchaseCount: number;
  bestsellerCountLabel: string;
  purchasedTodayEyebrow: string;
  purchasedTodayHeading: string;
  purchasedTodayCount: number;
  purchasedTodayUnitLabel: string;
  purchasedTodayHighlights: PurchasedTodayHighlight[];
}

export const DEFAULT_HOMEPAGE_INSIGHTS: HomepageInsightsConfig = {
  topRatedEyebrow: 'Reader Choice · Top Editions',
  topRatedHeading: 'Top Rated This Month',
  topRatedSubheading: 'Highest-rated editions & reader reviews',
  topRatedItems: [
    {
      productId: 'extraincome',
      rating: 4.9,
      reviewCount: 148,
      reviewer: 'Aarav Mehta · Mumbai',
      reviewQuote:
        'Direct unit economics and pre-launch validation tests that cut straight through online hype.',
    },
    {
      productId: 'studiovault',
      rating: 4.9,
      reviewCount: 112,
      reviewer: 'Clara Moreau · Lyon',
      reviewQuote:
        'Crafted like a physical collector monograph. Every template, manual, and asset inside is studio-ready.',
    },
    {
      productId: 'auraclip',
      rating: 4.8,
      reviewCount: 134,
      reviewer: 'Rohan Deshmukh · Bengaluru',
      reviewQuote:
        'Instant offline clipboard speed with zero clutter. Easily the cleanest utility in our daily workflow.',
    },
  ],
  bestsellerEyebrow: "Last Month's Most Collected Edition",
  bestsellerHeading: "Last Month's Bestseller",
  bestsellerBadgeLabel: '#1 Bestseller',
  bestsellerProductId: 'extraincome',
  bestsellerPurchaseCount: 1284,
  bestsellerCountLabel: 'Purchases Last Month',
  purchasedTodayEyebrow: 'Daily Reader Pace',
  purchasedTodayHeading: 'Purchased Today',
  purchasedTodayCount: 548,
  purchasedTodayUnitLabel: 'Editions Collected Today',
  purchasedTodayHighlights: [
    { label: 'Reader Choice', detail: 'DRM-free PDF, EPUB & Notion archives' },
    { label: 'Instant Keys', detail: 'Delivered straight to your AuraX Library' },
    { label: 'Lifetime Access', detail: 'Re-download revisions at any time' },
  ],
};
