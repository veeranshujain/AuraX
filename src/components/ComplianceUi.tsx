import React, { useEffect, useState } from 'react';
import { Check, Lock, ShieldCheck, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { type ComplianceConfig, DEFAULT_COMPLIANCE_CONFIG } from '../data/upgradeDefaults';
import {
  type PrivacyConsentPreferences,
  persistPrivacyConsent,
  submitDataDeletionRequest,
} from '../utils/siteHub';
import { CustomerUser } from '../utils/storage';

export type ComplianceDocType =
  | 'privacy'
  | 'terms'
  | 'refund'
  | 'ecommerce'
  | 'grievance'
  | 'deletion'
  | 'consent'
  | null;

interface CookieBannerProps {
  visible: boolean;
  config?: ComplianceConfig;
  consent: PrivacyConsentPreferences | null;
  onConsentSaved: (prefs: PrivacyConsentPreferences) => void;
  onOpenPolicy: (doc: ComplianceDocType) => void;
  onDismiss: () => void;
}

export const CookieConsentBanner: React.FC<CookieBannerProps> = ({
  visible,
  config = DEFAULT_COMPLIANCE_CONFIG,
  consent,
  onConsentSaved,
  onOpenPolicy,
  onDismiss,
}) => {
  const [manageOpen, setManageOpen] = useState(false);
  const [analytics, setAnalytics] = useState<boolean>(consent?.analytics ?? false);
  const [marketing, setMarketing] = useState<boolean>(consent?.marketing ?? false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAnalytics(consent?.analytics ?? false);
    setMarketing(consent?.marketing ?? false);
  }, [consent]);

  if (!visible) return null;

  const commit = async (nextAnalytics: boolean, nextMarketing: boolean) => {
    setSaving(true);
    const prefs: PrivacyConsentPreferences = {
      essential: true,
      analytics: nextAnalytics,
      marketing: nextMarketing,
      consentVersion: config.consentVersion || DEFAULT_COMPLIANCE_CONFIG.consentVersion,
    };
    await persistPrivacyConsent(prefs);
    onConsentSaved(prefs);
    setSaving(false);
    setManageOpen(false);
  };

  return (
    <aside
      aria-label="Cookie and Privacy Consent"
      className="fixed bottom-4 left-4 right-4 sm:left-6 sm:right-auto sm:max-w-[480px] z-[88] bg-[var(--sheet)] border border-[var(--rule)] shadow-2xl p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="lbl text-[9.5px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{config.cookieBannerTitle || DEFAULT_COMPLIANCE_CONFIG.cookieBannerTitle}</span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--ink)] m-0 mt-1.5">
            {config.cookieBannerDescription || DEFAULT_COMPLIANCE_CONFIG.cookieBannerDescription}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss cookie notice"
          className="w-7 h-7 border border-[var(--rule-soft)] bg-transparent text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {manageOpen && (
        <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5 text-[12px]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-medium text-[var(--ink)]">Essential Session &amp; Library Storage</div>
              <div className="text-[11px] text-[var(--muted)]">
                Always active for cart, login session security, and protected downloads.
              </div>
            </div>
            <span className="lbl text-[9px] text-[var(--cobalt)] shrink-0">Required</span>
          </div>

          <label className="flex items-start justify-between gap-3 cursor-pointer pt-2 border-t border-[var(--rule-soft)]">
            <div>
              <div className="font-medium text-[var(--ink)]">Storefront Analytics</div>
              <div className="text-[11px] text-[var(--muted)]">
                Tracks anonymized page and product interest inside Admin Analytics.
              </div>
            </div>
            <input
              type="checkbox"
              checked={analytics}
              onChange={(e) => setAnalytics(e.target.checked)}
              className="mt-1 accent-[var(--cobalt)]"
            />
          </label>

          <label className="flex items-start justify-between gap-3 cursor-pointer pt-2 border-t border-[var(--rule-soft)]">
            <div>
              <div className="font-medium text-[var(--ink)]">Optional Release Updates</div>
              <div className="text-[11px] text-[var(--muted)]">
                Optional product announcements &amp; catalog updates (never pre-selected).
              </div>
            </div>
            <input
              type="checkbox"
              checked={marketing}
              onChange={(e) => setMarketing(e.target.checked)}
              className="mt-1 accent-[var(--cobalt)]"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void commit(true, marketing)}
          className="h-8 px-3.5 bg-[var(--ink)] text-[var(--paper)] border border-[var(--ink)] lbl text-[9.5px] cursor-pointer hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)] transition-colors disabled:opacity-60"
        >
          Accept Analytics
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void commit(false, false)}
          className="h-8 px-3.5 bg-transparent text-[var(--ink)] border border-[var(--rule)] lbl text-[9.5px] cursor-pointer hover:bg-[var(--paper)] transition-colors disabled:opacity-60"
        >
          Reject Non-Essential
        </button>
        {manageOpen ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void commit(analytics, marketing)}
            className="h-8 px-3.5 bg-[var(--cobalt)] text-white border border-[var(--cobalt)] lbl text-[9.5px] cursor-pointer"
          >
            Save Preferences
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setManageOpen(true)}
            className="h-8 px-3 bg-transparent text-[var(--muted)] border border-[var(--rule-soft)] lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer hover:text-[var(--ink)]"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Manage</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenPolicy('privacy')}
          className="ml-auto bg-transparent border-0 p-0 lbl text-[9px] text-[var(--cobalt)] underline cursor-pointer"
        >
          Privacy Policy
        </button>
      </div>
    </aside>
  );
};

interface ComplianceCenterModalProps {
  activeDoc: ComplianceDocType;
  config?: ComplianceConfig;
  consent: PrivacyConsentPreferences | null;
  user: CustomerUser | null;
  onClose: () => void;
  onSelectDoc: (doc: ComplianceDocType) => void;
  onConsentSaved: (prefs: PrivacyConsentPreferences) => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
}

export const ComplianceCenterModal: React.FC<ComplianceCenterModalProps> = ({
  activeDoc,
  config = DEFAULT_COMPLIANCE_CONFIG,
  consent,
  user,
  onClose,
  onSelectDoc,
  onConsentSaved,
  onNotify,
}) => {
  const [analytics, setAnalytics] = useState<boolean>(consent?.analytics ?? false);
  const [marketing, setMarketing] = useState<boolean>(consent?.marketing ?? false);
  const [consentSaving, setConsentSaving] = useState(false);

  const [delName, setDelName] = useState(user?.name || '');
  const [delEmail, setDelEmail] = useState(user?.email || '');
  const [delReason, setDelReason] = useState('');
  const [delSubmitting, setDelSubmitting] = useState(false);
  const [delResultCode, setDelResultCode] = useState<string | null>(null);
  const [delError, setDelError] = useState<string | null>(null);

  useEffect(() => {
    setAnalytics(consent?.analytics ?? false);
    setMarketing(consent?.marketing ?? false);
  }, [consent, activeDoc]);

  useEffect(() => {
    if (user) {
      setDelName((prev) => prev || user.name || '');
      setDelEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  if (!activeDoc) return null;

  const tabs: { id: Exclude<ComplianceDocType, null>; label: string }[] = [
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'terms', label: 'Terms' },
    { id: 'refund', label: 'Refunds' },
    { id: 'ecommerce', label: 'Seller Info' },
    { id: 'grievance', label: 'Grievance Desk' },
    { id: 'consent', label: 'Consent' },
    { id: 'deletion', label: 'Data Deletion' },
  ];

  const handleSaveConsent = async () => {
    setConsentSaving(true);
    const prefs: PrivacyConsentPreferences = {
      essential: true,
      analytics,
      marketing,
      consentVersion: config.consentVersion || DEFAULT_COMPLIANCE_CONFIG.consentVersion,
    };
    const res = await persistPrivacyConsent(prefs);
    setConsentSaving(false);
    onConsentSaved(prefs);
    if (!res.ok) {
      onNotify?.(res.error || 'Saved locally; consent log sync skipped.', 'info');
    } else {
      onNotify?.('Privacy & marketing consent preferences updated.');
    }
  };

  const handleSubmitDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setDelError(null);
    setDelResultCode(null);
    if (!delName.trim() || !delEmail.trim()) {
      setDelError('Please enter both your name and email address.');
      return;
    }
    setDelSubmitting(true);
    const res = await submitDataDeletionRequest({
      requesterName: delName.trim(),
      requesterEmail: delEmail.trim(),
      reason: delReason.trim(),
    });
    setDelSubmitting(false);
    if (!res.ok || !res.request) {
      setDelError(res.error || 'Unable to submit data deletion request.');
      return;
    }
    setDelResultCode(res.request.request_code);
    setDelReason('');
    onNotify?.(`Data deletion request ${res.request.request_code} logged.`);
  };

  return (
    <div
      className="fixed inset-0 z-[92] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Legal & Privacy Compliance Center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] bg-[var(--sheet)] border border-[var(--rule)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 bg-[var(--paper)] border-b border-[var(--rule)] flex items-center justify-between gap-3">
          <div>
            <div className="lbl text-[9.5px] text-[var(--cobalt)]">Store Governance &amp; Legal</div>
            <h2 className="font-serif-editorial text-2xl sm:text-3xl m-0">
              {tabs.find((t) => t.id === activeDoc)?.label || 'Compliance'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="box lbl shrink-0">
            <X className="w-3 h-3 mr-1" />
            Close
          </button>
        </div>

        <div className="px-5 py-2.5 bg-[var(--paper)] border-b border-[var(--rule-soft)] flex flex-wrap gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectDoc(tab.id)}
              className={`h-7 px-2.5 border lbl text-[9px] cursor-pointer transition-colors ${
                activeDoc === tab.id
                  ? 'bg-[var(--ink)] text-[var(--paper)] border-[var(--ink)]'
                  : 'bg-transparent text-[var(--ink)] border-[var(--rule-soft)] hover:border-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5">
          {activeDoc === 'privacy' && (
            <div className="space-y-4">
              <div className="lbl text-[9.5px] text-[var(--muted)]">
                Consent Policy Version: {config.consentVersion}
              </div>
              <div className="text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line">
                {config.privacyPolicyText}
              </div>
            </div>
          )}

          {activeDoc === 'terms' && (
            <div className="text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line">
              {config.termsConditionsText}
            </div>
          )}

          {activeDoc === 'refund' && (
            <div className="text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line">
              {config.refundPolicyText}
            </div>
          )}

          {activeDoc === 'ecommerce' && (
            <div className="space-y-4">
              <div className="text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line">
                {config.ecommerceDisclosuresText}
              </div>
              <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--muted)] space-y-1">
                <div className="lbl text-[9.5px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Data Security Controls</span>
                </div>
                <p className="m-0 text-[var(--ink)]">
                  Payments, verification records, personalized consultancy ebooks, and private downloads operate over encrypted HTTPS with authenticated role-level database checks.
                </p>
              </div>
            </div>
          )}

          {activeDoc === 'grievance' && (
            <div className="space-y-4">
              <div className="p-5 bg-[var(--paper)] border border-[var(--rule)] space-y-3">
                <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                  {config.grievanceOfficerRole || 'Designated Grievance Officer'}
                </div>
                <h3 className="font-serif-editorial text-2xl m-0">
                  {config.grievanceOfficerName}
                </h3>
                <div className="text-[13px] space-y-1">
                  <div>
                    <span className="lbl text-[9px] text-[var(--muted)] mr-2">Contact Email:</span>
                    <a
                      href={`mailto:${config.grievanceOfficerEmail}`}
                      className="text-[var(--cobalt)] underline font-medium"
                    >
                      {config.grievanceOfficerEmail}
                    </a>
                  </div>
                  <div className="text-[var(--muted)]">{config.grievanceResponseWindow}</div>
                </div>
              </div>
              <p className="text-[12.5px] leading-relaxed text-[var(--muted)] m-0">
                For copyright, billing, order fulfillment, privacy, or data-deletion escalations, write directly to the grievance desk above or submit a tracked Data Deletion Request.
              </p>
            </div>
          )}

          {activeDoc === 'consent' && (
            <div className="space-y-4">
              <p className="text-[13px] text-[var(--muted)] m-0">
                Manage or withdraw your optional analytics and marketing preferences below at any time.
              </p>

              <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-medium text-[13.5px]">Essential Security &amp; Cart Cookies</div>
                    <div className="text-[12px] text-[var(--muted)]">
                      Required for sign-in session, checkout flow, and protected library access.
                    </div>
                  </div>
                  <span className="lbl text-[9.5px] text-[var(--cobalt)]">Always On</span>
                </div>

                <label className="p-4 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="font-medium text-[13.5px]">Storefront Analytics</div>
                    <div className="text-[12px] text-[var(--muted)]">
                      Logs anonymized page &amp; product counts only when enabled here.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={analytics}
                    onChange={(e) => setAnalytics(e.target.checked)}
                    className="w-4 h-4 accent-[var(--cobalt)]"
                  />
                </label>

                <label className="p-4 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="font-medium text-[13.5px]">Optional Marketing Communications</div>
                    <div className="text-[12px] text-[var(--muted)]">
                      Receive optional updates about new editions. Uncheck at any time to withdraw.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={marketing}
                    onChange={(e) => setMarketing(e.target.checked)}
                    className="w-4 h-4 accent-[var(--cobalt)]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={consentSaving}
                  onClick={() => void handleSaveConsent()}
                  className="h-9 px-5 bg-[var(--ink)] text-[var(--paper)] border border-[var(--ink)] lbl text-[10px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)]"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{consentSaving ? 'Saving...' : 'Save & Log Consent Preferences'}</span>
                </button>
                <button
                  type="button"
                  disabled={consentSaving}
                  onClick={() => {
                    setAnalytics(false);
                    setMarketing(false);
                  }}
                  className="h-9 px-4 bg-transparent text-[var(--vermilion)] border border-[var(--vermilion)]/50 lbl text-[10px] cursor-pointer hover:bg-[var(--vermilion)] hover:text-white transition-colors"
                >
                  Withdraw Optional Consent
                </button>
              </div>
            </div>
          )}

          {activeDoc === 'deletion' && (
            <form onSubmit={handleSubmitDeletion} className="space-y-4">
              <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--muted)]">
                Request removal of your personal customer profile, optional uploads, and messaging history. Verified financial order records may be anonymized or retained solely as required for statutory accounting compliance.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">Full Name</span>
                  <input
                    type="text"
                    required
                    value={delName}
                    onChange={(e) => setDelName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">Account Email</span>
                  <input
                    type="email"
                    required
                    value={delEmail}
                    onChange={(e) => setDelEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="lbl text-[9.5px] text-[var(--muted)]">Reason or Scope (Optional)</span>
                <textarea
                  rows={3}
                  value={delReason}
                  onChange={(e) => setDelReason(e.target.value)}
                  placeholder="Specify whether you want complete account deletion or removal of specific enquiry/AI records..."
                  className="w-full p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                />
              </label>

              {delError && (
                <div role="alert" className="text-[12.5px] text-[var(--vermilion)]">
                  {delError}
                </div>
              )}
              {delResultCode && (
                <div role="status" className="p-3 bg-[var(--paper)] border border-[var(--cobalt)] text-[12.5px] text-[var(--cobalt)]">
                  Data Deletion Request <strong>{delResultCode}</strong> has been logged for Admin compliance review.
                </div>
              )}

              <button
                type="submit"
                disabled={delSubmitting}
                className="h-10 px-5 bg-[var(--vermilion)] text-white border border-[var(--vermilion)] lbl text-[10px] inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{delSubmitting ? 'Submitting...' : 'Submit Data Deletion Request'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
