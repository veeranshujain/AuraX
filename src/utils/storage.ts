import {
  Currency,
  DEFAULT_FAQS,
  DEFAULT_PRODUCTS,
  DEFAULT_REVIEWS,
  DEFAULT_SITE_CONTENT,
  FaqItem,
  Product,
  ProductReview,
  SiteContent,
  formatPrice,
  sortProductsByCategorySequence,
} from '../data/products';
import {
  DEFAULT_HOMEPAGE_INSIGHTS,
  HomepageInsightsConfig,
} from '../data/insights';

export interface CustomerUser {
  name: string;
  email: string;
}

export interface RegisteredUser extends CustomerUser {
  joinedAt: string;
  ordersCount: number;
  wishlistCount: number;
}

export interface OwnedEdition {
  productId: string;
  title: string;
  categoryLabel: string;
  shortFormat: string;
  version: string;
  licenseKey: string;
  orderId: string;
  purchasedAt: string;
}

export interface OrderItem {
  productId: string;
  title: string;
  quantity: number;
  unitPriceUsd: number;
  originalUnitPriceInr?: number;
  finalUnitPriceInr?: number;
  lineTotalInr?: number;
  discountPercent?: number;
}

export type OrderStatus =
  | 'Pending'
  | 'Paid'
  | 'Failed'
  | 'Rejected'
  | 'Fulfilled'
  | 'Refunded';

export interface OrderRecord {
  id: string;
  createdAt: string;
  paidAt?: string;
  customerName: string;
  customerEmail: string;
  currency: Currency;
  totalFormatted: string;
  originalPriceInr?: number;
  discountInr?: number;
  finalAmountInr?: number;
  status: OrderStatus;
  transactionReference?: string;
  items: OrderItem[];
}

export interface SupportTicket {
  id: string;
  createdAt: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  resolved: boolean;
}

export interface StoreState {
  currency: Currency;
  user: CustomerUser | null;
  bag: Record<string, number>;
  wishlist: string[];
  library: OwnedEdition[];
  orders: OrderRecord[];
  registeredUsers: RegisteredUser[];
  products: Product[];
  siteContent: SiteContent;
  insights: HomepageInsightsConfig;
  faqs: FaqItem[];
  reviews: ProductReview[];
  supportTickets: SupportTicket[];
}

const STORAGE_KEY = 'aurax_store_state_v2';
const LEGACY_KEY = 'aurax_store_state_v1';

const DEFAULT_STATE: StoreState = {
  currency: 'INR',
  user: null,
  bag: {},
  wishlist: [],
  library: [],
  orders: [],
  registeredUsers: [],
  products: DEFAULT_PRODUCTS,
  siteContent: DEFAULT_SITE_CONTENT,
  insights: DEFAULT_HOMEPAGE_INSIGHTS,
  faqs: DEFAULT_FAQS,
  reviews: DEFAULT_REVIEWS,
  supportTickets: [],
};

export function loadStoreState(): StoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    const currency: Currency = 'INR';

    // Never trust localStorage as the authoritative source of orders or unlocked digital editions
    const orders: OrderRecord[] = [];
    const library: OwnedEdition[] = [];

    let products: Product[] =
      Array.isArray(parsed.products) && parsed.products.length > 0
        ? parsed.products.map((p) => {
            const {
              digitalFileDataUrl: _stripped,
              deliverableExternalUrl: _strippedExt,
              ...rest
            } = p;
            return rest as Product;
          })
        : DEFAULT_PRODUCTS;

    if (!products.some((p) => p.category === 'BUNDLES')) {
      const existingIds = new Set(products.map((p) => p.id));
      const defaultBundles = DEFAULT_PRODUCTS.filter(
        (p) => p.category === 'BUNDLES' && !existingIds.has(p.id),
      );
      products = [...products, ...defaultBundles];
    }
    products = sortProductsByCategorySequence(products);

    const loadedSiteContent: SiteContent = parsed.siteContent
      ? {
          ...DEFAULT_SITE_CONTENT,
          ...parsed.siteContent,
          supportEmail:
            parsed.siteContent.supportEmail === 'support@aurax.editions'
              ? DEFAULT_SITE_CONTENT.supportEmail
              : parsed.siteContent.supportEmail || DEFAULT_SITE_CONTENT.supportEmail,
        }
      : DEFAULT_SITE_CONTENT;

    const hasLegacyDefaultFaqs =
      Array.isArray(parsed.faqs) &&
      parsed.faqs.some((f) => f.id === 'faq-1' || f.id === 'faq-2' || f.id === 'faq-3' || f.id === 'faq-4');

    const loadedFaqs: FaqItem[] =
      !Array.isArray(parsed.faqs) || parsed.faqs.length === 0 || hasLegacyDefaultFaqs
        ? DEFAULT_FAQS
        : parsed.faqs;

    const loadedInsights: HomepageInsightsConfig = parsed.insights
      ? {
          ...DEFAULT_HOMEPAGE_INSIGHTS,
          ...parsed.insights,
          topRatedItems:
            Array.isArray(parsed.insights.topRatedItems) &&
            parsed.insights.topRatedItems.length > 0
              ? parsed.insights.topRatedItems
              : DEFAULT_HOMEPAGE_INSIGHTS.topRatedItems,
          purchasedTodayHighlights:
            Array.isArray(parsed.insights.purchasedTodayHighlights) &&
            parsed.insights.purchasedTodayHighlights.length > 0
              ? parsed.insights.purchasedTodayHighlights
              : DEFAULT_HOMEPAGE_INSIGHTS.purchasedTodayHighlights,
        }
      : DEFAULT_HOMEPAGE_INSIGHTS;

    return {
      currency,
      user: null,
      bag: parsed.bag && typeof parsed.bag === 'object' ? parsed.bag : {},
      wishlist: Array.isArray(parsed.wishlist) ? parsed.wishlist : [],
      library,
      orders,
      registeredUsers: [],
      products,
      siteContent: loadedSiteContent,
      insights: loadedInsights,
      faqs: loadedFaqs,
      reviews: Array.isArray(parsed.reviews)
        ? parsed.reviews.filter(
            (r) =>
              r &&
              typeof r.id === 'string' &&
              typeof r.productId === 'string' &&
              typeof r.comment === 'string',
          )
        : DEFAULT_REVIEWS,
      supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveStoreState(state: StoreState): void {
  try {
    const sanitizedState: StoreState = {
      ...state,
      user: null,
      orders: [],
      library: [],
      registeredUsers: [],
      products: state.products.map((p) => {
        const {
          digitalFileDataUrl: _stripped,
          deliverableExternalUrl: _strippedExt,
          ...rest
        } = p;
        return rest as Product;
      }),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizedState));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function generateLicenseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `AX-${seg()}-${seg()}`;
}

export function generateOrderId(): string {
  const num = Math.floor(10000 + Math.random() * 90000);
  return `ORD-${num}`;
}

export function downloadEditionBundle(
  edition: OwnedEdition,
  product?: Product,
  customerName?: string,
): void {
  // If Admin uploaded a real digital file for this product, download it too
  if (product?.digitalFileDataUrl && product.digitalFileName) {
    const fileLink = document.createElement('a');
    fileLink.href = product.digitalFileDataUrl;
    fileLink.download = product.digitalFileName;
    document.body.appendChild(fileLink);
    fileLink.click();
    document.body.removeChild(fileLink);
  }

  const lines = [
    '====================================================',
    'AURAX DIGITAL EDITION — VERIFIED LICENSE & ARCHIVE',
    '====================================================',
    '',
    `Edition Title : ${edition.title}`,
    `Category      : ${edition.categoryLabel}`,
    `Format        : ${edition.shortFormat}`,
    `Release       : ${edition.version}`,
    `License Key   : ${edition.licenseKey}`,
    `Order ID      : ${edition.orderId}`,
    `Issued To     : ${customerName || 'AuraX Customer'}`,
    `Issued Date   : ${new Date(edition.purchasedAt).toLocaleString()}`,
    '',
    '----------------------------------------------------',
    'INCLUDED DELIVERABLES',
    '----------------------------------------------------',
    product ? product.includes : edition.shortFormat,
    ...(product?.digitalFileName ? [`Attached File : ${product.digitalFileName}`] : []),
    ...(product?.deliverableExternalUrl
      ? [`Access Link   : ${product.deliverableExternalUrl}`]
      : []),
    ...(product?.deliverableNote ? [`Delivery Note : ${product.deliverableNote}`] : []),
    '',
    ...(product ? product.highlights.map((h) => `• ${h}`) : []),
    '',
    '----------------------------------------------------',
    'COMMERCIAL LICENSE TERMS',
    '----------------------------------------------------',
    'This license grants perpetual individual and studio commercial usage',
    'for the deliverables listed above. All editions are DRM-free.',
    '',
    '© AuraX Digital Editions',
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `AuraX-${edition.productId}-${edition.version}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
