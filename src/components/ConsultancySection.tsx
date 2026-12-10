import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  type ConsultancyConfig,
  DEFAULT_CONSULTANCY_CONFIG,
  addLocalDays,
  formatLocalYmd,
  formatReadableConsultancyDate,
  getConsultancyDateBounds,
  getConsultancyTimeOptions,
  getLocalTimezoneInfo,
  normalizeConsultancyConfig,
} from '../data/upgradeDefaults';
import { formatInrPrice, validateSafeImageUrl } from '../data/products';
import {
  type ConsultancyBookingRecord,
  createConsultancyBooking,
  submitConsultancyEnquiry,
} from '../utils/siteHub';
import { CustomerUser } from '../utils/storage';
import {
  AnimatedHairline,
  InteractiveTiltSurface,
  RevealBlock,
} from './CinematicMotion';

interface ConsultancySectionProps {
  config?: ConsultancyConfig;
  user: CustomerUser | null;
  onRequestLogin: () => void;
  onOpenLibraryConsultancy: () => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
}

const SUBMITTED_CONFIRMATION_MESSAGE =
  'Your preferred session date and time have been submitted successfully. Our team will arrange your session accordingly. If any scheduling issue arises from our side, we may contact you to coordinate a revised time.';

export const ConsultancySection: React.FC<ConsultancySectionProps> = ({
  config = DEFAULT_CONSULTANCY_CONFIG,
  user,
  onRequestLogin,
  onOpenLibraryConsultancy,
  onNotify,
}) => {
  const normalizedCfg = useMemo(() => normalizeConsultancyConfig(config), [config]);
  const [mode, setMode] = useState<'BOOK' | 'ENQUIRY'>('BOOK');
  const [avatarImgBroken, setAvatarImgBroken] = useState(false);

  // Track current calendar day in visitor's local timezone so date bounds roll forward automatically every day
  const [todayKey, setTodayKey] = useState(() => formatLocalYmd(new Date()));

  useEffect(() => {
    const syncDay = () => {
      const current = formatLocalYmd(new Date());
      setTodayKey((prev) => (prev === current ? prev : current));
    };
    const interval = window.setInterval(syncDay, 60_000);
    window.addEventListener('focus', syncDay);
    document.addEventListener('visibilitychange', syncDay);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncDay);
      document.removeEventListener('visibilitychange', syncDay);
    };
  }, []);

  useEffect(() => {
    setAvatarImgBroken(false);
  }, [normalizedCfg.consultantAvatarUrl, normalizedCfg.consultantAvatarMode]);

  const dateBounds = useMemo(() => getConsultancyDateBounds(new Date()), [todayKey]);
  const tzInfo = useMemo(() => getLocalTimezoneInfo(), [todayKey]);

  const [fullName, setFullName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phoneOptional, setPhoneOptional] = useState('');
  const [topic, setTopic] = useState('');
  const [problemStatement, setProblemStatement] = useState('');

  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    const today = formatLocalYmd(now);
    const todaySlots = getConsultancyTimeOptions(normalizedCfg.durationMinutes, today, now);
    return todaySlots.length > 0 ? today : formatLocalYmd(addLocalDays(now, 1));
  });

  const timeOptions = useMemo(
    () => getConsultancyTimeOptions(normalizedCfg.durationMinutes, selectedDate, new Date()),
    [normalizedCfg.durationMinutes, selectedDate, todayKey],
  );

  const [selectedSlot, setSelectedSlot] = useState(() => {
    const now = new Date();
    const today = formatLocalYmd(now);
    const todaySlots = getConsultancyTimeOptions(normalizedCfg.durationMinutes, today, now);
    const initDate = todaySlots.length > 0 ? today : formatLocalYmd(addLocalDays(now, 1));
    const opts =
      todaySlots.length > 0
        ? todaySlots
        : getConsultancyTimeOptions(normalizedCfg.durationMinutes, initDate, now);
    const preferred10Am = opts.find((o) => o.startMinutes === 600);
    return preferred10Am?.slotValue || opts[0]?.slotValue || '';
  });

  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedBooking, setSubmittedBooking] = useState<ConsultancyBookingRecord | null>(null);
  const [enquirySuccess, setEnquirySuccess] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName((prev) => prev || user.name);
      setEmail((prev) => prev || user.email);
    }
  }, [user]);

  useEffect(() => {
    setSelectedDate((prev) => {
      if (!prev || prev < dateBounds.minDate) {
        const now = new Date();
        const todaySlots = getConsultancyTimeOptions(
          normalizedCfg.durationMinutes,
          dateBounds.minDate,
          now,
        );
        return todaySlots.length > 0
          ? dateBounds.minDate
          : formatLocalYmd(addLocalDays(now, 1));
      }
      if (prev > dateBounds.maxDate) {
        return dateBounds.maxDate;
      }
      return prev;
    });
  }, [dateBounds.minDate, dateBounds.maxDate, normalizedCfg.durationMinutes]);

  useEffect(() => {
    if (timeOptions.length === 0) {
      if (selectedSlot !== '') setSelectedSlot('');
      return;
    }
    const stillValid = timeOptions.some((o) => o.slotValue === selectedSlot);
    if (!stillValid) {
      const preferred10Am = timeOptions.find((o) => o.startMinutes === 600);
      setSelectedSlot(preferred10Am?.slotValue || timeOptions[0].slotValue);
    }
  }, [timeOptions, selectedSlot]);

  if (!normalizedCfg.enabled) return null;

  const isValidPaymentUrl = (() => {
    const raw = (normalizedCfg.paymentLink || '').trim();
    if (!raw) return false;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;

    setErrorMsg(null);
    setEnquirySuccess(false);

    if (mode === 'BOOK' && !user) {
      onRequestLogin();
      return;
    }

    if (!topic.trim()) {
      setErrorMsg('Please enter the focus topic for your session or enquiry.');
      return;
    }
    if (problemStatement.trim().length < 10) {
      setErrorMsg('Please describe your personal question or goal in at least 10 characters.');
      return;
    }

    if (selectedDate && (selectedDate < dateBounds.minDate || selectedDate > dateBounds.maxDate)) {
      setErrorMsg(
        `Please select a date between ${dateBounds.minDisplay} and ${dateBounds.maxDisplay}.`,
      );
      return;
    }

    if (mode === 'BOOK' && (!selectedDate || !selectedSlot)) {
      setErrorMsg('Please choose an upcoming date and your preferred session time.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      if (mode === 'ENQUIRY') {
        const res = await submitConsultancyEnquiry({
          fullName: fullName.trim(),
          email: email.trim(),
          phoneOptional: phoneOptional.trim() || undefined,
          topic: topic.trim(),
          problemStatement: problemStatement.trim(),
          preferredDate: selectedDate || undefined,
          preferredSlot: selectedSlot || undefined,
        });
        if (!res.ok) {
          setErrorMsg(res.error || 'Could not submit enquiry.');
          return;
        }
        setEnquirySuccess(true);
        setTopic('');
        setProblemStatement('');
        onNotify?.('Your personal consultancy enquiry has been submitted.');
        return;
      }

      const res = await createConsultancyBooking({
        customerName: fullName.trim() || user?.name || 'Member',
        customerEmail: email.trim() || user?.email || '',
        topic: topic.trim(),
        problemStatement: problemStatement.trim(),
        sessionDate: selectedDate,
        sessionSlot: selectedSlot,
        paymentReference: paymentRef.trim() || undefined,
      });
      if (!res.ok || !res.booking) {
        setErrorMsg(res.error || 'Unable to submit booking request.');
        return;
      }
      setSubmittedBooking(res.booking);
      setTopic('');
      setProblemStatement('');
      setPaymentRef('');
      onNotify?.(
        `Preferred slot request ${res.booking.booking_code} submitted (Pending confirmation). Track it inside My Digital Library.`,
      );
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  const avatarCheck = validateSafeImageUrl(normalizedCfg.consultantAvatarUrl);
  const showAvatarPhoto =
    normalizedCfg.consultantAvatarMode === 'photo' &&
    avatarCheck.valid &&
    Boolean(avatarCheck.normalized) &&
    !avatarImgBroken;

  return (
    <section
      id="consultancy"
      aria-label="1:1 Personal Consultancy"
      className="max-w-[1380px] mx-auto px-5 sm:px-8 pt-20 pb-20 border-t border-[var(--rule-soft)]"
    >
      <RevealBlock>
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8">
          <div>
            <p className="lbl text-[var(--cobalt)] mb-2 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5" />
              <span>{normalizedCfg.sectionEyebrow || DEFAULT_CONSULTANCY_CONFIG.sectionEyebrow}</span>
            </p>
            <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0">
              {normalizedCfg.sectionHeading || '1:1 Personal Consultancy'}
            </h2>
          </div>
          <p className="text-[13.5px] leading-relaxed text-[var(--muted)] max-w-lg m-0">
            {normalizedCfg.sectionSubheading}
          </p>
        </div>
        <AnimatedHairline />
      </RevealBlock>

      {/* Social Proof Highlight Strip (Admin-editable X counter) */}
      <RevealBlock delay={0.05} yOffset={16}>
        <div className="mt-6 p-4 sm:px-6 bg-[var(--sheet)] border border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="font-serif-editorial text-3xl sm:text-4xl text-[var(--cobalt)] tabular-nums leading-none">
              {Number(normalizedCfg.socialProofCount || 0).toLocaleString('en-IN')}+
            </span>
            <span className="text-[14px] text-[var(--ink)] font-medium">
              {normalizedCfg.socialProofLabel}
            </span>
          </div>
          <span className="lbl text-[9.5px] text-[var(--muted)] inline-flex items-center gap-1.5 shrink-0">
            <Lock className="w-3 h-3 text-[var(--cobalt)]" />
            <span>Includes Private Personalized Ebook Delivery</span>
          </span>
        </div>
      </RevealBlock>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-8">
        {/* Left: Mentor Dossier */}
        <RevealBlock delay={0.08} className="lg:col-span-5 space-y-5">
          <InteractiveTiltSurface>
            <div className="about-3d-card p-6 sm:p-7 border border-[var(--rule)] space-y-5">
              <div className="flex items-start gap-4">
                {showAvatarPhoto ? (
                  <img
                    src={avatarCheck.normalized}
                    alt={normalizedCfg.consultantName}
                    onError={() => setAvatarImgBroken(true)}
                    className="w-16 h-16 object-cover border border-[var(--rule)] shrink-0"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-16 h-16 bg-[#171614] text-[#E7C983] border border-[#D8B66B]/60 flex items-center justify-center font-serif-editorial text-2xl shrink-0"
                  >
                    {normalizedCfg.consultantInitials || 'BL'}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="lbl text-[9px] text-[var(--cobalt)]">Lead Consultant</div>
                  <h3 className="font-serif-editorial text-2xl sm:text-3xl m-0 mt-0.5 leading-tight">
                    {normalizedCfg.consultantName}
                  </h3>
                  <div className="text-[12.5px] text-[var(--muted)] mt-1">
                    {normalizedCfg.consultantDesignation}
                  </div>
                </div>
              </div>

              <p className="text-[13.5px] leading-relaxed text-[var(--ink)] m-0">
                {normalizedCfg.consultantBio}
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--rule-soft)]">
                <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
                  <div className="lbl text-[9px] text-[var(--muted)] flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[var(--cobalt)]" />
                    <span>Duration</span>
                  </div>
                  <div className="font-serif-editorial text-2xl tabular-nums mt-1">
                    {normalizedCfg.durationMinutes} min
                  </div>
                </div>
                <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
                  <div className="lbl text-[9px] text-[var(--muted)] flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-[var(--vermilion)]" />
                    <span>Session Fee</span>
                  </div>
                  <div className="font-serif-editorial text-2xl tabular-nums mt-1 text-[var(--cobalt)]">
                    {formatInrPrice(normalizedCfg.feeInr)}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-[12.5px] pt-2 border-t border-[var(--rule-soft)]">
                <div className="flex items-center gap-2 text-[var(--ink)]">
                  <Calendar className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                  <span>{normalizedCfg.availableDaysLabel}</span>
                </div>
                <div className="flex items-center gap-2 text-[var(--ink)]">
                  <Mail className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                  <a
                    href={`mailto:${normalizedCfg.consultantEmail}`}
                    className="text-[var(--cobalt)] underline break-all"
                  >
                    {normalizedCfg.consultantEmail}
                  </a>
                </div>
                <div className="flex items-center gap-2 text-[var(--muted)]">
                  <FileText className="w-3.5 h-3.5 text-[var(--vermilion)] shrink-0" />
                  <span>Private post-session personalized ebook unlocks strictly in your Library</span>
                </div>
              </div>

              {isValidPaymentUrl && (
                <a
                  href={normalizedCfg.paymentLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-10 px-4 bg-[var(--paper)] border border-[var(--rule)] text-[var(--ink)] lbl text-[10px] inline-flex items-center justify-center gap-2 no-underline hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors"
                >
                  <span>Open Test Payment Link ({formatInrPrice(normalizedCfg.feeInr)})</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </InteractiveTiltSurface>
        </RevealBlock>

        {/* Right: Booking + Enquiry Form */}
        <RevealBlock delay={0.14} className="lg:col-span-7 bg-[var(--sheet)] border border-[var(--rule)] p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--rule-soft)]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('BOOK');
                  setErrorMsg(null);
                }}
                className={`h-8 px-3.5 border lbl text-[10px] cursor-pointer transition-colors ${
                  mode === 'BOOK'
                    ? 'bg-[var(--cobalt)] border-[var(--cobalt)] text-white'
                    : 'bg-transparent border-[var(--rule-soft)] text-[var(--ink)]'
                }`}
              >
                Book 1:1 Session
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('ENQUIRY');
                  setErrorMsg(null);
                }}
                className={`h-8 px-3.5 border lbl text-[10px] cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                  mode === 'ENQUIRY'
                    ? 'bg-[var(--ink)] border-[var(--ink)] text-[var(--paper)]'
                    : 'bg-transparent border-[var(--rule-soft)] text-[var(--ink)]'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>Submit Problem / Enquiry</span>
              </button>
            </div>

            {user && (
              <button
                type="button"
                onClick={onOpenLibraryConsultancy}
                className="bg-transparent border-0 p-0 lbl text-[9.5px] text-[var(--cobalt)] underline cursor-pointer"
              >
                My Bookings &amp; Personalized Ebook →
              </button>
            )}
          </div>

          {submittedBooking ? (
            <div className="p-5 bg-[var(--paper)] border border-[var(--cobalt)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="lbl text-[10px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Preferred Session Request Submitted · {submittedBooking.booking_code}</span>
                </div>
                <span className="lbl text-[8.5px] px-2 py-0.5 border border-[var(--cobalt)] text-[var(--cobalt)]">
                  Status: Pending Admin Confirmation
                </span>
              </div>
              <h3 className="font-serif-editorial text-2xl m-0">
                {formatReadableConsultancyDate(submittedBooking.session_date)} ·{' '}
                {submittedBooking.session_slot}
              </h3>
              <p className="text-[13.5px] text-[var(--ink)] leading-relaxed m-0">
                {SUBMITTED_CONFIRMATION_MESSAGE}
              </p>
              <div className="flex flex-wrap gap-2.5 pt-2">
                {isValidPaymentUrl && (
                  <a
                    href={normalizedCfg.paymentLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-4 bg-[var(--cobalt)] text-white lbl text-[10px] inline-flex items-center gap-1.5 no-underline"
                  >
                    <span>Complete Test Payment</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onOpenLibraryConsultancy}
                  className="h-9 px-4 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[10px] cursor-pointer"
                >
                  Open My Library → Consultancy
                </button>
                <button
                  type="button"
                  onClick={() => setSubmittedBooking(null)}
                  className="h-9 px-4 bg-transparent border border-[var(--rule)] lbl text-[10px] cursor-pointer"
                >
                  Submit Another Request
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'BOOK' && !user && (
                <div className="p-3.5 bg-[var(--paper)] border border-[var(--rule-soft)] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[12.5px] text-[var(--muted)]">
                    Sign in to book a 1:1 session so your slot and private personalized ebook remain strictly protected in your account.
                  </span>
                  <button
                    type="button"
                    onClick={onRequestLogin}
                    className="h-8 px-3.5 bg-[var(--ink)] text-[var(--paper)] lbl text-[9.5px] border-0 cursor-pointer"
                  >
                    Sign In to Book
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">Full Name</span>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">Email Address</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1 min-w-0">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">
                    {mode === 'BOOK' ? 'Preferred Session Date' : 'Preferred Date (Optional)'}
                  </span>
                  <input
                    type="date"
                    required={mode === 'BOOK'}
                    min={dateBounds.minDate}
                    max={dateBounds.maxDate}
                    value={selectedDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setErrorMsg(null);
                      if (!val) {
                        setSelectedDate(dateBounds.minDate);
                        return;
                      }
                      if (val < dateBounds.minDate) {
                        setSelectedDate(dateBounds.minDate);
                        setErrorMsg(
                          'Past dates cannot be selected. Please pick today or an upcoming date.',
                        );
                        return;
                      }
                      if (val > dateBounds.maxDate) {
                        setSelectedDate(dateBounds.maxDate);
                        setErrorMsg(
                          `Please select a date within the next 365 days (up to ${dateBounds.maxDisplay}).`,
                        );
                        return;
                      }
                      setSelectedDate(val);
                    }}
                    className="w-full min-w-0 h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                  <span className="block text-[11px] text-[var(--muted)] leading-snug">
                    {formatReadableConsultancyDate(selectedDate)} · Available today through{' '}
                    {dateBounds.maxDisplay} (next 365 days)
                  </span>
                </label>

                <label className="block space-y-1 min-w-0">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">
                    {mode === 'BOOK'
                      ? `Preferred Session Time (${normalizedCfg.durationMinutes} min)`
                      : 'Preferred Time (Optional)'}
                  </span>
                  <select
                    required={mode === 'BOOK'}
                    disabled={timeOptions.length === 0}
                    value={selectedSlot}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setSelectedSlot(e.target.value);
                    }}
                    className="w-full min-w-0 h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none disabled:opacity-60"
                  >
                    {timeOptions.length === 0 ? (
                      <option value="">
                        No remaining times today — choose tomorrow or a later date
                      </option>
                    ) : (
                      timeOptions.map((opt) => (
                        <option key={opt.slotValue} value={opt.slotValue}>
                          {opt.label}
                        </option>
                      ))
                    )}
                  </select>
                  <span className="block text-[11px] text-[var(--muted)] leading-snug">
                    Your local timezone: {tzInfo.display}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">Session Topic</span>
                  <input
                    type="text"
                    required
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. Career transition, thesis clarity, productivity"
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                </label>

                {mode === 'BOOK' ? (
                  <label className="block space-y-1">
                    <span className="lbl text-[9.5px] text-[var(--muted)]">
                      Test Payment Reference (Optional)
                    </span>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="UTR / Test Ref if already paid"
                      className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                    />
                  </label>
                ) : (
                  <label className="block space-y-1">
                    <span className="lbl text-[9.5px] text-[var(--muted)]">Phone / WhatsApp (Optional)</span>
                    <input
                      type="text"
                      value={phoneOptional}
                      onChange={(e) => setPhoneOptional(e.target.value)}
                      placeholder="Optional"
                      className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                    />
                  </label>
                )}
              </div>

              <label className="block space-y-1">
                <span className="lbl text-[9.5px] text-[var(--muted)]">
                  Describe Your Personal Problem or Goal (Confidential)
                </span>
                <textarea
                  required
                  rows={3}
                  value={problemStatement}
                  onChange={(e) => setProblemStatement(e.target.value)}
                  placeholder="Share context so Dr. Bharti Lodhi can prepare your 1:1 session and personalized post-session ebook..."
                  className="w-full p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none resize-y"
                />
              </label>

              <p className="text-[11.5px] text-[var(--muted)] m-0 leading-relaxed">
                {normalizedCfg.instructions}
              </p>

              {errorMsg && (
                <div role="alert" className="text-[12.5px] text-[var(--vermilion)]">
                  {errorMsg}
                </div>
              )}

              {enquirySuccess && (
                <div role="status" className="p-3 bg-[var(--paper)] border border-[var(--cobalt)] text-[12.5px] text-[var(--cobalt)]">
                  Your private enquiry was received. Dr. Bharti Lodhi or the AuraX desk will follow up via email.
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || (mode === 'BOOK' && timeOptions.length === 0)}
                className="h-10 px-6 bg-[var(--cobalt)] text-white border border-[var(--cobalt)] lbl text-[10px] inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--ink)] hover:border-[var(--ink)] transition-colors disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Submitting...'
                    : mode === 'BOOK'
                      ? `Submit Preferred Slot Request (${formatInrPrice(normalizedCfg.feeInr)})`
                      : 'Submit Private Enquiry'}
                </span>
              </button>
            </form>
          )}
        </RevealBlock>
      </div>
    </section>
  );
};
