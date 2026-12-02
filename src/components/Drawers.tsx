import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Heart,
  LogOut,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  Currency,
  Product,
  formatPrice,
  getEffectivePriceUsd,
} from '../data/products';
import { CustomerUser, OrderRecord, OwnedEdition } from '../utils/storage';
import { ProductTextures } from '../utils/textures';

interface WishlistDrawerProps {
  open: boolean;
  products: Product[];
  textures: Record<string, ProductTextures>;
  currency: Currency;
  wishlist: string[];
  onClose: () => void;
  onRemoveFromWishlist: (productId: string) => void;
  onMoveToCart: (productId: string) => void;
  onInspectProduct: (productId: string) => void;
}

export const WishlistDrawer: React.FC<WishlistDrawerProps> = ({
  open,
  products,
  textures,
  currency,
  wishlist,
  onClose,
  onRemoveFromWishlist,
  onMoveToCart,
  onInspectProduct,
}) => {
  const savedItems = wishlist
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  return (
    <aside
      className={`drawer drawer-right ${open ? 'is-open' : ''}`}
      aria-label="Saved Wishlist"
      aria-hidden={!open}
    >
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--rule)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="lbl text-[var(--vermilion)]">Saved For Later</div>
          <h2 className="font-serif-editorial text-2xl m-0 mt-0.5">
            Wishlist ({savedItems.length})
          </h2>
        </div>
        <button type="button" className="box lbl shrink-0" onClick={onClose}>
          <X className="w-3 h-3 mr-1" />
          Close
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        {savedItems.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <Heart className="w-7 h-7 mx-auto text-[var(--muted)]" strokeWidth={1.3} />
            <p className="font-serif-editorial text-2xl m-0">Your wishlist is empty.</p>
            <p className="text-[13.5px] text-[var(--muted)] m-0">
              Tap the heart icon on any edition card or inside the detail sheet to bookmark items for later.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {savedItems.map((product) => {
              const tex = textures[product.id];
              const effUsd = getEffectivePriceUsd(product);
              const isAvailable = product.available !== false;
              const isPremium = product.category === 'PREMIUM';

              return (
                <div
                  key={product.id}
                  className={`flex gap-3.5 pb-4 border-b ${
                    isPremium
                      ? 'p-3.5 bg-[#171614] text-[#F4EFE4] border-[#D8B66B]/45'
                      : 'border-[var(--rule-soft)]'
                  }`}
                >
                  {(product.coverImageUrl || tex?.coverUrl) && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onInspectProduct(product.id);
                      }}
                      className="p-0 bg-transparent border-0 cursor-pointer shrink-0"
                    >
                      <img
                        src={product.coverImageUrl || tex.coverUrl}
                        alt={product.title}
                        style={{ backgroundColor: product.coverBgColor || undefined }}
                        className={`w-12 h-22 border border-[var(--rule-soft)] ${
                          product.coverImageUrl ? 'object-contain' : 'object-cover'
                        }`}
                      />
                    </button>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`lbl text-[9.5px] ${
                            isPremium ? 'text-[#D8B66B]' : 'text-[var(--cobalt)]'
                          }`}
                        >
                          {product.categoryLabel} · {product.shortFormat}
                        </div>
                        <div className="font-serif-editorial text-xl leading-tight mt-0.5 truncate">
                          {product.title}
                        </div>
                      </div>
                      <span className="font-serif-editorial text-lg tabular-nums shrink-0">
                        {formatPrice(effUsd, currency)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                      <button
                        type="button"
                        disabled={!isAvailable}
                        onClick={() => onMoveToCart(product.id)}
                        className={`h-8 px-3 lbl inline-flex items-center gap-1.5 border transition-colors ${
                          !isAvailable
                            ? 'border-[var(--rule-soft)] text-[var(--muted)] cursor-not-allowed'
                            : isPremium
                              ? 'bg-[#D8B66B] border-[#D8B66B] text-[#151412] hover:bg-[#F4EFE4] cursor-pointer'
                              : 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer'
                        }`}
                      >
                        <span>{isAvailable ? 'Move to Cart' : 'Unavailable'}</span>
                        {isAvailable && <ArrowRight className="w-3 h-3" />}
                      </button>

                      <button
                        type="button"
                        aria-label={`Remove ${product.title} from wishlist`}
                        onClick={() => onRemoveFromWishlist(product.id)}
                        className={`h-8 px-2.5 lbl inline-flex items-center gap-1 bg-transparent border cursor-pointer transition-colors ${
                          isPremium
                            ? 'border-[#D8B66B]/40 text-[#B6AF9F] hover:text-[#F4EFE4]'
                            : 'border-[var(--rule-soft)] text-[var(--muted)] hover:text-[var(--vermilion)] hover:border-[var(--vermilion)]'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};

interface BagDrawerProps {
  open: boolean;
  products: Product[];
  textures: Record<string, ProductTextures>;
  currency: Currency;
  bag: Record<string, number>;
  user: CustomerUser | null;
  onClose: () => void;
  onSetQty: (productId: string, qty: number) => void;
  onCompleteCheckout: (name: string, email: string) => OrderRecord | null;
  onDownloadOrder: (order: OrderRecord) => void;
  onOpenLibrary: () => void;
}

export const BagDrawer: React.FC<BagDrawerProps> = ({
  open,
  products,
  textures,
  currency,
  bag,
  user,
  onClose,
  onSetQty,
  onCompleteCheckout,
  onDownloadOrder,
  onOpenLibrary,
}) => {
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [errorMsg, setErrorMsg] = useState('');
  const [receipt, setReceipt] = useState<OrderRecord | null>(null);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setEmail(user.email);
    }
  }, [user]);

  useEffect(() => {
    if (!open) {
      setErrorMsg('');
    }
  }, [open]);

  const items = products
    .filter((p) => (bag[p.id] || 0) > 0)
    .map((p) => ({ product: p, qty: bag[p.id] }));

  const originalTotalUsd = items.reduce(
    (sum, entry) => sum + entry.product.priceUsd * entry.qty,
    0,
  );
  const subtotalUsd = items.reduce(
    (sum, entry) => sum + getEffectivePriceUsd(entry.product) * entry.qty,
    0,
  );
  const savingsUsd = Math.max(0, originalTotalUsd - subtotalUsd);

  const handleCheckout = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName || !trimmedEmail.includes('@')) {
      setErrorMsg('Please enter your name and a valid email for your license receipt.');
      return;
    }
    setErrorMsg('');
    const order = onCompleteCheckout(trimmedName, trimmedEmail);
    if (order) {
      setReceipt(order);
    }
  };

  return (
    <aside
      className={`drawer drawer-right ${open ? 'is-open' : ''}`}
      aria-label="Shopping Cart and Checkout"
      aria-hidden={!open}
    >
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--rule)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="lbl text-[var(--cobalt)]">Checkout</div>
          <h2 className="font-serif-editorial text-2xl m-0 mt-0.5">
            {receipt && items.length === 0
              ? receipt.status === 'Paid' || receipt.status === 'Fulfilled'
                ? 'Order Confirmed'
                : 'Order Recorded · Pending Payment'
              : 'Your Cart'}
          </h2>
        </div>
        <button type="button" className="box lbl shrink-0" onClick={onClose}>
          <X className="w-3 h-3 mr-1" />
          Close
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        {receipt && items.length === 0 ? (
          <div className="space-y-5">
            <div className="p-4 sm:p-5 bg-[var(--paper)] border border-[var(--cobalt)]">
              <div className="lbl text-[var(--cobalt)] mb-1">
                Receipt {receipt.id} · {receipt.status}
              </div>
              <h3 className="font-serif-editorial text-2xl m-0 mb-2">
                {receipt.status === 'Paid' || receipt.status === 'Fulfilled'
                  ? 'Editions Unlocked'
                  : 'Awaiting Payment Verification'}
              </h3>
              <p className="text-[13.5px] text-[var(--muted)] m-0 mb-4">
                {receipt.status === 'Paid' || receipt.status === 'Fulfilled'
                  ? `Issued to ${receipt.customerName} (${receipt.customerEmail}). Your license keys and downloadable archives are now saved in your Library.`
                  : `Recorded for ${receipt.customerName} (${receipt.customerEmail}). Live payment gateway verification is required before this order is marked Paid and editions are unlocked.`}
              </p>
              <div className="border-t border-[var(--rule-soft)] pt-3 space-y-2">
                {receipt.items.map((it) => (
                  <div key={it.productId} className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="min-w-0">
                      {it.title} × {it.quantity}
                    </span>
                    <span className="tabular-nums font-medium shrink-0">
                      {formatPrice(it.unitPriceUsd * it.quantity, receipt.currency)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2 border-t border-[var(--rule-soft)] font-semibold">
                  <span className="lbl">
                    {receipt.status === 'Paid' || receipt.status === 'Fulfilled'
                      ? 'Total Paid'
                      : 'Total Due'}
                  </span>
                  <span className="font-serif-editorial text-xl tabular-nums">
                    {receipt.totalFormatted}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {(receipt.status === 'Paid' || receipt.status === 'Fulfilled') && (
                <button
                  type="button"
                  onClick={() => onDownloadOrder(receipt)}
                  className="h-10 px-4 bg-[var(--cobalt)] text-white lbl inline-flex items-center justify-center gap-2 border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Edition Bundles</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  onClose();
                  onOpenLibrary();
                }}
                className="h-10 px-4 border border-[var(--rule)] text-[var(--ink)] lbl hover:bg-[var(--ink)] hover:text-[var(--paper)] cursor-pointer transition-colors"
              >
                Open My Library & Orders
              </button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <ShoppingBag className="w-7 h-7 mx-auto text-[var(--muted)]" strokeWidth={1.3} />
            <p className="font-serif-editorial text-2xl m-0">Your cart is empty.</p>
            <p className="text-[13.5px] text-[var(--muted)] m-0">
              Select any ebook, template, course, software utility, or reserve edition from the 3D shelf or storefront catalog.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {items.map(({ product, qty }) => {
              const tex = textures[product.id];
              const effUsd = getEffectivePriceUsd(product);
              return (
                <div
                  key={product.id}
                  className="flex gap-3.5 pb-4 border-b border-[var(--rule-soft)]"
                >
                  {(product.coverImageUrl || tex?.coverUrl) && (
                    <img
                      src={product.coverImageUrl || tex.coverUrl}
                      alt={product.title}
                      style={{ backgroundColor: product.coverBgColor || undefined }}
                      className={`w-12 h-22 border border-[var(--rule-soft)] shrink-0 ${
                        product.coverImageUrl ? 'object-contain' : 'object-cover'
                      }`}
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                          {product.categoryLabel} · {product.shortFormat}
                        </div>
                        <div className="font-serif-editorial text-xl leading-tight mt-0.5">
                          {product.title}
                        </div>
                      </div>
                      <span className="font-serif-editorial text-lg tabular-nums shrink-0">
                        {formatPrice(effUsd * qty, currency)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between mt-3">
                      <div className="inline-flex items-center border border-[var(--rule-soft)] h-7">
                        <button
                          type="button"
                          aria-label={`Decrease ${product.title} quantity`}
                          onClick={() => onSetQty(product.id, qty - 1)}
                          className="w-7 h-full flex items-center justify-center bg-transparent border-0 text-[var(--ink)] hover:bg-[var(--paper)] cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2.5 lbl tabular-nums">{qty}</span>
                        <button
                          type="button"
                          aria-label={`Increase ${product.title} quantity`}
                          onClick={() => onSetQty(product.id, qty + 1)}
                          className="w-7 h-full flex items-center justify-center bg-transparent border-0 text-[var(--ink)] hover:bg-[var(--paper)] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        aria-label={`Remove ${product.title}`}
                        onClick={() => onSetQty(product.id, 0)}
                        className="text-[var(--muted)] hover:text-[var(--vermilion)] bg-transparent border-0 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <form
          onSubmit={handleCheckout}
          className="px-4 sm:px-6 py-4 sm:py-5 border-t border-[var(--rule)] bg-[var(--paper)] space-y-3"
        >
          {savingsUsd > 0 && (
            <div className="flex items-center justify-between text-[12px] text-[var(--vermilion)]">
              <span className="lbl">Edition Savings</span>
              <span className="tabular-nums font-medium">
                -{formatPrice(savingsUsd, currency)}
              </span>
            </div>
          )}

          <div className="flex items-baseline justify-between">
            <span className="lbl text-[var(--muted)]">Total (INR)</span>
            <span className="font-serif-editorial text-3xl tabular-nums">
              {formatPrice(subtotalUsd, currency)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 pt-1">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Customer full name"
              aria-label="Customer full name"
              className="h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Receipt & license email"
              aria-label="Receipt email"
              className="h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
            />
          </div>

          {errorMsg && (
            <p className="text-[12px] text-[var(--vermilion)] m-0">{errorMsg}</p>
          )}

          <button
            type="submit"
            className="w-full h-11 bg-[var(--cobalt)] text-white lbl border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer transition-colors"
          >
            Complete Purchase · {formatPrice(subtotalUsd, currency)}
          </button>
        </form>
      )}
    </aside>
  );
};

interface LibraryDrawerProps {
  open: boolean;
  user: CustomerUser | null;
  library: OwnedEdition[];
  orders: OrderRecord[];
  products: Product[];
  onClose: () => void;
  onSignIn: (user: CustomerUser) => void;
  onSignOut: () => void;
  onDownloadOwned: (edition: OwnedEdition) => void;
}

export const LibraryDrawer: React.FC<LibraryDrawerProps> = ({
  open,
  user,
  library,
  orders,
  onClose,
  onSignIn,
  onSignOut,
  onDownloadOwned,
}) => {
  const [tab, setTab] = useState<'LIBRARY' | 'ORDERS'>('LIBRARY');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    const n = nameInput.trim();
    const em = emailInput.trim();
    if (!n || !em.includes('@')) {
      setAuthError('Enter your name and a valid email address.');
      return;
    }
    setAuthError('');
    onSignIn({ name: n, email: em });
    setNameInput('');
    setEmailInput('');
  };

  const copyKey = (key: string) => {
    navigator.clipboard?.writeText(key).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <aside
      className={`drawer drawer-right ${open ? 'is-open' : ''}`}
      aria-label="Customer Account, Library, and Orders"
      aria-hidden={!open}
    >
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--rule)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="lbl text-[var(--cobalt)]">Customer Vault</div>
          <h2 className="font-serif-editorial text-2xl m-0 mt-0.5">Library & Orders</h2>
        </div>
        <button type="button" className="box lbl shrink-0" onClick={onClose}>
          <X className="w-3 h-3 mr-1" />
          Close
        </button>
      </div>

      {/* Customer Account Section */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--rule-soft)] bg-[var(--paper)]">
        {user ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 border border-[var(--cobalt)] text-[var(--cobalt)] flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium truncate">{user.name}</div>
                <div className="text-[11.5px] text-[var(--muted)] truncate">{user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="box lbl inline-flex items-center gap-1"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSignIn} className="space-y-2.5">
            <div className="lbl text-[var(--muted)]">
              Sign in locally to label receipts & save your library
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Your name"
                aria-label="Account name"
                className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
              />
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@domain.com"
                aria-label="Account email"
                className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
              />
            </div>
            {authError && (
              <p className="text-[11.5px] text-[var(--vermilion)] m-0">{authError}</p>
            )}
            <button
              type="submit"
              className="w-full h-8 bg-[var(--ink)] text-[var(--paper)] lbl border-0 hover:bg-[var(--cobalt)] cursor-pointer transition-colors"
            >
              Sign In to Customer Vault
            </button>
          </form>
        )}
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 border-b border-[var(--rule)]">
        <button
          type="button"
          onClick={() => setTab('LIBRARY')}
          className={`h-10 lbl border-0 cursor-pointer transition-colors ${
            tab === 'LIBRARY'
              ? 'bg-[var(--cobalt)] text-white'
              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
          }`}
        >
          Library ({library.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('ORDERS')}
          className={`h-10 lbl border-0 border-l border-[var(--rule-soft)] cursor-pointer transition-colors ${
            tab === 'ORDERS'
              ? 'bg-[var(--cobalt)] text-white'
              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
          }`}
        >
          Orders ({orders.length})
        </button>
      </div>

      {/* Vault Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        {tab === 'LIBRARY' ? (
          library.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <p className="font-serif-editorial text-2xl m-0">No editions unlocked yet.</p>
              <p className="text-[13px] text-[var(--muted)] m-0">
                Completed purchases appear here immediately with perpetual download links and license keys.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {library.map((item) => (
                <div
                  key={`${item.productId}-${item.orderId}`}
                  className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                        {item.categoryLabel} · {item.shortFormat} · {item.version}
                      </div>
                      <h3 className="font-serif-editorial text-xl m-0 mt-0.5">{item.title}</h3>
                    </div>
                    <span className="lbl text-[9.5px] text-[var(--muted)]">{item.orderId}</span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[var(--sheet)] border border-[var(--rule-soft)]">
                    <code className="text-[11.5px] tracking-wider font-mono text-[var(--ink)] break-all">
                      {item.licenseKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyKey(item.licenseKey)}
                      className="lbl text-[9.5px] text-[var(--cobalt)] bg-transparent border-0 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === item.licenseKey ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Key</span>
                        </>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDownloadOwned(item)}
                    className="w-full h-9 bg-[var(--ink)] text-[var(--paper)] lbl border-0 inline-flex items-center justify-center gap-2 hover:bg-[var(--cobalt)] cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Edition Bundle</span>
                  </button>
                </div>
              ))}
            </div>
          )
        ) : orders.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="font-serif-editorial text-2xl m-0">No order receipts yet.</p>
            <p className="text-[13px] text-[var(--muted)] m-0">
              Your itemized purchase receipts will be archived here.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <div
                key={order.id}
                className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="lbl text-[var(--cobalt)]">{order.id}</span>
                  <span className="lbl text-[9.5px] px-2 py-0.5 border border-[var(--rule-soft)]">
                    {order.status} · {new Date(order.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="text-[12.5px] text-[var(--muted)] break-words">
                  {order.customerName} · {order.customerEmail}
                </div>
                <div className="border-t border-[var(--rule-soft)] pt-2 space-y-1">
                  {order.items.map((it) => (
                    <div key={it.productId} className="flex justify-between gap-2 text-[13px]">
                      <span className="min-w-0">
                        {it.title} × {it.quantity}
                      </span>
                      <span className="tabular-nums shrink-0">
                        {formatPrice(it.unitPriceUsd * it.quantity, order.currency)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[var(--rule-soft)]">
                  <span className="lbl text-[var(--muted)]">Total</span>
                  <span className="font-serif-editorial text-xl tabular-nums">
                    {order.totalFormatted}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
