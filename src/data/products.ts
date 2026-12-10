import {
  type AiModulesConfig,
  type ComplianceConfig,
  type ConsultancyConfig,
  DEFAULT_AI_MODULES_CONFIG,
  DEFAULT_COMPLIANCE_CONFIG,
  DEFAULT_CONSULTANCY_CONFIG,
  DEFAULT_ONLINE_VISITORS_CONFIG,
  DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
  DEFAULT_SECTION_VISIBILITY_CONFIG,
  type OnlineVisitorsConfig,
  type PurchasedTodayAutoConfig,
  type SectionVisibilityConfig,
} from './upgradeDefaults';

export type Currency = 'USD' | 'INR' | 'EUR';

export type ProductCategory =
  | 'EBOOKS'
  | 'NOTES'
  | 'TEMPLATES'
  | 'COURSES'
  | 'SOFTWARE'
  | 'CERTIFICATES'
  | 'BUNDLES'
  | 'PREMIUM';

export type Category = 'ALL' | ProductCategory;

export interface ProductCustomSection {
  id: string;
  heading: string;
  content: string;
}

export interface ProductSpecification {
  label: string;
  value: string;
}

export interface Product {
  id: string;
  title: string;
  editionLine: string;
  subtitle?: string;
  author?: string;
  category: ProductCategory;
  subcategory?: string;
  categoryLabel: string;
  shortFormat: string;
  formatInfo?: string;
  language?: string;
  priceInr?: number;
  priceUsd: number;
  targetPriceInr?: number;
  discountPercent?: number;
  originalPriceLabel?: string;
  version: string;
  fileSize: string;
  pagesOrSpecs: string;
  synopsis: string;
  shortDescription?: string;
  fullDescription?: string;
  detailsOverview?: string;
  includes: string;
  whatsIncluded?: string[];
  tableOfContents?: string[];
  specifications?: ProductSpecification[];
  highlights: string[];
  tags?: string[];
  customSections?: ProductCustomSection[];
  accent: 'cobalt' | 'vermilion';
  coverImageUrl?: string;
  spineImageUrl?: string;
  coverBgColor?: string;
  additionalImages?: string[];
  featured?: boolean;
  trending?: boolean;
  bestseller?: boolean;
  isNew?: boolean;
  recommended?: boolean;
  displayRating?: number;
  displayReviewCount?: number;
  visibleReviewCount?: number;
  visible?: boolean;
  available?: boolean;
  toropayPaymentLink?: string;
  deliverableNote?: string;
  digitalFileName?: string;
  digitalFileDataUrl?: string;
  deliverableExternalUrl?: string;
}

export interface SiteContent {
  announcementBanner: string;
  heroTagline: string;
  brandTagline?: string;
  featuredHeading?: string;
  catalogHeading?: string;
  aboutHeading: string;
  aboutPurpose: string;
  aboutVision: string;
  aboutMission: string;
  supportEmail: string;
  supportHours: string;
  supportNote: string;
  footerDescription?: string;
  footerCopyright?: string;
  workWithUsEyebrow?: string;
  workWithUsHeading?: string;
  workWithUsDescription?: string;
  workWithUsEmail?: string;
  consultancy?: ConsultancyConfig;
  onlineVisitors?: OnlineVisitorsConfig;
  purchasedTodayAuto?: PurchasedTodayAutoConfig;
  compliance?: ComplianceConfig;
  aiSettings?: AiModulesConfig;
  sectionVisibility?: SectionVisibilityConfig;
}

export interface FaqItem {
  id: string;
  q: string;
  a: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  customerId?: string;
  isAdminCurated?: boolean;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export const CURRENCY_META: Record<
  Currency,
  { code: Currency; symbol: string; rate: number; locale: string }
> = {
  USD: { code: 'USD', symbol: '$', rate: 1, locale: 'en-US' },
  INR: { code: 'INR', symbol: '₹', rate: 85, locale: 'en-IN' },
  EUR: { code: 'EUR', symbol: '€', rate: 0.92, locale: 'de-DE' },
};

export function roundTo2Decimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeDiscountPercent(raw: unknown): number {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return roundTo2Decimals(Math.min(99.99, Math.max(0, n)));
}

export function computeDiscountPercentFromPrices(
  basePriceInr: number,
  targetSellingPriceInr: number,
): number {
  const base = Number(basePriceInr);
  const target = Number(targetSellingPriceInr);
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (!Number.isFinite(target) || target <= 0 || target >= base) return 0;
  return normalizeDiscountPercent(((base - target) / base) * 100);
}

export function computeTargetPriceFromDiscount(
  basePriceInr: number,
  discountPercent: number,
): number {
  const base = Math.max(1, Math.round(Number(basePriceInr) || 1));
  const disc = normalizeDiscountPercent(discountPercent);
  return Math.max(1, Math.round(base * (1 - disc / 100)));
}

export function computeCashbackAmountInr(
  finalPaidAmountInr: number,
  cashbackPercent: number,
): number {
  if (!Number.isFinite(finalPaidAmountInr) || finalPaidAmountInr <= 0) return 0;
  if (!Number.isFinite(cashbackPercent) || cashbackPercent <= 0) return 0;
  const pct = Math.min(100, Math.max(0, cashbackPercent));
  return roundTo2Decimals((finalPaidAmountInr * pct) / 100);
}

const STORE_UPI_ID_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

export function isValidUpiId(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 100) return false;
  return STORE_UPI_ID_RE.test(trimmed);
}

export function sliceReviewsForStorefront(
  reviews: ProductReview[],
  visibleReviewCount?: number,
): ProductReview[] {
  if (typeof visibleReviewCount !== 'number' || !Number.isFinite(visibleReviewCount)) {
    return reviews;
  }
  const limit = Math.max(0, Math.floor(visibleReviewCount));
  return reviews.slice(0, limit);
}

export function normalizeDisplayRating(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const clamped = Math.min(5, Math.max(1, num));
  return Math.round(clamped * 10) / 10;
}

export function formatDisplayRating(raw: unknown): string | null {
  const normalized = normalizeDisplayRating(raw);
  if (normalized === undefined) return null;
  return normalized.toFixed(1);
}

export function buildProductShareUrl(productId: string, originOrHref?: string): string {
  const cleanId = productId.trim();
  let baseOrigin = 'https://auraxofficial.vercel.app';
  if (originOrHref) {
    try {
      const parsed = new URL(originOrHref);
      baseOrigin = `${parsed.origin}${parsed.pathname === '/admin' ? '/' : parsed.pathname}`;
    } catch {
      baseOrigin = originOrHref.split('?')[0].split('#')[0] || baseOrigin;
    }
  } else if (typeof window !== 'undefined' && window.location?.origin) {
    const pathname = window.location.pathname === '/admin' ? '/' : window.location.pathname || '/';
    baseOrigin = `${window.location.origin}${pathname}`;
  }

  try {
    const shareUrl = new URL(baseOrigin);
    shareUrl.search = '';
    shareUrl.hash = '';
    shareUrl.searchParams.set('product', cleanId);
    return shareUrl.toString();
  } catch {
    return `https://auraxofficial.vercel.app/?product=${encodeURIComponent(cleanId)}`;
  }
}

export function buildProductWhatsAppShareUrl(
  product: Pick<Product, 'id' | 'title' | 'shortDescription' | 'synopsis'>,
  originOrHref?: string,
): string {
  const url = buildProductShareUrl(product.id, originOrHref);
  const rawSummary = (product.shortDescription || product.synopsis || '').replace(/\s+/g, ' ').trim();
  const shortSummary =
    rawSummary.length > 160 ? `${rawSummary.slice(0, 157).trimEnd()}...` : rawSummary;
  const message = shortSummary
    ? `${product.title}\n${shortSummary}\n\nExplore on AuraX: ${url}`
    : `${product.title}\n\nExplore on AuraX: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function getEffectivePriceUsd(product: Pick<Product, 'priceUsd' | 'discountPercent'>): number {
  const disc = normalizeDiscountPercent(product.discountPercent);
  return Math.max(1, Math.round(product.priceUsd * (1 - disc / 100)));
}

export const DEFAULT_CURRENCY: Currency = 'INR';

export function convertAmount(usd: number, _currency: Currency = 'INR'): number {
  const rate = CURRENCY_META.INR.rate;
  return Math.max(1, Math.round((usd * rate) / 10) * 10);
}

export function hasDirectInrPrice(product: Pick<Product, 'priceInr'>): boolean {
  return typeof product.priceInr === 'number' && Number.isFinite(product.priceInr) && product.priceInr > 0;
}

export function getBasePriceInr(product: Pick<Product, 'priceInr' | 'priceUsd'>): number {
  if (hasDirectInrPrice(product)) {
    return Math.max(1, Math.round(Number(product.priceInr)));
  }
  return Math.max(1, convertAmount(Number(product.priceUsd) || 1, 'INR'));
}

export function getEffectivePriceInr(
  product: Pick<Product, 'priceInr' | 'priceUsd' | 'targetPriceInr' | 'discountPercent'>,
): number {
  if (hasDirectInrPrice(product)) {
    const baseInr = getBasePriceInr(product);
    if (
      typeof product.targetPriceInr === 'number' &&
      Number.isFinite(product.targetPriceInr) &&
      product.targetPriceInr >= 1 &&
      product.targetPriceInr <= baseInr
    ) {
      return Math.max(1, Math.round(product.targetPriceInr));
    }
    return computeTargetPriceFromDiscount(baseInr, product.discountPercent ?? 0);
  }
  const effectiveUsd = getEffectivePriceUsd(product);
  return Math.max(1, convertAmount(effectiveUsd, 'INR'));
}

export function formatInrPrice(amountInr: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(Number(amountInr) || 0)));
}

export function formatInrExact(amountInr: number): string {
  const val = Math.max(0, roundTo2Decimals(Number(amountInr) || 0));
  const hasDecimals = Math.round(val) !== val;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(val);
}

export function formatPrice(usd: number, _currency: Currency = 'INR'): string {
  const converted = convertAmount(usd, 'INR');
  return formatInrPrice(converted);
}

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^0\./.test(host)
  ) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  const m100 = host.match(/^100\.(\d+)\./);
  if (m100) {
    const second = Number(m100[1]);
    if (second >= 64 && second <= 127) return true;
  }
  // IPv6 unique local (fc00::/7 -> fc.. / fd..), link-local (fe80::/10), IPv4-mapped (::ffff:)
  if (
    host.includes(':') &&
    (/^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^::ffff:/i.test(host))
  ) {
    return true;
  }
  return false;
}

export function validateSafeHttpsUrl(raw: string | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  if (trimmed.length > 2048) {
    return { valid: false, normalized: '', error: 'URL exceeds maximum allowed length.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, normalized: '', error: 'URL must start with https://' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.') || isDisallowedHostname(parsed.hostname)) {
      return { valid: false, normalized: '', error: 'Please enter a valid public https:// domain.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, normalized: '', error: 'Please enter a valid URL starting with https://' };
  }
}

export function validateToroPayPaymentLink(raw: string | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  return validateSafeHttpsUrl(raw);
}

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

export function validateSafeImageUrl(raw: string | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  if (/^(javascript|vbscript|file):/i.test(trimmed)) {
    return { valid: false, normalized: '', error: 'Unsupported URL scheme in image field.' };
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { valid: true, normalized: trimmed };
  }
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return { valid: true, normalized: trimmed };
  }
  if (trimmed.toLowerCase().startsWith('data:')) {
    return {
      valid: false,
      normalized: '',
      error: 'Only PNG, JPEG, WebP, GIF, or AVIF base64 images are allowed.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname &&
      parsed.hostname.includes('.') &&
      !isDisallowedHostname(parsed.hostname)
    ) {
      return { valid: true, normalized: parsed.toString() };
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return { valid: true, normalized: parsed.toString() };
    }
    return {
      valid: false,
      normalized: '',
      error: 'Image URL must start with https:// or be a relative /assets/... path.',
    };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Please enter a valid https:// image URL or /assets/... path.',
    };
  }
}

export function validateHexColor(raw: string | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { valid: true, normalized: '' };
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return { valid: true, normalized: trimmed };
  }
  return {
    valid: false,
    normalized: '',
    error: 'Cover background color must be a valid hex code (e.g. #ffc83d).',
  };
}

export function formatDynamicCopyright(template?: string): string {
  const currentYear = String(new Date().getFullYear());
  const base = (template || '').trim();
  if (!base) {
    return `© ${currentYear} AuraX · Beyond Digital. Beyond Ordinary.`;
  }
  if (/©\s*20\d{2}/.test(base)) {
    return base.replace(/©\s*20\d{2}/, `© ${currentYear}`);
  }
  return base;
}

export const CATEGORY_DEFINITIONS: { id: Category; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'EBOOKS', label: 'Ebooks' },
  { id: 'NOTES', label: 'Notes' },
  { id: 'TEMPLATES', label: 'Templates' },
  { id: 'COURSES', label: 'Courses' },
  { id: 'SOFTWARE', label: 'Software' },
  { id: 'CERTIFICATES', label: 'Certificates' },
  { id: 'BUNDLES', label: 'Bundles' },
  { id: 'PREMIUM', label: 'Premium' },
];

export const CATEGORY_ORDER: Record<ProductCategory, number> = {
  EBOOKS: 0,
  NOTES: 1,
  TEMPLATES: 2,
  COURSES: 3,
  SOFTWARE: 4,
  CERTIFICATES: 5,
  BUNDLES: 6,
  PREMIUM: 7,
};

export function sortProductsByCategorySequence(list: Product[]): Product[] {
  return [...list].sort((a, b) => {
    const orderA = CATEGORY_ORDER[a.category] ?? 99;
    const orderB = CATEGORY_ORDER[b.category] ?? 99;
    return orderA - orderB;
  });
}

export function getCategoryLabel(cat: ProductCategory): string {
  if (cat === 'NOTES') return 'Notes';
  if (cat === 'BUNDLES') return 'Bundle';
  const found = CATEGORY_DEFINITIONS.find((c) => c.id === cat);
  return found ? found.label.replace(/s$/, '') : cat;
}

export const DEFAULT_PRODUCTS: Product[] = [
  // 1. EBOOKS
  {
    id: 'extraincome',
    title: 'Extra Income, No Drama.',
    editionLine: 'Devraj Oberoi · Ebook + 3 Free Bonus Tools',
    category: 'EBOOKS',
    categoryLabel: 'Ebook',
    shortFormat: 'EBOOK + 3 TOOLS',
    priceUsd: 19,
    version: 'v1.0',
    fileSize: '28 MB',
    pagesOrSpecs: '142 Pages · 3 Bonus Tools',
    synopsis:
      'What works in India, what doesn’t, and how to know someone will pay before you start. A direct, zero-hype field manual by Devraj Oberoi.',
    includes: 'DRM-free PDF & EPUB Ebook · 3 Free Bonus Validation & Pricing Tools',
    highlights: [
      'Real-world Indian side-income models broken down with honest unit economics',
      'Pre-launch demand tests to confirm buyers will pay before you build',
      'Includes 3 ready-to-use Notion & spreadsheet bonus calculators',
    ],
    accent: 'vermilion',
    coverImageUrl: '/assets/aistudio/Cover_Portrait_1080x1350_ec9a3ba7.webp',
    coverBgColor: '#ffc83d',
    featured: true,
    trending: true,
    isNew: true,
    visible: true,
    available: true,
  },
  {
    id: 'almanac',
    title: 'The Systems Almanac',
    editionLine: 'Volume 01 · Architecture & Design Craft',
    category: 'EBOOKS',
    categoryLabel: 'Ebook',
    shortFormat: 'PDF + EPUB',
    priceUsd: 29,
    version: 'v2.4',
    fileSize: '48 MB',
    pagesOrSpecs: '214 Illustrated Pages',
    synopsis:
      'A tactile, illustrated handbook on building durable digital systems, editorial typography, and calm interface architecture from first principles.',
    includes: '214-page PDF · Reflowable EPUB · Annotated Figma diagram deck',
    highlights: [
      'Complete grid, proportion, and typographic hierarchy reference charts',
      'Fourteen production case studies with annotated component breakdowns',
      'DRM-free high-DPI print-ready PDF plus Kindle & Apple Books EPUB',
    ],
    accent: 'cobalt',
    featured: true,
    recommended: true,
    visible: true,
    available: true,
  },
  {
    id: 'typemargin',
    title: 'Type & Margin',
    editionLine: 'Field Guide · Editorial Grid Proportions',
    category: 'EBOOKS',
    categoryLabel: 'Ebook',
    shortFormat: 'PDF + FIGMA',
    priceUsd: 34,
    version: 'v3.0',
    fileSize: '62 MB',
    pagesOrSpecs: '192 Pages · 18 Modular Grids',
    synopsis:
      'Classical Swiss and Japanese book proportions translated directly to responsive web viewports, clamp scales, and long-form reading layouts.',
    includes: '192-page PDF · 18 Figma baseline grids · CSS Clamp calculator',
    highlights: [
      'Golden, modular, and Villard de Honnecourt page constructions for screens',
      'Font pairing recipes combining variable sans with editorial serifs',
      'Copy-paste fluid typography tokens ready for Tailwind CSS v4',
    ],
    accent: 'cobalt',
    recommended: true,
    visible: true,
    available: true,
  },

  // 2. NOTES
  {
    id: 'compiler',
    title: 'Compiler Notes',
    editionLine: 'Study Pack · Parsing, ASTs & Type Systems',
    category: 'NOTES',
    categoryLabel: 'Notes',
    shortFormat: 'MD + PDF',
    priceUsd: 18,
    version: 'v1.9',
    fileSize: '14 MB',
    pagesOrSpecs: '118 Hand-Drawn Diagrams',
    synopsis:
      'Distilled, handwritten-style engineering notes covering lexers, Pratt parsers, bytecode VMs, and Hindley-Milner type inference.',
    includes: 'Annotated Markdown · Vector PDF · TypeScript toy compiler',
    highlights: [
      'Step-by-step visual traces of Pratt precedence and bytecode stacks',
      'Clean Obsidian-ready Markdown vault with bidirectional links',
      'Includes a complete 600-line runnable TypeScript expression VM',
    ],
    accent: 'vermilion',
    visible: true,
    available: true,
  },
  {
    id: 'critique',
    title: 'Design Critique Notes',
    editionLine: 'Studio Archive · 40 Tear-Downs & Audits',
    category: 'NOTES',
    categoryLabel: 'Notes',
    shortFormat: 'PDF + NOTION',
    priceUsd: 22,
    version: 'v2.1',
    fileSize: '41 MB',
    pagesOrSpecs: '40 Annotated Audits',
    synopsis:
      'Forty real-world teardown notes dissecting onboarding friction, typography contrast, pricing hierarchy, and micro-interaction craft.',
    includes: '40 teardown sheets · Obsidian/Notion archive · Audit rubric',
    highlights: [
      'Before-and-after redlines showing exact spacing and hierarchy fixes',
      'Reusable 24-point design review scorecard for engineering teams',
      'Printable workshop reference cards for weekly design crits',
    ],
    accent: 'cobalt',
    visible: true,
    available: true,
  },
  {
    id: 'playbook',
    title: 'Indie SaaS Playbook',
    editionLine: 'Field Notes · Pricing, Launch & Retention',
    category: 'NOTES',
    categoryLabel: 'Notes',
    shortFormat: 'PDF + SHEETS',
    priceUsd: 26,
    version: 'v3.3',
    fileSize: '21 MB',
    pagesOrSpecs: '86 Pages · Launch Checklists',
    synopsis:
      'Field-tested notes on launching independent software: positioning, anchor pricing, onboarding emails, and calm churn reduction.',
    includes: '86-page field notes · Launch checklist · SaaS unit-economics sheet',
    highlights: [
      'Pricing tier teardown matrix across 30 profitable indie products',
      'Day-0 to Day-30 onboarding email sequence copy templates',
      'Cohort retention & payback period calculator included',
    ],
    accent: 'vermilion',
    visible: true,
    available: true,
  },

  // 3. TEMPLATES
  {
    id: 'editorialos',
    title: 'Editorial OS',
    editionLine: 'Workspace System · Notion & Craft Studio',
    category: 'TEMPLATES',
    categoryLabel: 'Template',
    shortFormat: 'NOTION + CRAFT',
    priceUsd: 39,
    discountPercent: 15,
    version: 'v4.1',
    fileSize: '18 MB',
    pagesOrSpecs: '14 Linked Databases',
    synopsis:
      'An all-in-one operating hub for solo studios and digital creators: roadmaps, client briefs, invoice ledgers, and shipping checklists.',
    includes: '14 linked databases · Automations guide · Client portal starter',
    highlights: [
      'Pre-wired quarterly sprint, invoice ledger, and retainer trackers',
      'Read-only client portal views ready to share in one click',
      'Video walkthrough & structured migration guide included',
    ],
    accent: 'vermilion',
    trending: true,
    visible: true,
    available: true,
  },
  {
    id: 'monolith',
    title: 'Monolith Deck',
    editionLine: 'Presentation Kit · Pitch & Lookbook Slides',
    category: 'TEMPLATES',
    categoryLabel: 'Template',
    shortFormat: 'FIGMA + KEYNOTE',
    priceUsd: 49,
    version: 'v2.2',
    fileSize: '112 MB',
    pagesOrSpecs: '84 Master Slide Layouts',
    synopsis:
      'Eighty-four razor-sharp architectural presentation slides crafted for product launches, seed pitch decks, and studio lookbooks.',
    includes: '84 Master Slides · Dark & Paper themes · Vector chart components',
    highlights: [
      'Native Figma auto-layout, Keynote, and PowerPoint (.pptx) files',
      'Modular metric tables, financial roadmaps, and hardware mockups',
      'Unlimited commercial client project license included',
    ],
    accent: 'cobalt',
    featured: true,
    visible: true,
    available: true,
  },
  {
    id: 'ledger',
    title: 'Studio Ledger Kit',
    editionLine: 'Commerce Pack · Pricing & Scope Proposals',
    category: 'TEMPLATES',
    categoryLabel: 'Template',
    shortFormat: 'FIGMA + SHEETS',
    priceUsd: 29,
    version: 'v1.6',
    fileSize: '24 MB',
    pagesOrSpecs: '26 Proposal & Scope Docs',
    synopsis:
      'Close higher-value work with calm precision. Complete proposal decks, SOW contracts, milestone schedules, and pricing calculators.',
    includes: 'Proposal templates · Pricing calculator · SOW & invoice pack',
    highlights: [
      'Dynamic multi-currency margin & day-rate calculator sheet',
      'Plain-English freelance & studio contract clauses ready to customize',
      'Print-ready A4 and US Letter editorial invoice templates',
    ],
    accent: 'vermilion',
    visible: true,
    available: true,
  },

  // 4. COURSES
  {
    id: 'spatialui',
    title: 'Spatial UI Mastery',
    editionLine: 'Video Course · 14 Studio Modules & Source',
    category: 'COURSES',
    categoryLabel: 'Course',
    shortFormat: '4K VIDEO + CODE',
    priceUsd: 79,
    discountPercent: 20,
    version: '2026 Edition',
    fileSize: '2.4 GB',
    pagesOrSpecs: '14 Lessons · 6.5 Hours',
    synopsis:
      'A step-by-step video course teaching physical CSS 3D perspective, requestAnimationFrame spring loops, masked transitions, and tactile interface craft.',
    includes: '14 downloadable 4K lessons · Full React + TypeScript labs',
    highlights: [
      'Build 3D curved shelves, ink-blot reveals, and zero-jank animations',
      'Frame-by-frame motion critique and GPU compositing optimization',
      'Downloadable offline MP4 lessons plus complete starter repositories',
    ],
    accent: 'cobalt',
    isNew: true,
    featured: true,
    visible: true,
    available: true,
  },

  // 5. SOFTWARE
  {
    id: 'auraclip',
    title: 'AuraClip Mac',
    editionLine: 'Desktop Utility · Native Clipboard & Snippets',
    category: 'SOFTWARE',
    categoryLabel: 'Software',
    shortFormat: 'MACOS DMG',
    priceUsd: 45,
    version: 'v3.2.0',
    fileSize: '19 MB',
    pagesOrSpecs: 'Universal Apple Silicon + Intel',
    synopsis:
      'A zero-latency, offline-first clipboard manager and snippet palette for macOS. Searchable history, plain-text paste, and local encryption.',
    includes: 'macOS Universal DMG · Perpetual license key · 1-year updates',
    highlights: [
      'Sub-10ms fuzzy search across 5,000 text, code, and image clips',
      'Zero cloud telemetry — AES-256 encrypted local SQLite vault',
      'Global Command-Shift-V floating palette with Vim keybindings',
    ],
    accent: 'cobalt',
    trending: true,
    visible: true,
    available: true,
  },
  {
    id: 'typegrid',
    title: 'TypeGrid Studio',
    editionLine: 'Browser Tool · CSS Grid & Fluid Scale Engine',
    category: 'SOFTWARE',
    categoryLabel: 'Software',
    shortFormat: 'WEB APP + CLI',
    priceUsd: 59,
    version: 'v2.0.4',
    fileSize: '12 MB',
    pagesOrSpecs: 'Offline PWA + Node CLI',
    synopsis:
      'Generate mathematically balanced fluid typography scales, baseline grids, and Tailwind v4 theme variables in seconds.',
    includes: 'Self-hostable web bundle · CLI binary · CSS/JSON exporters',
    highlights: [
      'Live viewport scrubber previewing optical sizing from 320px to 1920px',
      'Exports clean @theme tokens for Tailwind v4 and vanilla CSS',
      'Runs 100% locally in your browser or CI pipeline',
    ],
    accent: 'vermilion',
    recommended: true,
    visible: true,
    available: true,
  },
  {
    id: 'focustape',
    title: 'FocusTape Audio',
    editionLine: 'Menu Bar App · Lo-Fi Analog Soundscapes',
    category: 'SOFTWARE',
    categoryLabel: 'Software',
    shortFormat: 'MAC + WIN',
    priceUsd: 19,
    version: 'v1.4.2',
    fileSize: '84 MB',
    pagesOrSpecs: 'macOS & Windows Installers',
    synopsis:
      'A distraction-free menu bar cassette player generating warm tape hiss, rain, and analog synth drones mixed in real time.',
    includes: 'macOS & Windows installers · 12 analog reels · Offline mode',
    highlights: [
      'Procedural analog tape flutter and low-pass warmth with zero looping seams',
      'Built-in 25/5 Pomodoro reel counter with gentle mechanical click chimes',
      'Under 25MB RAM footprint with single-click keyboard mute',
    ],
    accent: 'cobalt',
    visible: true,
    available: true,
  },

  // 6. CERTIFICATES
  {
    id: 'credential',
    title: 'Design Systems Credential',
    editionLine: 'Verified Certificate · Exam & Portfolio Review',
    category: 'CERTIFICATES',
    categoryLabel: 'Certificate',
    shortFormat: 'VERIFIED CERT',
    priceUsd: 69,
    version: 'Cohort IV',
    fileSize: '8 MB',
    pagesOrSpecs: 'Signed Digital Credential',
    synopsis:
      'Earn an accredited AuraX Design Systems Architect credential backed by a practical component-library rubric and verifiable serial badge.',
    includes: 'Verifiable PDF & OpenBadge credential · Assessment workbook',
    highlights: [
      'Unique cryptographic serial key verifiable in your AuraX library',
      'Practical token, accessibility, and documentation grading rubric',
      'LinkedIn-ready credential card + vector print certificate',
    ],
    accent: 'vermilion',
    isNew: true,
    recommended: true,
    visible: true,
    available: true,
  },

  // 7. BUNDLES
  {
    id: 'makerbundle',
    title: 'Complete Maker Bundle',
    editionLine: '3-in-1 Archive · Ebook, Workspace & Playbook',
    category: 'BUNDLES',
    categoryLabel: 'Bundle',
    shortFormat: '3-EDITION BUNDLE',
    priceUsd: 64,
    discountPercent: 15,
    version: 'Bundle v2.0',
    fileSize: '88 MB',
    pagesOrSpecs: '3 Full Digital Editions',
    synopsis:
      'Combines Extra Income, No Drama., Editorial OS, and Indie SaaS Playbook into one cohesive launch pack for independent builders.',
    includes: '3 complete DRM-free editions · Bonus validation & sprint trackers',
    highlights: [
      'Includes the complete Extra Income manual plus all 3 bonus validation tools',
      'Full Editorial OS Notion & Craft workspace with invoice & sprint ledgers',
      'Saves over 20% compared to collecting each edition individually',
    ],
    accent: 'cobalt',
    featured: true,
    recommended: true,
    visible: true,
    available: true,
  },
  {
    id: 'designbundle',
    title: 'Systems & Grids Bundle',
    editionLine: 'Studio Pack · Books, Critique Notes & CLI',
    category: 'BUNDLES',
    categoryLabel: 'Bundle',
    shortFormat: '4-EDITION BUNDLE',
    priceUsd: 89,
    discountPercent: 18,
    version: 'Bundle v1.4',
    fileSize: '163 MB',
    pagesOrSpecs: '2 Books + Notes + TypeGrid',
    synopsis:
      'Pairs The Systems Almanac, Type & Margin, Design Critique Notes, and TypeGrid Studio for product designers crafting rigorous interfaces.',
    includes: '4 full editions · Figma baseline grid decks · TypeGrid Studio CLI',
    highlights: [
      'Complete typographic scale & grid system workflow from theory to tokens',
      '40 annotated design teardown sheets with 24-point audit scorecard',
      'Unified commercial license key covering all four studio deliverables',
    ],
    accent: 'vermilion',
    trending: true,
    isNew: true,
    visible: true,
    available: true,
  },

  // 8. PREMIUM
  {
    id: 'studiovault',
    title: 'AuraX Foundry Boxset',
    editionLine: 'Collector Edition · Complete Digital Vault',
    category: 'PREMIUM',
    categoryLabel: 'Premium',
    shortFormat: 'ALL EDITIONS',
    priceUsd: 169,
    discountPercent: 18,
    version: 'Vault v4',
    fileSize: '3.1 GB',
    pagesOrSpecs: 'Every Ebook, Template & Tool',
    synopsis:
      'The complete AuraX library bound into one flagship collector archive—every ebook, Notion system, software utility, and field-note pack with perpetual updates.',
    includes: 'All curated editions · Master commercial studio license · Priority updates',
    highlights: [
      'Instant access to all current and upcoming v4 digital releases',
      'Extended 10-seat studio commercial license across client deliverables',
      'Includes exclusive source Figma files and archival high-res covers',
    ],
    accent: 'cobalt',
    featured: true,
    trending: true,
    recommended: true,
    visible: true,
    available: true,
  },
  {
    id: 'atelier',
    title: 'Founders Atelier Pass',
    editionLine: 'Private Reserve · Source Code & License',
    category: 'PREMIUM',
    categoryLabel: 'Premium',
    shortFormat: 'SOURCE + LICENSE',
    priceUsd: 249,
    version: 'Reserve 01',
    fileSize: '1.8 GB',
    pagesOrSpecs: 'Full Source + Advisory Pack',
    synopsis:
      'For founders and design engineers shipping flagship products: complete production starter kits, typographic tokens, and executive launch blueprints.',
    includes: 'Production storefront & SaaS kits · Multi-brand commercial rights',
    highlights: [
      'White-label commercial rights for unlimited client and SaaS launches',
      'Full 3D interactive shelf & editorial motion component source library',
      'Includes direct founder review checklist and architecture teardown notes',
    ],
    accent: 'vermilion',
    featured: true,
    isNew: true,
    visible: true,
    available: true,
  },
];

// Keep PRODUCTS export alias pointing to DEFAULT_PRODUCTS for convenience
export const PRODUCTS = DEFAULT_PRODUCTS;

export const DEFAULT_SITE_CONTENT: SiteContent = {
  announcementBanner: 'New Edition Out Now · Extra Income, No Drama. by Devraj Oberoi',
  heroTagline: 'Curated Ebooks, Notes, Templates, Courses, Software & Collector Editions',
  brandTagline: 'BEYOND DIGITAL. BEYOND ORDINARY.',
  featuredHeading: 'Featured & Trending',
  catalogHeading: 'All Editions',
  aboutHeading: 'Crafted Digital Objects Built to Outlast Feeds',
  aboutPurpose:
    'AuraX exists to restore tactile permanence to digital products. Instead of disposable PDFs and bloated subscriptions, every release is designed, edited, and engineered like a collector monograph.',
  aboutVision:
    'An independent creative marketplace where builders, writers, and studios own their tools outright—DRM-free, offline-ready, and crafted with museum-grade typographic rigor.',
  aboutMission:
    'To empower independent creators and learners across India and worldwide with battle-tested books, notes, software utilities, courses, and verifiable credentials.',
  supportEmail: 'devrajoberoi@gmail.com',
  supportHours: 'Mon–Sat · 10:00–19:00 IST (Replies within 12 hours)',
  supportNote:
    'Need help with a license key, INR invoice, or missing bundle download? Reach out below or check our instant vault recovery answers.',
  footerDescription:
    'Curated ebooks, notes, templates, courses, software, certificates & reserve editions.',
  footerCopyright: `© ${new Date().getFullYear()} AuraX · Beyond Digital. Beyond Ordinary.`,
  workWithUsEyebrow: 'Work With Us',
  workWithUsHeading: 'Work With Us & Get Paid',
  workWithUsDescription:
    'Collaborate with AuraX to publish curated ebooks, notes, templates, courses, or software utilities—and earn revenue directly from your craft while we handle curation, licensing, and delivery.',
  workWithUsEmail: 'devrajoberoi.co@gmail.com',
  consultancy: DEFAULT_CONSULTANCY_CONFIG,
  onlineVisitors: DEFAULT_ONLINE_VISITORS_CONFIG,
  purchasedTodayAuto: DEFAULT_PURCHASED_TODAY_AUTO_CONFIG,
  compliance: DEFAULT_COMPLIANCE_CONFIG,
  aiSettings: DEFAULT_AI_MODULES_CONFIG,
  sectionVisibility: DEFAULT_SECTION_VISIBILITY_CONFIG,
};

export const DEFAULT_FAQS: FaqItem[] = [
  {
    id: 'faq-drm',
    q: 'Are ebooks, notes, and courses DRM-free?',
    a: 'Yes. Our ebooks, notes, and courses are delivered as high-resolution PDF, EPUB, Markdown, or video files with no DRM locks.',
  },
  {
    id: 'faq-delivery',
    q: 'How are files and license keys delivered after checkout?',
    a: 'After checkout, your purchase appears in your AuraX Library, along with a unique license key.',
  },
  {
    id: 'faq-redownload',
    q: 'Can I download my purchase again?',
    a: 'Yes. Your purchases stay in your AuraX Library, where you can download them at any time.',
  },
  {
    id: 'faq-help',
    q: 'How do I get help with a purchase?',
    a: 'Email devrajoberoi@gmail.com with your order ID, and we will help you.',
  },
];

export const CRAFT_PILLARS = [
  {
    code: '01',
    title: 'DRM-Free Formats',
    body: 'Every ebook, course, and field-note pack arrives as clean PDF, EPUB, Figma, Markdown, or native binary—yours to archive locally forever.',
  },
  {
    code: '02',
    title: 'Perpetual Updates',
    body: 'Buy an edition once and receive every minor revision, new template module, and compatibility patch directly in your AuraX library.',
  },
  {
    code: '03',
    title: 'Commercial Licensing',
    body: 'Each software key and template kit ships with clear individual and client-project commercial rights—no recurring per-seat tax.',
  },
];

export const TESTIMONIALS = [
  {
    quote:
      'Editorial OS replaced four separate Notion workspaces for our studio. Even the invoice sheet feels thoughtfully typeset.',
    author: 'Nadia Lindqvist',
    role: 'Design Director, Stockholm',
    product: 'Editorial OS',
  },
  {
    quote:
      'AuraClip runs instantaneously offline and never phones home. Worth ten times its price for daily engineering work.',
    author: 'Rohan Deshmukh',
    role: 'Principal Engineer, Bengaluru',
    product: 'AuraClip Mac',
  },
  {
    quote:
      'The AuraX Foundry Boxset paid for itself on day one. Everything feels crafted like a physical art book.',
    author: 'Clara Moreau',
    role: 'Independent Typographer, Lyon',
    product: 'AuraX Foundry Boxset',
  },
];

export const DEFAULT_REVIEWS: ProductReview[] = [
  {
    id: 'rev-extraincome-1',
    productId: 'extraincome',
    author: 'Aarav Mehta',
    rating: 5,
    comment:
      'Refreshingly practical for Indian solo builders. The demand-validation checklist alone saved me weeks of building something nobody wanted to pay for.',
    createdAt: '2025-11-12T09:30:00.000Z',
  },
  {
    id: 'rev-almanac-1',
    productId: 'almanac',
    author: 'Elena Lindqvist',
    rating: 5,
    comment:
      'The grid proportion breakdowns and annotated Figma diagrams make this feel like a museum monograph you can actually ship work with.',
    createdAt: '2025-11-18T14:15:00.000Z',
  },
  {
    id: 'rev-editorial-os-1',
    productId: 'editorialos',
    author: 'Kabir Sharma',
    rating: 5,
    comment:
      'Cleanly structured, fast to adapt, and zero bloat. Replaced three scattered workspace docs for our studio.',
    createdAt: '2025-11-22T11:00:00.000Z',
  },
  {
    id: 'rev-atelier-1',
    productId: 'atelier',
    author: 'Vikram Nair',
    rating: 5,
    comment:
      'Worth every rupee for client launches. The source architecture and editorial typography tokens are production-ready out of the box.',
    createdAt: '2025-11-25T16:40:00.000Z',
  },
];
