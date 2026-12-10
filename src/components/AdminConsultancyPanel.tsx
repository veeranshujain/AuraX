import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  FileUp,
  Image as ImageIcon,
  Lock,
  Mail,
  RefreshCw,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { type SiteContent, validateSafeImageUrl } from '../data/products';
import {
  type ConsultancyConfig,
  DEFAULT_CONSULTANCY_CONFIG,
  formatReadableConsultancyDate,
  normalizeConsultancyConfig,
} from '../data/upgradeDefaults';
import { compressImageToWebpDataUrl } from '../utils/imageOptimize';
import type { CmsWriteResult } from '../utils/supabaseCms';
import {
  type ConsultancyBookingRecord,
  type ConsultancyEnquiryRecord,
  adminListConsultancyRecords,
  adminUpdateConsultancyBooking,
  adminUpdateConsultancyEnquiry,
  adminUploadConsultancyEbook,
} from '../utils/siteHub';
import { formatFileSizeLabel, formatInrAmount } from '../utils/supabaseOrders';

interface AdminConsultancyPanelProps {
  siteContent: SiteContent;
  onUpdateSiteContent: (content: SiteContent) => Promise<CmsWriteResult>;
}

export const AdminConsultancyPanel: React.FC<AdminConsultancyPanelProps> = ({
  siteContent,
  onUpdateSiteContent,
}) => {
  const [subTab, setSubTab] = useState<'SETTINGS' | 'BOOKINGS' | 'ENQUIRIES'>('SETTINGS');
  const [draft, setDraft] = useState<ConsultancyConfig>(() =>
    normalizeConsultancyConfig(siteContent.consultancy),
  );
  const [avatarImgBroken, setAvatarImgBroken] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const [bookings, setBookings] = useState<ConsultancyBookingRecord[]>([]);
  const [enquiries, setEnquiries] = useState<ConsultancyEnquiryRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bookingEdits, setBookingEdits] = useState<
    Record<
      string,
      {
        paymentStatus: ConsultancyBookingRecord['payment_status'];
        paymentReference: string;
        sessionStatus: ConsultancyBookingRecord['session_status'];
        sessionInstructions: string;
        ebookDeliveryStatus: ConsultancyBookingRecord['ebook_delivery_status'];
      }
    >
  >({});

  const [enquiryEdits, setEnquiryEdits] = useState<
    Record<
      string,
      {
        status: ConsultancyEnquiryRecord['status'];
        adminNotes: string;
      }
    >
  >({});

  useEffect(() => {
    setDraft(normalizeConsultancyConfig(siteContent.consultancy));
    setAvatarImgBroken(false);
  }, [siteContent.consultancy]);

  const loadRecords = useCallback(async () => {
    setLoadingRecords(true);
    setError('');
    const res = await adminListConsultancyRecords();
    setLoadingRecords(false);
    if (!res.ok) {
      setError(
        res.error ||
          'Failed to load consultancy bookings & enquiries. Ensure migration 20261208000001 and admin-orders are deployed.',
      );
      return;
    }
    const nextBookings = res.bookings || [];
    const nextEnquiries = res.enquiries || [];
    setBookings(nextBookings);
    setEnquiries(nextEnquiries);
  }, []);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleAvatarFileUpload = async (file: File) => {
    setError('');
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif'];
    if (file.type && !allowedTypes.includes(file.type.toLowerCase())) {
      setError('Please select a PNG, JPEG, WebP, GIF, or AVIF image for the consultant avatar.');
      return;
    }
    setUploadingAvatar(true);
    try {
      const webpDataUrl = await compressImageToWebpDataUrl(file, 640, 0.88);
      const check = validateSafeImageUrl(webpDataUrl);
      if (!check.valid || !check.normalized) {
        setError(check.error || 'Could not process the selected profile photo.');
        return;
      }
      setAvatarImgBroken(false);
      setDraft((prev) => ({
        ...prev,
        consultantAvatarMode: 'photo',
        consultantAvatarUrl: check.normalized,
      }));
      setNotice('Profile photo loaded. Click "Save & Publish Consultancy" to publish it live.');
      window.setTimeout(() => setNotice(''), 4000);
    } catch {
      setError('Failed to process the uploaded profile photo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const avatarMode = draft.consultantAvatarMode === 'photo' ? 'photo' : 'initials';
    const avatarCheck = validateSafeImageUrl(draft.consultantAvatarUrl);
    if (!avatarCheck.valid) {
      setError(avatarCheck.error || 'Invalid consultant profile photo URL.');
      return;
    }
    if (avatarMode === 'photo' && !avatarCheck.normalized) {
      setError(
        'Please upload a profile photo or enter a valid image URL, or switch Avatar Display Mode to Initials.',
      );
      return;
    }

    const cleanInitials =
      (draft.consultantInitials || '').trim().replace(/\s+/g, '').slice(0, 4).toUpperCase() ||
      'BL';

    setSavingSettings(true);
    const nextCfg: ConsultancyConfig = {
      ...draft,
      consultantAvatarMode: avatarMode,
      consultantInitials: cleanInitials,
      consultantAvatarUrl: avatarCheck.normalized,
      availableDates:
        Array.isArray(draft.availableDates) && draft.availableDates.length > 0
          ? draft.availableDates
          : DEFAULT_CONSULTANCY_CONFIG.availableDates,
      availableTimeSlots:
        Array.isArray(draft.availableTimeSlots) && draft.availableTimeSlots.length > 0
          ? draft.availableTimeSlots
          : DEFAULT_CONSULTANCY_CONFIG.availableTimeSlots,
      durationMinutes: Math.max(15, Math.min(240, Math.round(Number(draft.durationMinutes) || 45))),
      feeInr: Math.max(0, Math.round(Number(draft.feeInr) || 0)),
      socialProofCount: Math.max(0, Math.round(Number(draft.socialProofCount) || 0)),
    };

    const res = await onUpdateSiteContent({
      ...siteContent,
      consultancy: nextCfg,
    });
    setSavingSettings(false);
    if (!res.ok) {
      setError(res.error || 'Failed to save consultancy settings.');
      return;
    }
    setSettingsSaved(true);
    window.setTimeout(() => setSettingsSaved(false), 3000);
  };

  const handleUploadPersonalizedEbook = async (bookingId: string, file: File) => {
    setError('');
    setBusyId(`ebook:${bookingId}`);
    const res = await adminUploadConsultancyEbook(bookingId, file);
    setBusyId(null);
    if (!res.ok) {
      setError(res.error || 'Failed to upload personalized ebook.');
      return;
    }
    setNotice(`Attached private personalized ebook "${file.name}" to booking.`);
    window.setTimeout(() => setNotice(''), 4000);
    await loadRecords();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5" />
            <span>1:1 Personal Consultancy Studio &amp; Private Ebook Delivery</span>
          </div>
          <p className="text-[12.5px] text-[var(--muted)] m-0 mt-0.5 max-w-2xl">
            Configure consultant profile avatar, fees, automatic daily booking rules, manual social-proof count, manage booking confirmations, and upload private personalized ebooks.
          </p>
        </div>

        <button
          type="button"
          disabled={loadingRecords}
          onClick={() => void loadRecords()}
          className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
        >
          <RefreshCw className={`w-3 h-3 ${loadingRecords ? 'animate-spin' : ''}`} />
          <span>Refresh Bookings</span>
        </button>
      </div>

      <div className="flex flex-wrap border border-[var(--rule)] bg-[var(--sheet)]">
        {(
          [
            { id: 'SETTINGS', label: 'Consultancy Settings & Social Proof', icon: Calendar },
            { id: 'BOOKINGS', label: `Bookings & Private Ebooks (${bookings.length})`, icon: Lock },
            { id: 'ENQUIRIES', label: `Enquiries (${enquiries.length})`, icon: Mail },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`h-9 px-3.5 lbl text-[9.5px] border-0 border-r border-[var(--rule-soft)] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                subTab === t.id
                  ? 'bg-[var(--cobalt)] text-white'
                  : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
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

      {notice && (
        <div
          role="status"
          className="p-3 bg-[var(--sheet)] border border-[#173A2B] text-[12px] text-[#173A2B] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* SETTINGS */}
      {subTab === 'SETTINGS' && (
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3">
            <label className="inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enabled !== false}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              />
              <span>Enable 1:1 Personal Consultancy section on storefront</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Consultant Full Name
                </label>
                <input
                  type="text"
                  value={draft.consultantName}
                  onChange={(e) => setDraft({ ...draft, consultantName: e.target.value })}
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Designation / Title
                </label>
                <input
                  type="text"
                  value={draft.consultantDesignation}
                  onChange={(e) => setDraft({ ...draft, consultantDesignation: e.target.value })}
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Consultant Contact Email
                </label>
                <input
                  type="email"
                  value={draft.consultantEmail}
                  onChange={(e) => setDraft({ ...draft, consultantEmail: e.target.value })}
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Initials Badge Text (Default: BL)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={draft.consultantInitials ?? 'BL'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      consultantInitials: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 4),
                    })
                  }
                  placeholder="BL"
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] uppercase font-mono tracking-wider"
                />
              </div>
            </div>

            {/* Editable Consultant Avatar Controls (Initials vs Profile Photo) */}
            {(() => {
              const previewUrlCheck = validateSafeImageUrl(draft.consultantAvatarUrl);
              const hasValidPreviewPhoto =
                previewUrlCheck.valid && Boolean(previewUrlCheck.normalized) && !avatarImgBroken;
              const showingPhoto = draft.consultantAvatarMode === 'photo' && hasValidPreviewPhoto;
              const previewInitials =
                (draft.consultantInitials || '').trim().toUpperCase().slice(0, 4) || 'BL';

              return (
                <div className="p-3.5 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="lbl text-[10px] text-[var(--cobalt)]">
                      Consultant Avatar ({draft.consultantName || 'Dr. Bharti Lodhi'})
                    </div>
                    <div className="inline-flex border border-[var(--rule-soft)] bg-[var(--paper)]">
                      <button
                        type="button"
                        onClick={() => setDraft({ ...draft, consultantAvatarMode: 'initials' })}
                        className={`h-7 px-3 lbl text-[9px] border-0 cursor-pointer transition-colors ${
                          draft.consultantAvatarMode !== 'photo'
                            ? 'bg-[var(--cobalt)] text-white'
                            : 'bg-transparent text-[var(--ink)] hover:bg-[var(--sheet)]'
                        }`}
                      >
                        Initials Badge
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft({ ...draft, consultantAvatarMode: 'photo' })}
                        className={`h-7 px-3 lbl text-[9px] border-0 border-l border-[var(--rule-soft)] cursor-pointer transition-colors ${
                          draft.consultantAvatarMode === 'photo'
                            ? 'bg-[var(--cobalt)] text-white'
                            : 'bg-transparent text-[var(--ink)] hover:bg-[var(--sheet)]'
                        }`}
                      >
                        Profile Photo
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="shrink-0 flex items-center gap-3">
                      {showingPhoto ? (
                        <img
                          src={previewUrlCheck.normalized}
                          alt={draft.consultantName || 'Dr. Bharti Lodhi'}
                          onError={() => setAvatarImgBroken(true)}
                          className="w-16 h-16 object-cover border border-[var(--rule)] bg-[var(--paper)]"
                        />
                      ) : (
                        <div
                          aria-label="Consultant initials avatar preview"
                          className="w-16 h-16 bg-[#171614] text-[#E7C983] border border-[#D8B66B]/60 flex items-center justify-center font-serif-editorial text-2xl"
                        >
                          {previewInitials}
                        </div>
                      )}
                      <div className="text-[11.5px] text-[var(--muted)] sm:hidden">
                        Live preview ({draft.consultantAvatarMode === 'photo' ? 'Photo mode' : 'Initials mode'})
                      </div>
                    </div>

                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="h-8 px-3 bg-[var(--ink)] text-[var(--paper)] lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] transition-colors">
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>
                            {uploadingAvatar
                              ? 'Optimizing Photo...'
                              : draft.consultantAvatarUrl
                                ? 'Replace Photo'
                                : 'Upload Profile Photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                            disabled={uploadingAvatar}
                            className="sr-only"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) void handleAvatarFileUpload(f);
                            }}
                          />
                        </label>

                        {draft.consultantAvatarUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setAvatarImgBroken(false);
                              setDraft({
                                ...draft,
                                consultantAvatarUrl: '',
                                consultantAvatarMode: 'initials',
                              });
                            }}
                            className="h-8 px-3 bg-transparent border border-[var(--vermilion)]/60 text-[var(--vermilion)] lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--vermilion)] hover:text-white transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove Photo</span>
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="lbl text-[9px] text-[var(--muted)] block mb-1">
                          Or Paste Profile Photo URL (HTTPS or /assets/...)
                        </label>
                        <input
                          type="text"
                          value={draft.consultantAvatarUrl.startsWith('data:') ? '' : draft.consultantAvatarUrl}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAvatarImgBroken(false);
                            setDraft({
                              ...draft,
                              consultantAvatarUrl: val,
                              consultantAvatarMode: val.trim() ? 'photo' : draft.consultantAvatarMode,
                            });
                          }}
                          placeholder={
                            draft.consultantAvatarUrl.startsWith('data:')
                              ? 'Uploaded photo stored in CMS (paste URL here to replace)'
                              : 'https://...'
                          }
                          className="w-full h-8 px-2.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px]"
                        />
                      </div>

                      {draft.consultantAvatarMode === 'photo' && !hasValidPreviewPhoto && (
                        <div className="text-[11.5px] text-[var(--vermilion)]">
                          {draft.consultantAvatarUrl
                            ? previewUrlCheck.error || 'Selected photo could not be loaded; upload a photo or switch to Initials Badge.'
                            : 'Upload a profile photo or paste a valid URL, or switch to Initials Badge.'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Consultant Bio
              </label>
              <textarea
                rows={3}
                value={draft.consultantBio}
                onChange={(e) => setDraft({ ...draft, consultantBio: e.target.value })}
                className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Session Duration (mins)
                </label>
                <input
                  type="number"
                  min={15}
                  max={240}
                  value={draft.durationMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, durationMinutes: Number(e.target.value) || 45 })
                  }
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Consultancy Fee (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.feeInr}
                  onChange={(e) => setDraft({ ...draft, feeInr: Number(e.target.value) || 0 })}
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                  Availability Days Label
                </label>
                <input
                  type="text"
                  value={draft.availableDaysLabel}
                  onChange={(e) => setDraft({ ...draft, availableDaysLabel: e.target.value })}
                  className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
                />
              </div>
            </div>

            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Test Payment Link (Optional HTTPS URL)
              </label>
              <input
                type="url"
                value={draft.paymentLink}
                onChange={(e) => setDraft({ ...draft, paymentLink: e.target.value })}
                placeholder="https://..."
                className="w-full h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px]"
              />
            </div>

            <div className="p-3.5 bg-[var(--sheet)] border border-[var(--rule-soft)] space-y-1">
              <div className="lbl text-[10px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>Automatic Rolling 365-Day Date &amp; Customer Local Time Selection Active</span>
              </div>
              <p className="text-[12px] text-[var(--muted)] m-0 leading-relaxed">
                Customers can choose any upcoming date from today through the next 365 days and pick their preferred session time in their local timezone. Submitted requests arrive as <strong>Pending Confirmation</strong> under the Bookings tab.
              </p>
            </div>

            <div className="p-3.5 bg-[var(--sheet)] border border-[var(--cobalt)]/35 space-y-2">
              <div className="lbl text-[10px] text-[var(--cobalt)]">
                Editable Social-Proof Line (Manual Only · Never Auto-Overwritten by Bookings)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                    Displayed Count (X)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.socialProofCount}
                    onChange={(e) =>
                      setDraft({ ...draft, socialProofCount: Number(e.target.value) || 0 })
                    }
                    className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="lbl text-[9.5px] text-[var(--muted)] block mb-1">
                    Social Proof Text After &ldquo;{draft.socialProofCount}+&rdquo;
                  </label>
                  <input
                    type="text"
                    value={draft.socialProofLabel}
                    onChange={(e) => setDraft({ ...draft, socialProofLabel: e.target.value })}
                    className="w-full h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="lbl text-[10px] text-[var(--muted)] block mb-1">
                Booking &amp; Session Instructions
              </label>
              <textarea
                rows={2}
                value={draft.instructions}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
                className="w-full p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px]"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={savingSettings}
              className="h-10 px-6 bg-[var(--cobalt)] text-white lbl border-0 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
            >
              {savingSettings ? 'Saving Consultancy Settings...' : 'Save & Publish Consultancy'}
            </button>
            {settingsSaved && (
              <span className="lbl text-[var(--cobalt)]">Consultancy settings updated live!</span>
            )}
          </div>
        </form>
      )}

      {/* BOOKINGS + PRIVATE PERSONALIZED EBOOK DELIVERY */}
      {subTab === 'BOOKINGS' && (
        <div className="space-y-3">
          {bookings.length === 0 ? (
            <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--muted)]">
              No 1:1 consultancy bookings yet.
            </div>
          ) : (
            bookings.map((b) => {
              const edit = bookingEdits[b.id] || {
                paymentStatus: b.payment_status,
                paymentReference: b.payment_reference || '',
                sessionStatus: b.session_status,
                sessionInstructions: b.session_instructions || '',
                ebookDeliveryStatus: b.ebook_delivery_status,
              };
              const setEdit = (patch: Partial<typeof edit>) =>
                setBookingEdits((prev) => ({
                  ...prev,
                  [b.id]: { ...edit, ...patch },
                }));
              return (
                <div
                  key={b.id}
                  className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--cobalt)]">
                          {b.booking_code}
                        </span>
                        <strong className="text-[13.5px]">{b.topic}</strong>
                        <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule)]">
                          Payment: {b.payment_status}
                        </span>
                        <span
                          className={`lbl text-[8.5px] px-1.5 py-0.5 border ${
                            b.session_status === 'confirmed'
                              ? 'border-[#173A2B] text-[#173A2B] bg-[#173A2B]/5'
                              : b.session_status === 'pending'
                                ? 'border-[var(--cobalt)] text-[var(--cobalt)]'
                                : 'border-[var(--rule-soft)]'
                          }`}
                        >
                          {b.session_status === 'pending'
                            ? 'Pending Confirmation'
                            : b.session_status === 'confirmed'
                              ? 'Confirmed Appointment'
                              : `Session: ${b.session_status}`}
                        </span>
                      </div>
                      <div className="text-[12px] text-[var(--muted)]">
                        {b.customer_name} ({b.customer_email}) ·{' '}
                        <span className="text-[var(--ink)] font-medium">
                          {b.session_status === 'confirmed'
                            ? 'Confirmed Date & Time:'
                            : 'Requested Date & Time:'}{' '}
                          {formatReadableConsultancyDate(b.session_date)} · {b.session_slot}
                        </span>{' '}
                        · {formatInrAmount(b.fee_inr)}
                      </div>
                    </div>
                  </div>

                  <p className="text-[12px] text-[var(--ink)] m-0 p-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)]">
                    {b.problem_statement}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <select
                      value={edit.paymentStatus}
                      onChange={(e) =>
                        setEdit({
                          paymentStatus: e.target.value as ConsultancyBookingRecord['payment_status'],
                        })
                      }
                      aria-label={`Payment status for ${b.booking_code}`}
                      className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                    >
                      <option value="pending">Payment: Pending</option>
                      <option value="paid">Payment: Paid</option>
                      <option value="cancelled">Payment: Cancelled</option>
                    </select>
                    <input
                      type="text"
                      value={edit.paymentReference}
                      onChange={(e) => setEdit({ paymentReference: e.target.value })}
                      placeholder="Test Payment Reference"
                      className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                    />
                    <select
                      value={edit.sessionStatus}
                      onChange={(e) =>
                        setEdit({
                          sessionStatus: e.target.value as ConsultancyBookingRecord['session_status'],
                        })
                      }
                      aria-label={`Session status for ${b.booking_code}`}
                      className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                    >
                      <option value="pending">Session: Pending Confirmation</option>
                      <option value="confirmed">Session: Confirmed Appointment</option>
                      <option value="completed">Session: Completed</option>
                      <option value="cancelled">Session: Cancelled</option>
                    </select>
                    <select
                      value={edit.ebookDeliveryStatus}
                      onChange={(e) =>
                        setEdit({
                          ebookDeliveryStatus: e.target
                            .value as ConsultancyBookingRecord['ebook_delivery_status'],
                        })
                      }
                      aria-label={`Ebook status for ${b.booking_code}`}
                      className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                    >
                      <option value="pending">Ebook: Pending</option>
                      <option value="ready">Ebook: Ready</option>
                      <option value="delivered">Ebook: Delivered</option>
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={edit.sessionInstructions}
                      onChange={(e) => setEdit({ sessionInstructions: e.target.value })}
                      placeholder="Meeting instructions / prep notes visible only to this booking customer..."
                      className="flex-1 h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                    />
                    <button
                      type="button"
                      disabled={busyId === `save:${b.id}`}
                      onClick={async () => {
                        setError('');
                        setBusyId(`save:${b.id}`);
                        const res = await adminUpdateConsultancyBooking({
                          bookingId: b.id,
                          paymentStatus: edit.paymentStatus,
                          paymentReference: edit.paymentReference.trim() || null,
                          sessionStatus: edit.sessionStatus,
                          sessionInstructions: edit.sessionInstructions.trim() || null,
                          ebookDeliveryStatus: edit.ebookDeliveryStatus,
                        });
                        setBusyId(null);
                        if (!res.ok) {
                          setError(res.error || 'Failed to update consultancy booking.');
                          return;
                        }
                        setNotice(`Saved booking ${b.booking_code}.`);
                        window.setTimeout(() => setNotice(''), 3000);
                        await loadRecords();
                      }}
                      className="h-8 px-4 bg-[var(--cobalt)] text-white border-0 lbl text-[9.5px] cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 shrink-0"
                    >
                      {busyId === `save:${b.id}` ? 'Saving...' : 'Save Booking'}
                    </button>
                  </div>

                  {/* Private Personalized Ebook Upload */}
                  <div className="p-3 bg-[var(--sheet)] border border-[var(--cobalt)]/35 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="text-[12px] min-w-0">
                      <div className="lbl text-[9.5px] text-[var(--cobalt)] inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        <span>Private Personalized Ebook (Owner-Only Vault Delivery)</span>
                      </div>
                      <div className="text-[11.5px] text-[var(--muted)] mt-0.5 truncate">
                        {b.ebook_file_name
                          ? `${b.ebook_file_name}${
                              b.ebook_file_size_bytes
                                ? ` · ${formatFileSizeLabel(b.ebook_file_size_bytes)}`
                                : ''
                            } · Status: ${b.ebook_delivery_status}`
                          : 'No personalized ebook uploaded yet.'}
                      </div>
                    </div>

                    <label className="h-8 px-3 bg-[var(--ink)] text-[var(--paper)] lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] transition-colors shrink-0">
                      {busyId === `ebook:${b.id}` ? (
                        <>
                          <Upload className="w-3 h-3 animate-pulse" />
                          <span>Uploading...</span>
                        </>
                      ) : (
                        <>
                          <FileUp className="w-3 h-3" />
                          <span>{b.ebook_file_name ? 'Replace Private Ebook' : 'Upload Private Ebook'}</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept=".pdf,.zip,.epub,application/pdf,application/zip"
                        disabled={busyId === `ebook:${b.id}`}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleUploadPersonalizedEbook(b.id, f);
                        }}
                      />
                    </label>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ENQUIRIES */}
      {subTab === 'ENQUIRIES' && (
        <div className="space-y-3">
          {enquiries.length === 0 ? (
            <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--muted)]">
              No consultancy enquiries submitted yet.
            </div>
          ) : (
            enquiries.map((enq) => {
              const edit = enquiryEdits[enq.id] || {
                status: enq.status,
                adminNotes: enq.admin_notes || '',
              };
              const setEdit = (patch: Partial<typeof edit>) =>
                setEnquiryEdits((prev) => ({ ...prev, [enq.id]: { ...edit, ...patch } }));
              return (
                <div
                  key={enq.id}
                  className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="text-[13.5px]">{enq.topic}</strong> ·{' '}
                      <span className="text-[12px] text-[var(--muted)]">
                        {enq.full_name} ({enq.email}
                        {enq.phone_optional ? ` · ${enq.phone_optional}` : ''})
                      </span>
                    </div>
                    <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule)]">
                      {enq.status}
                    </span>
                  </div>
                  {(enq.preferred_date || enq.preferred_slot) && (
                    <div className="text-[11.5px] text-[var(--cobalt)]">
                      Preferred: {enq.preferred_date || 'Flexible'} {enq.preferred_slot || ''}
                    </div>
                  )}
                  <p className="text-[12px] text-[var(--ink)] m-0 bg-[var(--sheet)] p-2.5 border border-[var(--rule-soft)]">
                    {enq.problem_statement}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={edit.status}
                      onChange={(e) =>
                        setEdit({
                          status: e.target.value as ConsultancyEnquiryRecord['status'],
                        })
                      }
                      aria-label={`Enquiry status for ${enq.full_name}`}
                      className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                    >
                      <option value="open">Open</option>
                      <option value="reviewed">Reviewed</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="archived">Archived</option>
                    </select>
                    <input
                      type="text"
                      value={edit.adminNotes}
                      onChange={(e) => setEdit({ adminNotes: e.target.value })}
                      placeholder="Internal admin follow-up note"
                      className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                    />
                    <button
                      type="button"
                      disabled={busyId === `enq:${enq.id}`}
                      onClick={async () => {
                        setError('');
                        setBusyId(`enq:${enq.id}`);
                        const res = await adminUpdateConsultancyEnquiry({
                          enquiryId: enq.id,
                          enquiryStatus: edit.status,
                          adminNotes: edit.adminNotes.trim() || null,
                        });
                        setBusyId(null);
                        if (!res.ok) {
                          setError(res.error || 'Failed to update enquiry.');
                          return;
                        }
                        setNotice('Saved consultancy enquiry status.');
                        window.setTimeout(() => setNotice(''), 3000);
                        await loadRecords();
                      }}
                      className="h-8 px-3 bg-[var(--cobalt)] text-white border-0 lbl text-[9.5px] cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
                    >
                      {busyId === `enq:${enq.id}` ? 'Saving...' : 'Save Enquiry'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
