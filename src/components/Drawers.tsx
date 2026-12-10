import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Gift,
  Heart,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  Currency,
  Product,
  formatInrExact,
  formatInrPrice,
  getBasePriceInr,
  getEffectivePriceInr,
  validateToroPayPaymentLink,
} from '../data/products';
import { CustomerUser, OrderRecord, OrderStatus, OwnedEdition } from '../utils/storage';
import { ProductTextures } from '../utils/textures';
import { getBookCoverAspectRatio, useCoverAspectRatios } from '../utils/coverAspect';
import {
  type CustomerMessage,
  isSupabaseConfigured,
  requestCustomerPasswordReset,
  signInCustomerGoogle,
  signInCustomerWithPassword,
  signUpCustomerWithPassword,
  updateCustomerPassword,
} from '../utils/supabaseCms';
import {
  type SupportRequestRecord,
  formatInrAmount,
  validateCheckoutCoupon,
} from '../utils/supabaseOrders';
import type { ComplianceDocType } from './ComplianceUi';
import {
  type ConsultancyBookingRecord,
  type ConsultancyEnquiryRecord,
  downloadConsultancyPersonalizedEbook,
  fetchMyConsultancyBookings,
  persistPrivacyConsent,
} from '../utils/siteHub';

function getOrderStatusBadgeClasses(status: OrderStatus): string {
  switch (status) {
    case 'Paid':
    case 'Fulfilled':
      return 'bg-[#173A2B] text-[#E9F7EF] border-[#173A2B]';
    case 'Failed':
    case 'Rejected':
      return 'bg-[var(--vermilion)] text-white border-[var(--vermilion)]';
    case 'Refunded':
      return 'bg-[var(--ink)] text-[var(--paper)] border-[var(--ink)]';
    case 'Pending':
    default:
      return 'bg-[var(--sheet)] text-[var(--cobalt)] border-[var(--cobalt)]';
  }
}

export type CustomerAuthMode = 'SIGNIN' | 'SIGNUP' | 'FORGOT' | 'RECOVERY';

interface CustomerAuthPanelProps {
  returnDrawer: 'BAG' | 'LIBRARY';
  initialMode?: CustomerAuthMode;
  modeNonce?: number;
  title: string;
  subtitle: string;
  consentVersion?: string;
  currentAnalyticsConsent?: boolean;
  onAuthSuccess: (user: CustomerUser) => Promise<void> | void;
  onPasswordRecoveryComplete?: () => void;
  onCancelRecovery?: () => void;
}

const CustomerAuthPanel: React.FC<CustomerAuthPanelProps> = ({
  returnDrawer,
  initialMode = 'SIGNIN',
  modeNonce = 0,
  title,
  subtitle,
  consentVersion = '2026-12-08',
  currentAnalyticsConsent = false,
  onAuthSuccess,
  onPasswordRecoveryComplete,
  onCancelRecovery,
}) => {
  const [mode, setMode] = useState<CustomerAuthMode>(initialMode);
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [recoveryCompleted, setRecoveryCompleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const supabaseReady = isSupabaseConfigured();

  useEffect(() => {
    setMode(initialMode);
    setErrorMsg('');
    setNoticeMsg('');
    if (initialMode !== 'RECOVERY') {
      setRecoveryCompleted(false);
    }
  }, [initialMode, modeNonce]);

  const handleGoogle = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    setBusy(true);
    const res = await signInCustomerGoogle(returnDrawer);
    if (!res.ok) {
      setErrorMsg(res.error || 'Google sign-in failed.');
      setBusy(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    if (newPasswordInput.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setBusy(true);
    const res = await updateCustomerPassword(newPasswordInput);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Unable to update password.');
      return;
    }

    setNewPasswordInput('');
    setConfirmNewPasswordInput('');
    setRecoveryCompleted(true);
    setNoticeMsg('Your password has been updated. You can continue using your account.');
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    const cleanEmail = emailInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setBusy(true);
    const res = await requestCustomerPasswordReset(cleanEmail);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Unable to send password reset email.');
      return;
    }

    setNoticeMsg(
      `Password reset link sent to ${cleanEmail}. Check your inbox and open the link to set a new password.`,
    );
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    const cleanEmail = emailInput.trim();
    if (mode === 'SIGNUP' && nameInput.trim().length < 2) {
      setErrorMsg('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (passwordInput.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'SIGNUP' && passwordInput !== confirmPasswordInput) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setBusy(true);
    if (mode === 'SIGNIN') {
      const res = await signInCustomerWithPassword(cleanEmail, passwordInput);
      setBusy(false);
      if (!res.ok || !res.user) {
        setErrorMsg(res.error || 'Unable to sign in.');
        return;
      }
      setPasswordInput('');
      await onAuthSuccess({ name: res.user.name, email: res.user.email });
    } else {
      const res = await signUpCustomerWithPassword(nameInput.trim(), cleanEmail, passwordInput);
      setBusy(false);
      if (!res.ok) {
        setErrorMsg(res.error || 'Unable to create account.');
        return;
      }
      setPasswordInput('');
      setConfirmPasswordInput('');
      if (marketingOptIn) {
        void persistPrivacyConsent({
          analytics: currentAnalyticsConsent,
          marketing: true,
          consentVersion,
        });
      }
      if (res.needsEmailConfirmation) {
        setNoticeMsg(
          'Account created! Please check your email inbox to confirm your email address, then sign in.',
        );
        setMode('SIGNIN');
        return;
      }
      if (res.user) {
        await onAuthSuccess({ name: res.user.name, email: res.user.email });
      }
    }
  };

  const headingTitle =
    mode === 'RECOVERY'
      ? 'Set New Password'
      : mode === 'FORGOT'
        ? 'Reset Your Password'
        : mode === 'SIGNUP'
          ? title === 'Sign In to Your Account'
            ? 'Create Your Account'
            : title
          : title === 'Create Your Account'
            ? 'Sign In to Your Account'
            : title;

  const headingSubtitle =
    mode === 'RECOVERY'
      ? 'Choose and confirm a new password for your AuraX customer account.'
      : mode === 'FORGOT'
        ? 'Enter your account email and we will send you a password reset link.'
        : subtitle;

  return (
    <div className="space-y-3">
      <div>
        <div className="lbl text-[var(--cobalt)]">{headingTitle}</div>
        <p className="text-[12px] text-[var(--muted)] m-0 mt-1">{headingSubtitle}</p>
      </div>

      {!supabaseReady && (
        <div className="p-2.5 bg-[var(--sheet)] border border-[var(--vermilion)] text-[11.5px] text-[var(--vermilion)]">
          Supabase environment variables are required for customer authentication.
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="p-2.5 bg-[var(--sheet)] border border-[var(--vermilion)] text-[11.5px] text-[var(--vermilion)]">
          {errorMsg}
        </div>
      )}

      {noticeMsg && (
        <div role="status" className="p-2.5 bg-[var(--sheet)] border border-[var(--cobalt)] text-[11.5px] text-[var(--cobalt)]">
          {noticeMsg}
        </div>
      )}

      {mode === 'RECOVERY' ? (
        recoveryCompleted ? (
          <button
            type="button"
            onClick={() => onPasswordRecoveryComplete?.()}
            className="w-full h-9 bg-[var(--cobalt)] text-white lbl border-0 hover:bg-[var(--ink)] cursor-pointer transition-colors"
          >
            Continue to My Account
          </button>
        ) : (
          <form onSubmit={handleRecoverySubmit} className="space-y-2">
            <input
              type="password"
              value={newPasswordInput}
              onChange={(e) => setNewPasswordInput(e.target.value)}
              placeholder="New password (min 6 chars)"
              aria-label="New password"
              autoComplete="new-password"
              required
              minLength={6}
              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
            />
            <input
              type="password"
              value={confirmNewPasswordInput}
              onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              autoComplete="new-password"
              required
              minLength={6}
              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
            />
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="submit"
                disabled={!supabaseReady || busy}
                className="flex-1 h-8 bg-[var(--cobalt)] text-white lbl border-0 hover:bg-[var(--ink)] cursor-pointer transition-colors disabled:opacity-60"
              >
                {busy ? 'Updating...' : 'Update Password'}
              </button>
              {onCancelRecovery && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelRecovery}
                  className="h-8 px-3 bg-transparent border border-[var(--rule-soft)] text-[var(--ink)] lbl text-[9.5px] hover:border-[var(--ink)] cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )
      ) : mode === 'FORGOT' ? (
        <form onSubmit={handleForgotSubmit} className="space-y-2">
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="you@domain.com"
            aria-label="Account email address"
            autoComplete="email"
            required
            className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!supabaseReady || busy}
            className="w-full h-8 bg-[var(--cobalt)] text-white lbl border-0 hover:bg-[var(--ink)] cursor-pointer transition-colors disabled:opacity-60"
          >
            {busy ? 'Sending Reset Link...' : 'Send Password Reset Link'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('SIGNIN');
              setErrorMsg('');
              setNoticeMsg('');
            }}
            className="w-full h-7 bg-transparent border border-[var(--rule-soft)] text-[var(--ink)] lbl text-[9.5px] hover:border-[var(--ink)] cursor-pointer"
          >
            Back to Sign In
          </button>
        </form>
      ) : (
        <>
          <button
            type="button"
            disabled={!supabaseReady || busy}
            onClick={() => void handleGoogle()}
            className={`w-full h-9 lbl border-0 inline-flex items-center justify-center gap-2 transition-colors ${
              !supabaseReady || busy
                ? 'bg-[var(--rule-soft)] text-[var(--muted)] cursor-not-allowed'
                : 'bg-[var(--cobalt)] text-white hover:bg-[var(--ink)] cursor-pointer'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>{busy ? 'Connecting...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center gap-2 text-[10px] lbl text-[var(--muted)]">
            <span className="flex-1 h-px bg-[var(--rule-soft)]" />
            <span>or email</span>
            <span className="flex-1 h-px bg-[var(--rule-soft)]" />
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-2">
            <div className="grid grid-cols-2 border border-[var(--rule-soft)] bg-[var(--sheet)]">
              <button
                type="button"
                onClick={() => {
                  setMode('SIGNIN');
                  setErrorMsg('');
                  setNoticeMsg('');
                }}
                className={`h-7 lbl text-[9.5px] border-0 cursor-pointer ${
                  mode === 'SIGNIN' ? 'bg-[var(--ink)] text-[var(--paper)]' : 'bg-transparent text-[var(--ink)]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('SIGNUP');
                  setErrorMsg('');
                  setNoticeMsg('');
                }}
                className={`h-7 lbl text-[9.5px] border-0 border-l border-[var(--rule-soft)] cursor-pointer ${
                  mode === 'SIGNUP' ? 'bg-[var(--ink)] text-[var(--paper)]' : 'bg-transparent text-[var(--ink)]'
                }`}
              >
                Create Account
              </button>
            </div>

            {mode === 'SIGNUP' && (
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Full name"
                aria-label="Full name"
                autoComplete="name"
                required
                className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
              />
            )}
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="you@domain.com"
              aria-label="Email address"
              autoComplete="email"
              required
              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
            />
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Password (min 6 chars)"
              aria-label="Password"
              autoComplete={mode === 'SIGNUP' ? 'new-password' : 'current-password'}
              required
              minLength={6}
              className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
            />
            {mode === 'SIGNUP' && (
              <input
                type="password"
                value={confirmPasswordInput}
                onChange={(e) => setConfirmPasswordInput(e.target.value)}
                placeholder="Confirm password"
                aria-label="Confirm password"
                autoComplete="new-password"
                required
                minLength={6}
                className="w-full h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
              />
            )}

            {mode === 'SIGNIN' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setMode('FORGOT');
                    setErrorMsg('');
                    setNoticeMsg('');
                  }}
                  className="bg-transparent border-0 p-0 text-[11px] text-[var(--cobalt)] hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
            )}

            {mode === 'SIGNUP' && (
              <label className="flex items-start gap-2 text-[11px] text-[var(--muted)] cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Optional: Send me occasional edition releases and consultancy updates (you can withdraw anytime in Consent Settings).
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={!supabaseReady || busy}
              className="w-full h-8 bg-[var(--ink)] text-[var(--paper)] lbl border-0 hover:bg-[var(--cobalt)] cursor-pointer transition-colors disabled:opacity-60"
            >
              {busy
                ? 'Please wait...'
                : mode === 'SIGNIN'
                  ? 'Sign In with Email'
                  : 'Create Customer Account'}
            </button>
          </form>
        </>
      )}
    </div>
  );
};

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
  const coverRatios = useCoverAspectRatios(savedItems.map((p) => p.coverImageUrl));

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
              const effInr = getEffectivePriceInr(product);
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
                        style={{
                          aspectRatio: product.coverImageUrl
                            ? String(getBookCoverAspectRatio(product.coverImageUrl, coverRatios))
                            : '474 / 900',
                          backgroundColor: product.coverBgColor || undefined,
                        }}
                        className={`w-12 h-22 aspect-[474/900] border border-[var(--rule-soft)] ${product.coverImageUrl ? 'object-contain' : 'object-cover'}`}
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
                        {formatInrPrice(effInr)}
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
  orders: OrderRecord[];
  supportEmail?: string;
  onClose: () => void;
  onSetQty: (productId: string, qty: number) => void;
  onCreateOrder: (
    name: string,
    email: string,
    idempotencyKey?: string,
    options?: { couponCode?: string },
  ) => Promise<{
    ok: boolean;
    order?: OrderRecord;
    paymentUrl?: string | null;
    paymentUrlError?: string | null;
    error?: string;
  }>;
  onRefreshOrders: () => Promise<void>;
  onCustomerAuthSuccess: (user: CustomerUser) => Promise<void> | void;
  onDownloadOrder: (order: OrderRecord) => Promise<{
    ok?: boolean;
    externalUrls?: { title: string; url: string }[];
    error?: string;
  } | void> | void;
  onOpenLibrary: (initialTab?: 'LIBRARY' | 'ORDERS' | 'INBOX' | 'CONSULTANCY') => void;
  onOpenGiftReveal?: (order: OrderRecord) => void;
  onOpenComplianceDoc?: (doc: ComplianceDocType) => void;
  consentVersion?: string;
  currentAnalyticsConsent?: boolean;
}

export const BagDrawer: React.FC<BagDrawerProps> = ({
  open,
  products,
  textures,
  currency,
  bag,
  user,
  orders,
  supportEmail = 'devrajoberoi@gmail.com',
  onClose,
  onSetQty,
  onCreateOrder,
  onRefreshOrders,
  onCustomerAuthSuccess,
  onDownloadOrder,
  onOpenLibrary,
  onOpenGiftReveal,
  onOpenComplianceDoc,
  consentVersion = '2026-12-08',
  currentAnalyticsConsent = false,
}) => {
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [paymentRedirectError, setPaymentRedirectError] = useState('');
  const [pendingPaymentUrl, setPendingPaymentUrl] = useState<string | null>(null);
  const [openedPaymentLink, setOpenedPaymentLink] = useState(false);
  const [paidDownloadLinks, setPaidDownloadLinks] = useState<{ title: string; url: string }[]>([]);
  const [paidDownloadError, setPaidDownloadError] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [receipt, setReceipt] = useState<OrderRecord | null>(null);
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    cashbackPercent: number;
    expectedCashbackInr: number;
    description: string | null;
  } | null>(null);
  const checkoutLockRef = useRef(false);
  const idempotencyKeyRef = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    if (user) {
      setName((prev) => prev || user.name);
      setEmail((prev) => prev || user.email);
    }
  }, [user]);

  useEffect(() => {
    if (!open) {
      setErrorMsg('');
      setStatusNotice('');
      setPaymentRedirectError('');
      setPaidDownloadError('');
      setCouponError('');
    }
  }, [open]);

  // Keep receipt synced if order status updates in Supabase orders list
  const activeReceipt = receipt
    ? orders.find((o) => o.id === receipt.id) || receipt
    : null;

  const items = products
    .filter((p) => (bag[p.id] || 0) > 0)
    .map((p) => ({ product: p, qty: bag[p.id] }));
  const bagCoverRatios = useCoverAspectRatios(items.map((entry) => entry.product.coverImageUrl));

  useEffect(() => {
    if (items.length > 0) {
      setReceipt(null);
      setPendingPaymentUrl(null);
      setOpenedPaymentLink(false);
      setPaidDownloadLinks([]);
      setPaidDownloadError('');
    }
  }, [items.length]);

  const hasMultipleProducts = items.length > 1;
  const hasMultipleQty = items.some((entry) => entry.qty > 1);
  const singleProductViolation = hasMultipleProducts || hasMultipleQty;
  const singleActiveProduct = !singleProductViolation && items.length === 1 ? items[0].product : null;
  const rawToroUrl = singleActiveProduct?.toropayPaymentLink?.trim() || '';
  const toroValidation = validateToroPayPaymentLink(rawToroUrl);
  const missingPaymentConfiguration =
    Boolean(singleActiveProduct) && (!rawToroUrl || !toroValidation.valid);

  const bagSignature = items.map((e) => `${e.product.id}:${e.qty}`).join('|');

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponError('');
  }, [bagSignature]);

  const originalTotalInr = items.reduce(
    (sum, entry) => sum + getBasePriceInr(entry.product) * entry.qty,
    0,
  );
  const subtotalInr = items.reduce(
    (sum, entry) => sum + getEffectivePriceInr(entry.product) * entry.qty,
    0,
  );
  const savingsInr = Math.max(0, originalTotalInr - subtotalInr);

  const handleKeepSingleProduct = (targetId: string) => {
    items.forEach((entry) => {
      if (entry.product.id === targetId) {
        if (entry.qty !== 1) onSetQty(entry.product.id, 1);
      } else {
        onSetQty(entry.product.id, 0);
      }
    });
    setErrorMsg('');
  };

  const handleApplyCoupon = async () => {
    const cleanCode = couponCodeInput.trim().toUpperCase();
    if (!cleanCode) {
      setAppliedCoupon(null);
      setCouponError('Please enter a coupon code.');
      return;
    }
    if (!user) {
      setCouponError('Please sign in first to validate a cashback coupon.');
      return;
    }
    setCouponBusy(true);
    setCouponError('');
    const res = await validateCheckoutCoupon({
      items: items.map((i) => ({ productId: i.product.id, quantity: i.qty })),
      couponCode: cleanCode,
    });
    setCouponBusy(false);
    if (!res.ok || !res.valid || !res.coupon) {
      setAppliedCoupon(null);
      setCouponError(res.reason || res.error || 'Coupon code is not valid for this order.');
      return;
    }
    setCouponCodeInput(res.coupon.code);
    setAppliedCoupon({
      code: res.coupon.code,
      cashbackPercent: res.coupon.cashbackPercent,
      expectedCashbackInr: res.coupon.expectedCashbackInr,
      description: res.coupon.description,
    });
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkoutLockRef.current || checkoutBusy) return;
    if (singleProductViolation) {
      setErrorMsg(
        'Fixed ToroPay payment links support one edition (quantity 1) per checkout. Please adjust your cart below.',
      );
      return;
    }
    if (!user) {
      setErrorMsg('Please sign in first to place your order.');
      return;
    }
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName || !trimmedEmail.includes('@')) {
      setErrorMsg('Please enter your name and a valid email for your license receipt.');
      return;
    }

    if (couponCodeInput.trim() && !appliedCoupon) {
      setErrorMsg('Click "Apply" to verify your cashback coupon code, or clear the coupon input.');
      return;
    }

    const idempSig = `${bagSignature}|${appliedCoupon?.code || ''}`;
    if (!idempotencyKeyRef.current || idempotencyKeyRef.current.sig !== idempSig) {
      const randKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `ax_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      idempotencyKeyRef.current = { sig: idempSig, key: randKey };
    }

    checkoutLockRef.current = true;
    setErrorMsg('');
    setStatusNotice('');
    setPaymentRedirectError('');
    setCheckoutBusy(true);

    let res: {
      ok: boolean;
      order?: OrderRecord;
      paymentUrl?: string | null;
      paymentUrlError?: string | null;
      error?: string;
    };
    try {
      res = await onCreateOrder(
        trimmedName,
        trimmedEmail,
        idempotencyKeyRef.current.key,
        appliedCoupon ? { couponCode: appliedCoupon.code } : undefined,
      );
    } finally {
      checkoutLockRef.current = false;
      setCheckoutBusy(false);
    }

    if (!res.ok || !res.order) {
      setErrorMsg(res.error || 'Could not record your order right now.');
      return;
    }

    idempotencyKeyRef.current = null;
    if (marketingOptIn) {
      void persistPrivacyConsent({
        analytics: currentAnalyticsConsent,
        marketing: true,
        consentVersion,
      });
    }
    setCouponCodeInput('');
    setAppliedCoupon(null);
    setCouponError('');
    setReceipt(res.order);
    setOpenedPaymentLink(false);

    if (res.paymentUrl) {
      setPendingPaymentUrl(res.paymentUrl);
      setPaymentRedirectError('');
      setStatusNotice(
        'Order recorded as Pending. Review your Order ID and exact INR total below before opening ToroPay.',
      );
      return;
    }

    setPendingPaymentUrl(null);
    setPaymentRedirectError(
      res.paymentUrlError ||
        'Payment is currently unavailable for this edition. Your order has been saved as Pending and has not been paid.',
    );
  };

  const handleRefreshReceipt = async () => {
    if (!activeReceipt) return;
    setCheckingStatus(true);
    setStatusNotice('');
    try {
      await onRefreshOrders();
      setStatusNotice('Order list synced with Supabase.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const isPaidReceipt =
    activeReceipt?.status === 'Paid' || activeReceipt?.status === 'Fulfilled';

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
            {activeReceipt && items.length === 0
              ? isPaidReceipt
                ? 'Order Confirmed'
                : 'Order Recorded'
              : 'Your Cart'}
          </h2>
        </div>
        <button type="button" className="box lbl shrink-0" onClick={onClose}>
          <X className="w-3 h-3 mr-1" />
          Close
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        {activeReceipt && items.length === 0 ? (
          <div className="space-y-4">
            <div
              className={`p-4 sm:p-5 bg-[var(--paper)] border ${
                isPaidReceipt ? 'border-[#173A2B]' : 'border-[var(--cobalt)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="lbl text-[var(--cobalt)]">{activeReceipt.id}</span>
                <span
                  className={`lbl text-[9px] px-2 py-0.5 border ${getOrderStatusBadgeClasses(
                    activeReceipt.status,
                  )}`}
                >
                  {activeReceipt.status}
                </span>
              </div>

              <h3 className="font-serif-editorial text-2xl m-0 mb-2">
                {isPaidReceipt
                  ? 'Order Confirmed & Editions Unlocked'
                  : activeReceipt.status === 'Rejected' || activeReceipt.status === 'Failed'
                    ? `Order ${activeReceipt.status}`
                    : 'Order Saved · Pending Payment'}
              </h3>

              <p className="text-[13px] text-[var(--muted)] m-0 mb-4 leading-relaxed">
                {isPaidReceipt
                  ? `Issued to ${activeReceipt.customerName} (${activeReceipt.customerEmail}). Your license keys and downloadable files are unlocked in your Library.`
                  : activeReceipt.status === 'Rejected' || activeReceipt.status === 'Failed'
                    ? 'This order was declined, rejected, or not completed. Digital editions remain locked and have not been fulfilled.'
                    : `Order saved for ${activeReceipt.customerName} (${activeReceipt.customerEmail}) as Pending (unpaid). Payment confirmation is manual — your Library unlocks only after an AuraX admin verifies your payment.`}
              </p>

              <div className="border-t border-[var(--rule-soft)] pt-3 space-y-2">
                {activeReceipt.items.map((it) => (
                  <div key={it.productId} className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="min-w-0">
                      {it.title} × {it.quantity}
                    </span>
                    <span className="tabular-nums font-medium shrink-0">
                      {it.lineTotalInr !== undefined
                        ? formatInrAmount(it.lineTotalInr)
                        : formatInrPrice(Math.round(it.unitPriceUsd * 85) * it.quantity)}
                    </span>
                  </div>
                ))}

                {activeReceipt.originalPriceInr !== undefined &&
                  activeReceipt.discountInr !== undefined &&
                  activeReceipt.discountInr > 0 && (
                    <div className="flex items-center justify-between text-[12px] text-[var(--vermilion)] pt-1">
                      <span className="lbl">Edition Savings</span>
                      <span className="tabular-nums">-{formatInrAmount(activeReceipt.discountInr)}</span>
                    </div>
                  )}

                <div className="flex items-center justify-between pt-2 border-t border-[var(--rule-soft)] font-semibold">
                  <span className="lbl">{isPaidReceipt ? 'Total Paid' : 'Final Amount (INR)'}</span>
                  <span className="font-serif-editorial text-xl tabular-nums">
                    {activeReceipt.totalFormatted}
                  </span>
                </div>

                {activeReceipt.cashback && (
                  <div className="mt-2 p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-1 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="lbl text-[9.5px] text-[var(--cobalt)]">
                        Test Cashback Coupon · {activeReceipt.cashback.couponCode}
                      </span>
                      <span className="lbl text-[9px] px-1.5 py-0.5 border border-[var(--rule-soft)] text-[var(--ink)]">
                        {activeReceipt.cashback.cashbackStatus}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[var(--ink)]">
                      <span>Test-Only Cashback ({activeReceipt.cashback.cashbackPercent}%)</span>
                      <strong className="tabular-nums">
                        {formatInrExact(activeReceipt.cashback.cashbackAmountInr)}
                      </strong>
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Test mode record only — no UPI details collected and no real payout initiated.
                    </div>
                  </div>
                )}
              </div>
            </div>

            {paymentRedirectError && (
              <div
                role="alert"
                className="p-3.5 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12.5px] text-[var(--vermilion)] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="lbl text-[9.5px]">Payment Currently Unavailable</div>
                  <p className="m-0 leading-relaxed">{paymentRedirectError}</p>
                  <p className="m-0 text-[12px] text-[var(--ink)]">
                    Need help completing payment? Contact{' '}
                    <a
                      href={`mailto:${supportEmail}?subject=${encodeURIComponent(`AuraX Order ${activeReceipt.id}`)}`}
                      className="text-[var(--cobalt)] underline"
                    >
                      {supportEmail}
                    </a>
                    .
                  </p>
                </div>
              </div>
            )}

            {statusNotice && (
              <div
                role="status"
                className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--ink)]"
              >
                {statusNotice}
              </div>
            )}

            {pendingPaymentUrl && !isPaidReceipt && activeReceipt.status === 'Pending' && (
              <div className="p-3.5 bg-[var(--sheet)] border border-[var(--cobalt)] text-[12px] text-[var(--ink)] space-y-1.5">
                <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                  Manual Payment Instructions
                </div>
                <p className="m-0 leading-relaxed">
                  Please pay the exact order amount shown above (
                  <strong>{activeReceipt.totalFormatted}</strong>). ToroPay payment links do not
                  automatically enforce or sync the AuraX total.
                </p>
                <p className="m-0 text-[var(--muted)] leading-relaxed">
                  {openedPaymentLink
                    ? `Payment link opened. After you pay ${activeReceipt.totalFormatted}, your payment awaits manual verification by an AuraX admin. If ToroPay declines the transaction (e.g. "YOUR PAYMENT IS DECLINED FOR SECURITY REASONS" from the gateway/bank risk filter), your order stays Pending/unpaid and never unlocks.`
                    : 'Payment verification is manual: opening ToroPay or returning to AuraX will not unlock your Library. Any gateway decline leaves the order unpaid and locked.'}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {pendingPaymentUrl && !isPaidReceipt && activeReceipt.status === 'Pending' && (
                <a
                  href={pendingPaymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpenedPaymentLink(true)}
                  className="h-10 px-4 bg-[var(--cobalt)] text-white lbl inline-flex items-center justify-center gap-2 border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] transition-colors no-underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open ToroPay Payment · {activeReceipt.totalFormatted}</span>
                </a>
              )}

              {!isPaidReceipt && (
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={() => void handleRefreshReceipt()}
                  className="h-10 px-4 bg-[var(--paper)] border border-[var(--cobalt)] text-[var(--cobalt)] lbl inline-flex items-center justify-center gap-2 hover:bg-[var(--cobalt)] hover:text-white cursor-pointer transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                  <span>{checkingStatus ? 'Syncing...' : 'Refresh Order Status'}</span>
                </button>
              )}

              {isPaidReceipt && (
                <>
                  {onOpenGiftReveal && (
                    <button
                      type="button"
                      onClick={() => onOpenGiftReveal(activeReceipt)}
                      className="h-10 px-4 bg-[#151412] text-[#E7C983] lbl inline-flex items-center justify-center gap-2 border border-[#D8B66B] hover:bg-[#D8B66B] hover:text-[#151412] cursor-pointer transition-colors"
                    >
                      <Gift className="w-4 h-4" />
                      <span>Open 3D Edition Reveal</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      setPaidDownloadError('');
                      const res = await onDownloadOrder(activeReceipt);
                      if (res && typeof res === 'object') {
                        if (Array.isArray(res.externalUrls)) {
                          setPaidDownloadLinks(res.externalUrls);
                        }
                        if (res.error) {
                          setPaidDownloadError(res.error);
                        }
                      }
                    }}
                    className="h-10 px-4 bg-[var(--cobalt)] text-white lbl inline-flex items-center justify-center gap-2 border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Edition Bundles</span>
                  </button>

                  {paidDownloadLinks.map((lnk) => (
                    <a
                      key={lnk.url}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-4 bg-[var(--paper)] text-[var(--cobalt)] lbl inline-flex items-center justify-center gap-2 border border-[var(--cobalt)] hover:bg-[var(--cobalt)] hover:text-white transition-colors no-underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open External Access ({lnk.title})</span>
                    </a>
                  ))}

                  {paidDownloadError && (
                    <div
                      role="alert"
                      className="p-2.5 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)]"
                    >
                      {paidDownloadError}
                    </div>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  onClose();
                  onOpenLibrary(isPaidReceipt ? 'LIBRARY' : 'ORDERS');
                }}
                className="h-10 px-4 border border-[var(--rule)] bg-transparent text-[var(--ink)] lbl hover:bg-[var(--ink)] hover:text-[var(--paper)] cursor-pointer transition-colors"
              >
                {isPaidReceipt ? 'Open My Library' : 'View My Orders'}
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
              const effInr = getEffectivePriceInr(product);
              return (
                <div
                  key={product.id}
                  className="flex gap-3.5 pb-4 border-b border-[var(--rule-soft)]"
                >
                  {(product.coverImageUrl || tex?.coverUrl) && (
                    <img
                      src={product.coverImageUrl || tex.coverUrl}
                      alt={product.title}
                      style={{
                        aspectRatio: product.coverImageUrl
                          ? String(getBookCoverAspectRatio(product.coverImageUrl, bagCoverRatios))
                          : '474 / 900',
                        backgroundColor: product.coverBgColor || undefined,
                      }}
                      className={`w-12 h-22 aspect-[474/900] border border-[var(--rule-soft)] shrink-0 ${product.coverImageUrl ? 'object-contain' : 'object-cover'}`}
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
                        {formatInrPrice(effInr * qty)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-3">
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

                      <div className="flex items-center gap-2">
                        {hasMultipleProducts && (
                          <button
                            type="button"
                            onClick={() => handleKeepSingleProduct(product.id)}
                            className="h-7 px-2 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9px] hover:bg-[var(--cobalt)] hover:text-white cursor-pointer transition-colors"
                          >
                            Keep Only This
                          </button>
                        )}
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
                </div>
              );
            })}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-t border-[var(--rule)] bg-[var(--paper)] space-y-3">
          {singleProductViolation && (
            <div
              role="alert"
              className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--ink)] space-y-2"
            >
              <div className="flex items-start gap-2 text-[var(--vermilion)]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="lbl text-[9.5px] mb-0.5">Single-Edition Checkout Required</div>
                  <p className="m-0 leading-snug text-[var(--ink)]">
                    Fixed-amount ToroPay links cover one digital edition (quantity 1) per order.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {items[0] && (
                  <button
                    type="button"
                    onClick={() => handleKeepSingleProduct(items[0].product.id)}
                    className="h-7 px-2.5 bg-[var(--cobalt)] text-white border-0 lbl text-[9px] cursor-pointer hover:bg-[var(--ink)]"
                  >
                    {hasMultipleProducts
                      ? `Checkout "${items[0].product.title}" Only`
                      : 'Set Quantity to 1'}
                  </button>
                )}
              </div>
            </div>
          )}

          {savingsInr > 0 && (
            <div className="flex items-center justify-between text-[12px] text-[var(--vermilion)]">
              <span className="lbl">Edition Savings</span>
              <span className="tabular-nums font-medium">
                -{formatInrPrice(savingsInr)}
              </span>
            </div>
          )}

          <div className="flex items-baseline justify-between">
            <span className="lbl text-[var(--muted)]">Total (INR · Server Verified)</span>
            <span className="font-serif-editorial text-3xl tabular-nums">
              {formatInrPrice(subtotalInr)}
            </span>
          </div>

          {!singleProductViolation && missingPaymentConfiguration && (
            <div
              role="alert"
              className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--ink)] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--vermilion)]" />
              <div className="space-y-1">
                <div className="lbl text-[9.5px] text-[var(--vermilion)]">
                  Payment Link Currently Unavailable
                </div>
                <p className="m-0 leading-snug">
                  {rawToroUrl && !toroValidation.valid
                    ? `${toroValidation.error || 'The configured payment link is invalid.'} Saving below creates an unpaid Pending order.`
                    : 'No ToroPay payment link has been configured for this edition yet. Saving below records an unpaid Pending order for support/admin follow-up.'}
                </p>
                <p className="m-0 text-[11.5px] text-[var(--muted)]">
                  Support:{' '}
                  <a href={`mailto:${supportEmail}`} className="text-[var(--cobalt)] underline">
                    {supportEmail}
                  </a>
                </p>
              </div>
            </div>
          )}

          {!user ? (
            <div className="p-3.5 bg-[var(--sheet)] border border-[var(--rule-soft)]">
              <CustomerAuthPanel
                returnDrawer="BAG"
                title="Sign In to Checkout"
                subtitle="Your orders, license keys, and downloads stay linked securely to your account."
                onAuthSuccess={onCustomerAuthSuccess}
              />
            </div>
          ) : (
            <form onSubmit={handleCheckout} className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2">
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

              {/* Optional Test-Only Cashback Coupon */}
              <div className="p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="lbl text-[9.5px] text-[var(--cobalt)] inline-flex items-center gap-1">
                    <Tag className="w-3 h-3" />
                    <span>Cashback Coupon · Test Mode (Optional)</span>
                  </span>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponCodeInput('');
                        setCouponError('');
                      }}
                      className="lbl text-[9px] text-[var(--vermilion)] underline bg-transparent border-0 p-0 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponCodeInput}
                    onChange={(e) => {
                      const next = e.target.value.toUpperCase();
                      setCouponCodeInput(next);
                      if (appliedCoupon && next.trim() !== appliedCoupon.code) {
                        setAppliedCoupon(null);
                      }
                      if (couponError) setCouponError('');
                    }}
                    placeholder="Enter cashback code"
                    aria-label="Cashback coupon code"
                    className="flex-1 h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] uppercase tracking-wider focus:border-[var(--cobalt)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={couponBusy || !couponCodeInput.trim()}
                    onClick={() => void handleApplyCoupon()}
                    className="h-8 px-3 bg-[var(--ink)] text-[var(--paper)] lbl text-[9.5px] border-0 cursor-pointer hover:bg-[var(--cobalt)] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {couponBusy ? 'Checking...' : 'Apply'}
                  </button>
                </div>

                {couponError && (
                  <p role="alert" className="text-[11.5px] text-[var(--vermilion)] m-0">
                    {couponError}
                  </p>
                )}

                {appliedCoupon && (
                  <div className="space-y-1.5 pt-1 border-t border-[var(--rule-soft)]">
                    <div className="flex items-center justify-between text-[12px] text-[#173A2B]">
                      <span>
                        <strong>{appliedCoupon.code}</strong> · {appliedCoupon.cashbackPercent}% Test Cashback
                      </span>
                      <strong className="tabular-nums">
                        +{formatInrExact(appliedCoupon.expectedCashbackInr)}
                      </strong>
                    </div>
                    <p className="text-[11px] text-[var(--muted)] m-0 leading-snug">
                      Test mode only: Pay the full checkout amount (
                      <strong>{formatInrPrice(subtotalInr)}</strong>) via ToroPay. Redemption history is
                      logged for coupon testing without collecting UPI details or initiating real payouts.
                    </p>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-2.5 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)] flex items-start gap-2"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <label className="flex items-start gap-2 text-[11px] text-[var(--muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Optional: Send me occasional edition announcements and consultancy availability updates. By placing this order you acknowledge our{' '}
                  {onOpenComplianceDoc ? (
                    <button
                      type="button"
                      onClick={() => onOpenComplianceDoc('terms')}
                      className="bg-transparent border-0 p-0 text-[var(--cobalt)] underline cursor-pointer text-[11px]"
                    >
                      Terms &amp; Refund Policy
                    </button>
                  ) : (
                    'Terms & Refund Policy'
                  )}
                  .
                </span>
              </label>

              <button
                type="submit"
                disabled={checkoutBusy || singleProductViolation}
                className="w-full h-11 bg-[var(--cobalt)] text-white lbl border border-[var(--cobalt)] hover:bg-[var(--ink)] hover:border-[var(--ink)] cursor-pointer transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {checkoutBusy
                    ? 'Saving Pending Order...'
                    : missingPaymentConfiguration
                      ? `Save Pending Order · ${formatInrPrice(subtotalInr)}`
                      : `Create Order & Pay · ${formatInrPrice(subtotalInr)}`}
                </span>
              </button>

              <p className="text-[11px] text-[var(--muted)] m-0 text-center">
                Total is calculated server-side in INR. Payment confirmation is manual; editions
                unlock in your Library only after admin verification.
              </p>
            </form>
          )}
        </div>
      )}
    </aside>
  );
};

interface LibraryDrawerProps {
  open: boolean;
  initialTab?: 'LIBRARY' | 'ORDERS' | 'INBOX' | 'CONSULTANCY';
  initialAuthMode?: CustomerAuthMode;
  authModeNonce?: number;
  passwordRecoveryActive?: boolean;
  user: CustomerUser | null;
  library: OwnedEdition[];
  orders: OrderRecord[];
  messages?: CustomerMessage[];
  supportRequests?: SupportRequestRecord[];
  ordersLoading?: boolean;
  ordersError?: string | null;
  products: Product[];
  supportEmail?: string;
  consentVersion?: string;
  currentAnalyticsConsent?: boolean;
  onClose: () => void;
  onCustomerAuthSuccess: (user: CustomerUser) => Promise<void> | void;
  onPasswordRecoveryComplete?: () => void;
  onCancelPasswordRecovery?: () => void;
  onSignOut: () => Promise<void> | void;
  onRefreshOrders: () => Promise<void>;
  onMarkMessageRead?: (messageId: string) => Promise<void> | void;
  onMarkSupportReplyRead?: (requestId: string) => Promise<void> | void;
  onRevealGift?: (edition: OwnedEdition) => void;
  onOpenComplianceDoc?: (doc: ComplianceDocType) => void;
  onDownloadOwned: (edition: OwnedEdition) => Promise<{
    ok?: boolean;
    deliverableMissing?: boolean;
    externalUrl?: string | null;
    error?: string;
  } | void> | void;
  onDownloadLicense?: (edition: OwnedEdition) => void;
}

export const LibraryDrawer: React.FC<LibraryDrawerProps> = ({
  open,
  initialTab = 'LIBRARY',
  initialAuthMode = 'SIGNIN',
  authModeNonce = 0,
  passwordRecoveryActive = false,
  user,
  library,
  orders,
  messages = [],
  supportRequests = [],
  ordersLoading = false,
  ordersError = null,
  products,
  supportEmail = 'devrajoberoi@gmail.com',
  consentVersion = '2026-12-08',
  currentAnalyticsConsent = false,
  onClose,
  onCustomerAuthSuccess,
  onPasswordRecoveryComplete,
  onCancelPasswordRecovery,
  onSignOut,
  onRefreshOrders,
  onMarkMessageRead,
  onMarkSupportReplyRead,
  onRevealGift,
  onOpenComplianceDoc,
  onDownloadOwned,
  onDownloadLicense,
}) => {
  const [tab, setTab] = useState<'LIBRARY' | 'ORDERS' | 'INBOX' | 'CONSULTANCY'>(initialTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [unlockedExternalLinks, setUnlockedExternalLinks] = useState<Record<string, string>>({});
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>({});
  const [expandedMessageId, setExpandedMessageId] = useState<string | null>(null);
  const [expandedSupportId, setExpandedSupportId] = useState<string | null>(null);
  const [consultancyBookings, setConsultancyBookings] = useState<ConsultancyBookingRecord[]>([]);
  const [consultancyEnquiries, setConsultancyEnquiries] = useState<ConsultancyEnquiryRecord[]>([]);
  const [consultancyLoading, setConsultancyLoading] = useState(false);
  const [consultancyError, setConsultancyError] = useState('');
  const [ebookBusyId, setEbookBusyId] = useState<string | null>(null);

  const unreadMessagesCount =
    messages.filter((m) => !m.isRead && !m.readAt).length +
    supportRequests.filter((sr) => Boolean(sr.adminReply && !sr.customerReadAt)).length;
  const totalInboxCount = messages.length + supportRequests.length;

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !user || tab !== 'CONSULTANCY') return;
    let cancelled = false;
    setConsultancyLoading(true);
    setConsultancyError('');
    void fetchMyConsultancyBookings().then((res) => {
      if (cancelled) return;
      setConsultancyLoading(false);
      if (!res.ok) {
        setConsultancyError(res.error || 'Unable to load 1:1 consultancy bookings.');
        return;
      }
      setConsultancyBookings(res.bookings || []);
      setConsultancyEnquiries(res.enquiries || []);
    });
    return () => {
      cancelled = true;
    };
  }, [open, user, tab]);

  const copyKey = (key: string) => {
    navigator.clipboard?.writeText(key).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleDownloadClick = async (item: OwnedEdition, stateKey?: string) => {
    const key = stateKey || item.productId;
    setDownloadingId(key);
    setDownloadErrors((prev) => ({ ...prev, [key]: '' }));
    try {
      const res = await onDownloadOwned(item);
      if (res && typeof res === 'object') {
        if (res.externalUrl) {
          setUnlockedExternalLinks((prev) => ({
            ...prev,
            [key]: res.externalUrl as string,
          }));
        }
        if (res.error) {
          setDownloadErrors((prev) => ({ ...prev, [key]: res.error as string }));
        }
      }
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <aside
      className={`drawer drawer-right ${open ? 'is-open' : ''}`}
      aria-label="Customer Account, Library, Orders, and Inbox"
      aria-hidden={!open}
    >
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--rule)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="lbl text-[var(--cobalt)]">Customer Vault</div>
          <h2 className="font-serif-editorial text-2xl m-0 mt-0.5">Library, Orders &amp; Inbox</h2>
        </div>
        <button type="button" className="box lbl shrink-0" onClick={onClose}>
          <X className="w-3 h-3 mr-1" />
          Close
        </button>
      </div>

      {/* Customer Account Section */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--rule-soft)] bg-[var(--paper)]">
        {passwordRecoveryActive ? (
          <CustomerAuthPanel
            returnDrawer="LIBRARY"
            initialMode="RECOVERY"
            modeNonce={authModeNonce}
            title="Set New Password"
            subtitle="Choose and confirm a new password for your AuraX customer account."
            onAuthSuccess={onCustomerAuthSuccess}
            onPasswordRecoveryComplete={onPasswordRecoveryComplete}
            onCancelRecovery={onCancelPasswordRecovery}
          />
        ) : user ? (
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
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={ordersLoading}
                onClick={() => void onRefreshOrders()}
                className="box lbl inline-flex items-center gap-1"
                title="Refresh orders, library, and inbox"
              >
                <RefreshCw className={`w-3 h-3 ${ordersLoading ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="box lbl inline-flex items-center gap-1"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <CustomerAuthPanel
            returnDrawer="LIBRARY"
            initialMode={initialAuthMode}
            modeNonce={authModeNonce}
            title={initialAuthMode === 'SIGNUP' ? 'Create Your Account' : 'Sign In to Your Account'}
            subtitle="Access your orders, payment receipts, inbox updates, and protected downloads."
            consentVersion={consentVersion}
            currentAnalyticsConsent={currentAnalyticsConsent}
            onAuthSuccess={onCustomerAuthSuccess}
          />
        )}
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-[var(--rule)]">
        <button
          type="button"
          onClick={() => setTab('LIBRARY')}
          className={`h-10 lbl text-[9px] border-0 cursor-pointer transition-colors ${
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
          className={`h-10 lbl text-[9px] border-0 border-l border-[var(--rule-soft)] cursor-pointer transition-colors ${
            tab === 'ORDERS'
              ? 'bg-[var(--cobalt)] text-white'
              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
          }`}
        >
          Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('INBOX')}
          className={`h-10 lbl text-[9px] border-0 border-l border-[var(--rule-soft)] cursor-pointer transition-colors inline-flex items-center justify-center gap-1 ${
            tab === 'INBOX'
              ? 'bg-[var(--cobalt)] text-white'
              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
          }`}
        >
          <span>Inbox</span>
          {unreadMessagesCount > 0 ? (
            <span
              className={`px-1.5 py-0.5 text-[8.5px] ${
                tab === 'INBOX' ? 'bg-white text-[var(--cobalt)]' : 'bg-[var(--vermilion)] text-white'
              }`}
            >
              {unreadMessagesCount}
            </span>
          ) : (
            <span>({totalInboxCount})</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('CONSULTANCY')}
          className={`h-10 lbl text-[9px] border-0 border-l border-[var(--rule-soft)] cursor-pointer transition-colors ${
            tab === 'CONSULTANCY'
              ? 'bg-[var(--cobalt)] text-white'
              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
          }`}
        >
          1:1 Session
        </button>
      </div>

      {ordersError && (
        <div
          role="alert"
          className="px-4 sm:px-6 py-2.5 bg-[var(--sheet)] border-b border-[var(--vermilion)] text-[12px] text-[var(--vermilion)]"
        >
          {ordersError}
        </div>
      )}

      {/* Vault Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        {!user ? (
          <div className="py-12 text-center space-y-2">
            <Lock className="w-6 h-6 mx-auto text-[var(--muted)]" strokeWidth={1.4} />
            <p className="font-serif-editorial text-2xl m-0">Protected Customer Vault</p>
            <p className="text-[13px] text-[var(--muted)] m-0">
              Sign in above to view your order history, messages, and download paid editions.
            </p>
          </div>
        ) : tab === 'LIBRARY' ? (
          library.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <p className="font-serif-editorial text-2xl m-0">No editions unlocked yet.</p>
              <p className="text-[13px] text-[var(--muted)] m-0">
                Editions unlock automatically once your order is confirmed as Paid.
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

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={downloadingId === item.productId}
                      onClick={() => void handleDownloadClick(item, item.productId)}
                      className="flex-1 min-w-[160px] h-9 px-3 bg-[var(--ink)] text-[var(--paper)] lbl border-0 inline-flex items-center justify-center gap-2 hover:bg-[var(--cobalt)] cursor-pointer transition-colors disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {downloadingId === item.productId
                          ? 'Preparing File...'
                          : 'Download Edition File'}
                      </span>
                    </button>

                    {onDownloadLicense && (
                      <button
                        type="button"
                        onClick={() => onDownloadLicense(item)}
                        className="h-9 px-3 bg-[var(--sheet)] text-[var(--ink)] border border-[var(--rule-soft)] lbl text-[9.5px] inline-flex items-center justify-center gap-1.5 hover:border-[var(--ink)] cursor-pointer transition-colors shrink-0"
                        title="Download license certificate (.txt)"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>License (.txt)</span>
                      </button>
                    )}

                    {onRevealGift && (
                      <button
                        type="button"
                        onClick={() => onRevealGift(item)}
                        className="h-9 px-3 bg-[#151412] text-[#E7C983] border border-[#D8B66B]/60 lbl text-[9.5px] inline-flex items-center justify-center gap-1.5 hover:bg-[#D8B66B] hover:text-[#151412] cursor-pointer transition-colors shrink-0"
                        title="Replay 3D edition reveal"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Reveal</span>
                      </button>
                    )}
                  </div>

                  {unlockedExternalLinks[item.productId] && (
                    <a
                      href={unlockedExternalLinks[item.productId]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full h-9 bg-[var(--cobalt)] text-white lbl inline-flex items-center justify-center gap-2 hover:bg-[var(--ink)] transition-colors no-underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open External Download Link</span>
                    </a>
                  )}

                  {downloadErrors[item.productId] && (
                    <div
                      role="alert"
                      className="p-2 bg-[var(--sheet)] border border-[var(--vermilion)] text-[11.5px] text-[var(--vermilion)]"
                    >
                      {downloadErrors[item.productId]}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : tab === 'INBOX' ? (
          messages.length === 0 && supportRequests.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Mail className="w-6 h-6 mx-auto text-[var(--muted)]" strokeWidth={1.4} />
              <p className="font-serif-editorial text-2xl m-0">Your inbox is empty.</p>
              <p className="text-[13px] text-[var(--muted)] m-0">
                Support ticket replies, order notes, and direct messages from AuraX will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {supportRequests.length > 0 && (
                <div className="space-y-2.5">
                  <div className="lbl text-[10px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>My Support Requests &amp; Replies ({supportRequests.length})</span>
                  </div>
                  {supportRequests.map((sr) => {
                    const isUnreadReply = Boolean(sr.adminReply && !sr.customerReadAt);
                    const isExpanded = expandedSupportId === sr.id;
                    return (
                      <div
                        key={sr.id}
                        className={`p-4 border transition-colors space-y-2 ${
                          isUnreadReply
                            ? 'bg-[var(--sheet)] border-[var(--cobalt)]'
                            : 'bg-[var(--paper)] border-[var(--rule-soft)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedSupportId(isExpanded ? null : sr.id);
                            if (isUnreadReply) {
                              void onMarkSupportReplyRead?.(sr.id);
                            }
                          }}
                          className="w-full text-left bg-transparent border-0 p-0 cursor-pointer space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="lbl text-[10px] text-[var(--cobalt)]">
                              {sr.ticketCode} · {sr.topic}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {isUnreadReply && (
                                <span className="lbl text-[8.5px] px-1.5 py-0.5 bg-[var(--vermilion)] text-white">
                                  New Reply
                                </span>
                              )}
                              <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)] uppercase">
                                {sr.status.replace('_', ' ')}
                              </span>
                            </div>
                          </div>
                          <div className="text-[12.5px] text-[var(--ink)] line-clamp-2">
                            {sr.message}
                          </div>
                          {(sr.productId || sr.orderId) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {sr.productId && (
                                <span className="lbl text-[8.5px] px-1.5 py-0.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[var(--muted)]">
                                  Product: {sr.productId}
                                </span>
                              )}
                              {sr.orderId && (
                                <span className="lbl text-[8.5px] px-1.5 py-0.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[var(--muted)]">
                                  Order: {sr.orderId}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="text-[11px] text-[var(--muted)]">
                            Submitted {new Date(sr.createdAt).toLocaleString()}
                          </div>
                        </button>

                        {(isExpanded || isUnreadReply) && (
                          <div className="pt-2.5 border-t border-[var(--rule-soft)] space-y-2 text-[12.5px]">
                            <div>
                              <div className="lbl text-[9px] text-[var(--muted)] mb-0.5">
                                Your Request
                              </div>
                              <p className="m-0 text-[var(--ink)] whitespace-pre-line">{sr.message}</p>
                            </div>
                            {sr.adminReply ? (
                              <div className="p-3 bg-[var(--sheet)] border border-[var(--cobalt)]/45 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="lbl text-[9px] text-[var(--cobalt)]">
                                    AuraX Support Reply
                                  </span>
                                  {sr.repliedAt && (
                                    <span className="text-[10.5px] text-[var(--muted)]">
                                      {new Date(sr.repliedAt).toLocaleString()}
                                    </span>
                                  )}
                                </div>
                                <p className="m-0 text-[var(--ink)] whitespace-pre-line leading-relaxed">
                                  {sr.adminReply}
                                </p>
                              </div>
                            ) : (
                              <div className="text-[11.5px] text-[var(--muted)]">
                                Awaiting reply from AuraX Support.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {messages.length > 0 && (
                <div className="space-y-3">
                  {supportRequests.length > 0 && (
                    <div className="lbl text-[10px] text-[var(--cobalt)]">
                      Direct AuraX Messages ({messages.length})
                    </div>
                  )}
                  {messages.map((msg) => {
                    const isRead = Boolean(msg.isRead || msg.readAt);
                    const isExpanded = expandedMessageId === msg.id;
                    return (
                      <div
                        key={msg.id}
                        className={`p-4 border transition-colors ${
                          isRead
                            ? 'bg-[var(--paper)] border-[var(--rule-soft)]'
                            : 'bg-[var(--sheet)] border-[var(--cobalt)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedMessageId(isExpanded ? null : msg.id);
                            if (!isRead) {
                              void onMarkMessageRead?.(msg.id);
                            }
                          }}
                          className="w-full text-left bg-transparent border-0 p-0 cursor-pointer space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-serif-editorial text-xl text-[var(--ink)]">
                              {msg.subject}
                            </span>
                            {!isRead ? (
                              <span className="lbl text-[8.5px] px-1.5 py-0.5 bg-[var(--cobalt)] text-white">
                                Unread
                              </span>
                            ) : (
                              <span className="lbl text-[8.5px] text-[var(--muted)]">Read</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--muted)]">
                            {new Date(msg.createdAt).toLocaleString()}
                          </div>
                        </button>
                        {isExpanded ? (
                          <div className="mt-3 pt-3 border-t border-[var(--rule-soft)] text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line">
                            {msg.body}
                          </div>
                        ) : (
                          <p className="text-[12.5px] text-[var(--muted)] m-0 mt-1.5 line-clamp-2">
                            {msg.body}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )
        ) : tab === 'ORDERS' ? (
          orders.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="font-serif-editorial text-2xl m-0">No orders yet.</p>
            <p className="text-[13px] text-[var(--muted)] m-0">
              Your checkout orders and receipts will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const isPaid = order.status === 'Paid' || order.status === 'Fulfilled';
              const isPending = order.status === 'Pending';

              return (
                <div
                  key={order.id}
                  className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="lbl text-[var(--cobalt)]">{order.id}</span>
                    <span
                      className={`lbl text-[9px] px-2 py-0.5 border inline-flex items-center gap-1 ${getOrderStatusBadgeClasses(
                        order.status,
                      )}`}
                    >
                      {isPaid ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : isPending ? (
                        <Clock className="w-3 h-3" />
                      ) : (
                        <XCircle className="w-3 h-3" />
                      )}
                      <span>{order.status}</span>
                    </span>
                  </div>

                  <div className="text-[11.5px] text-[var(--muted)] flex flex-wrap gap-x-2 gap-y-0.5">
                    <span>{new Date(order.createdAt).toLocaleString()}</span>
                    {order.transactionReference && (
                      <span className="font-mono">· Ref {order.transactionReference}</span>
                    )}
                  </div>

                  <div className="border-t border-[var(--rule-soft)] pt-2 space-y-1">
                    {order.items.map((it) => (
                      <div key={it.productId} className="flex justify-between gap-2 text-[13px]">
                        <span className="min-w-0">
                          {it.title} × {it.quantity}
                        </span>
                        <span className="tabular-nums shrink-0">
                          {it.lineTotalInr !== undefined
                            ? formatInrAmount(it.lineTotalInr)
                            : formatInrPrice(Math.round(it.unitPriceUsd * 85) * it.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.originalPriceInr !== undefined &&
                    order.discountInr !== undefined &&
                    order.discountInr > 0 && (
                      <div className="flex items-center justify-between text-[11.5px] text-[var(--vermilion)]">
                        <span>Discount saved</span>
                        <span className="tabular-nums">-{formatInrAmount(order.discountInr)}</span>
                      </div>
                    )}

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--rule-soft)]">
                    <span className="lbl text-[var(--muted)]">
                      {isPaid ? 'Amount Paid' : 'Order Total'}
                    </span>
                    <span className="font-serif-editorial text-xl tabular-nums">
                      {order.totalFormatted}
                    </span>
                  </div>

                  {order.cashback && (
                    <div className="p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-1 text-[11.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="lbl text-[9px] text-[var(--cobalt)]">
                          Test Cashback · {order.cashback.couponCode}
                        </span>
                        <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)]">
                          {order.cashback.cashbackStatus}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">
                          Test-Only ({order.cashback.cashbackPercent}% · No real payout)
                        </span>
                        <strong className="tabular-nums">
                          {formatInrExact(order.cashback.cashbackAmountInr)}
                        </strong>
                      </div>
                      {order.cashback.payoutReference && (
                        <div className="text-[11px] text-[var(--muted)]">
                          Test Ref: <code className="font-mono">{order.cashback.payoutReference}</code>
                        </div>
                      )}
                    </div>
                  )}

                  {isPending && (() => {
                    const matchedProd = products.find((p) => p.id === order.items[0]?.productId);
                    const rawLink = matchedProd?.toropayPaymentLink?.trim() || '';
                    const linkCheck = rawLink ? validateToroPayPaymentLink(rawLink) : null;
                    const validLink = linkCheck?.valid ? linkCheck.normalized : null;

                    return (
                      <div className="pt-2 border-t border-[var(--rule-soft)] space-y-2">
                        {validLink ? (
                          <>
                            <a
                              href={validLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full h-8 bg-[var(--cobalt)] text-white lbl text-[9.5px] inline-flex items-center justify-center gap-1.5 hover:bg-[var(--ink)] transition-colors no-underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Open ToroPay Payment · {order.totalFormatted}</span>
                            </a>
                            <p className="text-[11px] text-[var(--muted)] m-0 leading-snug">
                              Pay the exact order total ({order.totalFormatted}). Payment verification
                              is manual and editions unlock only after admin confirmation.
                            </p>
                          </>
                        ) : (
                          <p className="text-[11px] text-[var(--vermilion)] m-0 leading-snug">
                            Payment link unavailable — order is Pending and unpaid. Contact{' '}
                            <a
                              href={`mailto:${supportEmail}?subject=${encodeURIComponent(`AuraX Order ${order.id}`)}`}
                              className="text-[var(--cobalt)] underline"
                            >
                              {supportEmail}
                            </a>
                            .
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {isPaid && (
                    <div className="pt-2 border-t border-[var(--rule-soft)] space-y-2">
                      {order.items.map((it) => {
                        const matchedLib =
                          library.find(
                            (l) => l.productId === it.productId && l.orderId === order.id,
                          ) || library.find((l) => l.productId === it.productId);
                        const matchedProd = products.find((p) => p.id === it.productId);
                        const editionForDownload: OwnedEdition = matchedLib || {
                          productId: it.productId,
                          title: it.title,
                          categoryLabel: matchedProd?.categoryLabel || 'Edition',
                          shortFormat: matchedProd?.shortFormat || 'Digital',
                          version: matchedProd?.version || 'v1.0',
                          purchasedAt: order.paidAt || order.createdAt,
                          licenseKey: `ORDER-${order.id}`,
                          orderId: order.id,
                        };
                        const itemStateKey = `${order.id}:${it.productId}`;
                        return (
                          <div key={it.productId} className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={downloadingId === itemStateKey}
                                onClick={() =>
                                  void handleDownloadClick(editionForDownload, itemStateKey)
                                }
                                className="flex-1 min-w-[150px] h-8 px-3 bg-[#173A2B] text-[#E9F7EF] lbl text-[9.5px] border-0 inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] transition-colors disabled:opacity-60"
                              >
                                <Download className="w-3 h-3" />
                                <span>
                                  {downloadingId === itemStateKey
                                    ? 'Preparing...'
                                    : order.items.length > 1
                                      ? `Download ${it.title}`
                                      : 'Download File'}
                                </span>
                              </button>
                              {onDownloadLicense && (
                                <button
                                  type="button"
                                  onClick={() => onDownloadLicense(editionForDownload)}
                                  className="h-8 px-2.5 bg-[var(--sheet)] text-[var(--ink)] border border-[var(--rule-soft)] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer hover:border-[var(--ink)]"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>License (.txt)</span>
                                </button>
                              )}
                            </div>

                            {unlockedExternalLinks[itemStateKey] && (
                              <a
                                href={unlockedExternalLinks[itemStateKey]}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full h-8 bg-[var(--cobalt)] text-white lbl text-[9.5px] inline-flex items-center justify-center gap-1.5 hover:bg-[var(--ink)] transition-colors no-underline"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Open External Link ({it.title})</span>
                              </a>
                            )}

                            {downloadErrors[itemStateKey] && (
                              <div
                                role="alert"
                                className="p-2 bg-[var(--sheet)] border border-[var(--vermilion)] text-[11px] text-[var(--vermilion)]"
                              >
                                {downloadErrors[itemStateKey]}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <button
                        type="button"
                        onClick={() => setTab('LIBRARY')}
                        className="w-full h-8 bg-transparent text-[var(--ink)] lbl text-[9.5px] border border-[var(--rule-soft)] inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-[var(--cobalt)] hover:text-[var(--cobalt)] transition-colors"
                      >
                        <span>Open Library Vault</span>
                      </button>
                    </div>
                  )}

                  {(order.status === 'Rejected' || order.status === 'Failed') && (
                    <div className="pt-1.5 border-t border-[var(--rule-soft)] text-[11.5px] text-[var(--vermilion)]">
                      Order {order.status.toLowerCase()} — unpaid or declined. Digital downloads remain locked.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 bg-[var(--paper)] border border-[var(--rule-soft)] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] text-[var(--muted)]">
                Your 1:1 bookings &amp; private personalized ebooks (strictly bound to your account).
              </div>
              {onOpenComplianceDoc && (
                <button
                  type="button"
                  onClick={() => onOpenComplianceDoc('deletion')}
                  className="box lbl text-[9px]"
                >
                  Privacy &amp; Data Deletion
                </button>
              )}
            </div>

            {consultancyError && (
              <div
                role="alert"
                className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)]"
              >
                {consultancyError}
              </div>
            )}

            {consultancyLoading ? (
              <p className="text-[12.5px] text-[var(--muted)] m-0">
                Loading your 1:1 consultancy bookings...
              </p>
            ) : consultancyBookings.length === 0 && consultancyEnquiries.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-[var(--rule-soft)] bg-[var(--paper)]">
                <p className="font-serif-editorial text-2xl m-0">No 1:1 sessions booked yet.</p>
                <p className="text-[12.5px] text-[var(--muted)] m-0">
                  Book a 1:1 Personal Consultancy session from the storefront to receive prep notes and your personalized ebook here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {consultancyBookings.map((b) => {
                  const canDownloadEbook =
                    Boolean(b.ebook_file_name) &&
                    b.payment_status === 'paid' &&
                    (b.ebook_delivery_status === 'ready' || b.ebook_delivery_status === 'delivered');
                  return (
                    <div
                      key={b.id}
                      className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-mono text-[11px] text-[var(--cobalt)]">
                            {b.booking_code}
                          </div>
                          <h3 className="font-serif-editorial text-xl m-0">{b.topic}</h3>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule)]">
                            Payment: {b.payment_status}
                          </span>
                          <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)]">
                            Session: {b.session_status}
                          </span>
                        </div>
                      </div>

                      <div className="text-[12px] text-[var(--muted)]">
                        {b.session_date} · {b.session_slot} · {b.duration_minutes} mins ·{' '}
                        {formatInrAmount(b.fee_inr)}
                      </div>

                      {b.session_instructions && (
                        <div className="p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]">
                          <strong className="lbl text-[9px] text-[var(--cobalt)] block mb-0.5">
                            Session Instructions
                          </strong>
                          {b.session_instructions}
                        </div>
                      )}

                      <div className="pt-1.5 border-t border-[var(--rule-soft)]">
                        {canDownloadEbook ? (
                          <button
                            type="button"
                            disabled={ebookBusyId === b.id}
                            onClick={async () => {
                              setConsultancyError('');
                              setEbookBusyId(b.id);
                              const dlRes = await downloadConsultancyPersonalizedEbook(b.id);
                              setEbookBusyId(null);
                              if (!dlRes.ok) {
                                setConsultancyError(
                                  dlRes.error || 'Unable to download personalized ebook.',
                                );
                              }
                            }}
                            className="w-full h-9 bg-[#173A2B] text-[#E9F7EF] lbl border-0 inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--cobalt)] transition-colors disabled:opacity-60"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {ebookBusyId === b.id
                                ? 'Preparing Private Ebook...'
                                : `Download Personalized Ebook (${b.ebook_file_name})`}
                            </span>
                          </button>
                        ) : (
                          <div className="text-[11.5px] text-[var(--muted)] flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {b.payment_status !== 'paid'
                                ? 'Personalized ebook unlocks here once session payment is confirmed as Paid.'
                                : b.ebook_file_name
                                  ? 'Your personalized ebook is being finalized by your consultant.'
                                  : 'Personalized post-session ebook will be uploaded here after your session.'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {consultancyEnquiries.length > 0 && (
                  <div className="space-y-2">
                    <div className="lbl text-[10px] text-[var(--cobalt)]">
                      Submitted Enquiries ({consultancyEnquiries.length})
                    </div>
                    {consultancyEnquiries.map((enq) => (
                      <div
                        key={enq.id}
                        className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong>{enq.topic}</strong>
                          <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)]">
                            {enq.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {new Date(enq.created_at).toLocaleDateString()}
                          {enq.preferred_date ? ` · Preferred: ${enq.preferred_date}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
