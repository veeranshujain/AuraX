import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export interface CmsProductRecord {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  shortFormat: string;
  version: string;
  priceInr?: number;
  priceUsd?: number;
  targetPriceInr?: number;
  discountPercent?: number;
  visible?: boolean;
  available?: boolean;
  toropayPaymentLink?: string;
}

export interface RequestedCartItem {
  productId: string;
  quantity: number;
}

export interface PricedLineItem {
  productId: string;
  productTitle: string;
  categoryLabel: string;
  shortFormat: string;
  version: string;
  quantity: number;
  originalUnitPriceInr: number;
  discountPercent: number;
  finalUnitPriceInr: number;
  lineTotalInr: number;
}

export interface OrderPricingSnapshot {
  items: PricedLineItem[];
  totalQuantity: number;
  originalPriceInr: number;
  discountInr: number;
  finalAmountInr: number;
  currency: 'INR';
  primaryProductId: string;
  primaryProductTitle: string;
  paymentUrl: string | null;
  paymentUrlError: string | null;
}

const UPI_ID_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

export function isValidUpiId(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 100) return false;
  return UPI_ID_RE.test(trimmed);
}

export function roundTo2Decimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeDiscountPercent(raw: unknown): number {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return roundTo2Decimals(Math.min(99.99, Math.max(0, n)));
}

export function computeExpectedCashbackInr(finalAmountInr: number, cashbackPercent: number): number {
  if (!Number.isFinite(finalAmountInr) || finalAmountInr <= 0) return 0;
  if (!Number.isFinite(cashbackPercent) || cashbackPercent <= 0) return 0;
  const clampedPct = Math.min(100, Math.max(0, cashbackPercent));
  return roundTo2Decimals((finalAmountInr * clampedPct) / 100);
}

function isDisallowedServerHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    (!host.includes('.') && !host.includes(':')) ||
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
  if (host.includes(':')) {
    if (
      /^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^::ffff:/i.test(host) ||
      host === '::1'
    ) {
      return true;
    }
    // Disallow raw literal IPv6 hosts entirely for payment links
    return true;
  }
  return false;
}

export function resolveSafePaymentUrl(raw: unknown): {
  paymentUrl: string | null;
  paymentUrlError: string | null;
} {
  if (typeof raw !== 'string' || !raw.trim()) {
    return {
      paymentUrl: null,
      paymentUrlError:
        'Payment is currently unavailable because a ToroPay payment link has not been configured for this edition yet. Your order has been saved as Pending and has not been paid.',
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 2048) {
    return {
      paymentUrl: null,
      paymentUrlError:
        'Payment is currently unavailable because the configured ToroPay payment link is invalid. Your order has been saved as Pending and has not been paid.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || isDisallowedServerHost(parsed.hostname)) {
      return {
        paymentUrl: null,
        paymentUrlError:
          'Payment is currently unavailable because the configured ToroPay payment link must use a valid public https:// URL. Your order has been saved as Pending and has not been paid.',
      };
    }
    return { paymentUrl: parsed.toString(), paymentUrlError: null };
  } catch {
    return {
      paymentUrl: null,
      paymentUrlError:
        'Payment is currently unavailable because the configured ToroPay payment link is malformed. Your order has been saved as Pending and has not been paid.',
    };
  }
}

const INR_RATE = 85;

export function getEffectivePriceUsd(product: Pick<CmsProductRecord, 'priceUsd' | 'discountPercent'>): number {
  const base = Number(product.priceUsd ?? 1);
  if (!Number.isFinite(base) || base <= 0) {
    throw new Error('Invalid product base price in CMS.');
  }
  const disc = normalizeDiscountPercent(product.discountPercent);
  return Math.max(1, Math.round(base * (1 - disc / 100)));
}

export function convertUsdToInr(usd: number): number {
  return Math.max(1, Math.round((usd * INR_RATE) / 10) * 10);
}

export function hasDirectInrPrice(product: Pick<CmsProductRecord, 'priceInr'>): boolean {
  const raw = Number(product.priceInr);
  return Number.isFinite(raw) && raw > 0;
}

export function getBasePriceInr(product: Pick<CmsProductRecord, 'priceInr' | 'priceUsd'>): number {
  if (hasDirectInrPrice(product)) {
    return Math.max(1, Math.round(Number(product.priceInr)));
  }
  const baseUsd = Number(product.priceUsd);
  if (Number.isFinite(baseUsd) && baseUsd > 0) {
    return convertUsdToInr(baseUsd);
  }
  throw new Error('Invalid product base price in CMS.');
}

export function getEffectivePriceInr(
  product: Pick<CmsProductRecord, 'priceInr' | 'priceUsd' | 'targetPriceInr' | 'discountPercent'>,
): number {
  if (hasDirectInrPrice(product)) {
    const baseInr = getBasePriceInr(product);
    const target = Number(product.targetPriceInr);
    if (Number.isFinite(target) && target >= 1 && target <= baseInr) {
      return Math.max(1, Math.round(target));
    }
    const disc = normalizeDiscountPercent(product.discountPercent);
    return Math.max(1, Math.round(baseInr * (1 - disc / 100)));
  }
  const effectiveUsd = getEffectivePriceUsd(product);
  return convertUsdToInr(effectiveUsd);
}

export async function loadLiveCmsProducts(
  serviceClient: SupabaseClient,
): Promise<CmsProductRecord[]> {
  const { data, error } = await serviceClient
    .from('aurax_cms_state')
    .select('payload')
    .eq('id', 'live')
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch authoritative catalog pricing: ${error.message}`);
  }

  const payload = (data?.payload ?? null) as { products?: unknown } | null;
  if (!payload || !Array.isArray(payload.products) || payload.products.length === 0) {
    throw new Error(
      'Live catalog pricing is not yet published in public.aurax_cms_state (id = live). Admin must publish the catalog before checkout.',
    );
  }

  return payload.products as CmsProductRecord[];
}

export function computeAuthoritativeOrderPricing(
  cmsProducts: CmsProductRecord[],
  requestedItems: RequestedCartItem[],
): OrderPricingSnapshot {
  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    throw new Error('Cart is empty.');
  }

  // Merge duplicate productId entries safely
  const merged = new Map<string, number>();
  for (const entry of requestedItems) {
    if (!entry || typeof entry.productId !== 'string' || !entry.productId.trim()) {
      throw new Error('Invalid product identifier.');
    }
    const qty = Number(entry.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 25) {
      throw new Error(`Invalid quantity for product ${entry.productId}. Must be an integer between 1 and 25.`);
    }
    const id = entry.productId.trim();
    const nextQty = (merged.get(id) ?? 0) + qty;
    if (nextQty > 25) {
      throw new Error(`Maximum quantity per product is 25 (${id}).`);
    }
    merged.set(id, nextQty);
  }

  if (merged.size !== 1) {
    throw new Error(
      'Each fixed-amount ToroPay payment link covers a single edition. Please purchase one product at a time.',
    );
  }
  const singleQty = Array.from(merged.values())[0] ?? 0;
  if (singleQty !== 1) {
    throw new Error(
      'Each fixed-amount ToroPay payment link is for quantity 1. Please set the quantity to 1 before checkout.',
    );
  }

  const catalogById = new Map<string, CmsProductRecord>();
  for (const p of cmsProducts) {
    if (p && typeof p.id === 'string') {
      catalogById.set(p.id, p);
    }
  }

  const pricedItems: PricedLineItem[] = [];
  let originalPriceInr = 0;
  let finalAmountInr = 0;
  let totalQuantity = 0;
  let matchedProduct: CmsProductRecord | null = null;

  for (const [productId, quantity] of merged.entries()) {
    const product = catalogById.get(productId);
    if (!product) {
      throw new Error(`Product "${productId}" was not found in the active catalog.`);
    }
    if (product.visible === false || product.available === false) {
      throw new Error(`"${product.title}" is currently unavailable for purchase.`);
    }
    matchedProduct = product;

    const discountPercent = normalizeDiscountPercent(product.discountPercent);

    let originalUnitPriceInr: number;
    let finalUnitPriceInr: number;
    let lineTotalInr: number;

    if (hasDirectInrPrice(product)) {
      originalUnitPriceInr = getBasePriceInr(product);
      finalUnitPriceInr = getEffectivePriceInr(product);
      lineTotalInr = finalUnitPriceInr * quantity;
    } else {
      const baseUsd = Number(product.priceUsd);
      if (!Number.isFinite(baseUsd) || baseUsd <= 0) {
        throw new Error(`Invalid price configuration for "${product.title}".`);
      }
      const effectiveUnitUsd = getEffectivePriceUsd(product);
      originalUnitPriceInr = convertUsdToInr(baseUsd);
      finalUnitPriceInr = convertUsdToInr(effectiveUnitUsd);
      lineTotalInr = convertUsdToInr(effectiveUnitUsd * quantity);
    }

    originalPriceInr += originalUnitPriceInr * quantity;
    finalAmountInr += lineTotalInr;
    totalQuantity += quantity;

    pricedItems.push({
      productId: product.id,
      productTitle: product.title,
      categoryLabel: product.categoryLabel || product.category || 'Digital Edition',
      shortFormat: product.shortFormat || 'Digital',
      version: product.version || 'v1.0',
      quantity,
      originalUnitPriceInr,
      discountPercent,
      finalUnitPriceInr,
      lineTotalInr,
    });
  }

  const discountInr = Math.max(0, originalPriceInr - finalAmountInr);

  if (!Number.isFinite(finalAmountInr) || finalAmountInr <= 0) {
    throw new Error('Calculated order total must be greater than zero.');
  }

  const primary = pricedItems[0];
  const { paymentUrl, paymentUrlError } = resolveSafePaymentUrl(
    matchedProduct?.toropayPaymentLink,
  );

  return {
    items: pricedItems,
    totalQuantity,
    originalPriceInr,
    discountInr,
    finalAmountInr,
    currency: 'INR',
    primaryProductId: primary.productId,
    primaryProductTitle: primary.productTitle,
    paymentUrl,
    paymentUrlError,
  };
}
