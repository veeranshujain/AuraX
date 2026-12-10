import React, { useEffect, useMemo, useState } from 'react';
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
import { type ConsultancyConfig, DEFAULT_CONSULTANCY_CONFIG } from '../data/upgradeDefaults';
import { formatInrPrice } from '../data/products';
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

export const ConsultancySection: React.FC<ConsultancySectionProps> = ({
  config = DEFAULT_CONSULTANCY_CONFIG,
  user,
  onRequestLogin,
  onOpenLibraryConsultancy,
  onNotify,
}) => {
  const [mode, setMode] = useState<'BOOK' | 'ENQUIRY'>('BOOK');

  const safeDates = useMemo(() => {
    if (Array.isArray(config.availableDates) && config.availableDates.length > 0) {
      return config.availableDates;
    }
    return DEFAULT_CONSULTANCY_CONFIG.availableDates;
  }, [config.availableDates]);

  const safeSlots = useMemo(() => {
    if (Array.isArray(config.availableTimeSlots) && config.availableTimeSlots.length > 0) {
      return config.availableTimeSlots;
    }
    return DEFAULT_CONSULTANCY_CONFIG.availableTimeSlots;
  }, [config.availableTimeSlots]);

  const [fullName, setFullName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phoneOptional, setPhoneOptional] = useState('');
  const [topic, setTopic] = useState('');
  const [problemStatement, setProblemStatement] = useState('');
  const [selectedDate, setSelectedDate] = useState(safeDates[0] || '');
  const [selectedSlot, setSelectedSlot] = useState(safeSlots[0] || '');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<ConsultancyBookingRecord | null>(null);
  const [enquirySuccess, setEnquirySuccess] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName((prev) => prev || user.name);
      setEmail((prev) => prev || user.email);
    }
  }, [user]);

  useEffect(() => {
    if (!selectedDate && safeDates[0]) setSelectedDate(safeDates[0]);
  }, [safeDates, selectedDate]);

  useEffect(() => {
    if (!selectedSlot && safeSlots[0]) setSelectedSlot(safeSlots[0]);
  }, [safeSlots, selectedSlot]);

  if (!config.enabled) return null;

  const isValidPaymentUrl = (() => {
    const raw = (config.paymentLink || '').trim();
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

    setSubmitting(true);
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
      setSubmitting(false);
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
    setSubmitting(false);
    if (!res.ok || !res.booking) {
      setErrorMsg(res.error || 'Unable to book session.');
      return;
    }
    setConfirmedBooking(res.booking);
    setTopic('');
    setProblemStatement('');
    setPaymentRef('');
    onNotify?.(`Booking ${res.booking.booking_code} registered. Track it inside My Digital Library.`);
  };

  const initials = (config.consultantName || 'Dr. Bharti Lodhi')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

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
              <span>{config.sectionEyebrow || DEFAULT_CONSULTANCY_CONFIG.sectionEyebrow}</span>
            </p>
            <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0">
              {config.sectionHeading || '1:1 Personal Consultancy'}
            </h2>
          </div>
          <p className="text-[13.5px] leading-relaxed text-[var(--muted)] max-w-lg m-0">
            {config.sectionSubheading}
          </p>
        </div>
        <AnimatedHairline />
      </RevealBlock>

      {/* Social Proof Highlight Strip (Admin-editable X counter) */}
      <RevealBlock delay={0.05} yOffset={16}>
        <div className="mt-6 p-4 sm:px-6 bg-[var(--sheet)] border border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="font-serif-editorial text-3xl sm:text-4xl text-[var(--cobalt)] tabular-nums leading-none">
              {Number(config.socialProofCount || 0).toLocaleString('en-IN')}+
            </span>
            <span className="text-[14px] text-[var(--ink)] font-medium">
              {config.socialProofLabel}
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
              {config.consultantAvatarUrl ? (
                <img
                  src={config.consultantAvatarUrl}
                  alt={config.consultantName}
                  className="w-16 h-16 object-cover border border-[var(--rule)] shrink-0"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-16 h-16 bg-[#171614] text-[#E7C983] border border-[#D8B66B]/60 flex items-center justify-center font-serif-editorial text-2xl shrink-0"
                >
                  {initials || 'BL'}
                </div>
              )}
              <div className="min-w-0">
                <div className="lbl text-[9px] text-[var(--cobalt)]">Lead Consultant</div>
                <h3 className="font-serif-editorial text-2xl sm:text-3xl m-0 mt-0.5 leading-tight">
                  {config.consultantName}
                </h3>
                <div className="text-[12.5px] text-[var(--muted)] mt-1">
                  {config.consultantDesignation}
                </div>
              </div>
            </div>

            <p className="text-[13.5px] leading-relaxed text-[var(--ink)] m-0">
              {config.consultantBio}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--rule-soft)]">
              <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
                <div className="lbl text-[9px] text-[var(--muted)] flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[var(--cobalt)]" />
                  <span>Duration</span>
                </div>
                <div className="font-serif-editorial text-2xl tabular-nums mt-1">
                  {config.durationMinutes} min
                </div>
              </div>
              <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)]">
                <div className="lbl text-[9px] text-[var(--muted)] flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-[var(--vermilion)]" />
                  <span>Session Fee</span>
                </div>
                <div className="font-serif-editorial text-2xl tabular-nums mt-1 text-[var(--cobalt)]">
                  {formatInrPrice(config.feeInr)}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-[12.5px] pt-2 border-t border-[var(--rule-soft)]">
              <div className="flex items-center gap-2 text-[var(--ink)]">
                <Calendar className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                <span>{config.availableDaysLabel}</span>
              </div>
              <div className="flex items-center gap-2 text-[var(--ink)]">
                <Mail className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                <a
                  href={`mailto:${config.consultantEmail}`}
                  className="text-[var(--cobalt)] underline break-all"
                >
                  {config.consultantEmail}
                </a>
              </div>
              <div className="flex items-center gap-2 text-[var(--muted)]">
                <FileText className="w-3.5 h-3.5 text-[var(--vermilion)] shrink-0" />
                <span>Private post-session personalized ebook unlocks strictly in your Library</span>
              </div>
            </div>

            {isValidPaymentUrl && (
              <a
                href={config.paymentLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 px-4 bg-[var(--paper)] border border-[var(--rule)] text-[var(--ink)] lbl text-[10px] inline-flex items-center justify-center gap-2 no-underline hover:bg-[var(--ink)] hover:text-[var(--paper)] transition-colors"
              >
                <span>Open Test Payment Link ({formatInrPrice(config.feeInr)})</span>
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

          {confirmedBooking ? (
            <div className="p-5 bg-[var(--paper)] border border-[var(--cobalt)] space-y-3">
              <div className="lbl text-[10px] text-[var(--cobalt)] inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Session Request Registered · {confirmedBooking.booking_code}</span>
              </div>
              <h3 className="font-serif-editorial text-2xl m-0">
                {confirmedBooking.session_date} · {confirmedBooking.session_slot}
              </h3>
              <p className="text-[13px] text-[var(--ink)] leading-relaxed m-0">
                {confirmedBooking.session_instructions || config.instructions}
              </p>
              <div className="flex flex-wrap gap-2.5 pt-2">
                {isValidPaymentUrl && (
                  <a
                    href={config.paymentLink}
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
                  onClick={() => setConfirmedBooking(null)}
                  className="h-9 px-4 bg-transparent border border-[var(--rule)] lbl text-[10px] cursor-pointer"
                >
                  Book Another Slot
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
                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">
                    {mode === 'BOOK' ? 'Session Date' : 'Preferred Date (Optional)'}
                  </span>
                  <select
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  >
                    {safeDates.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="lbl text-[9.5px] text-[var(--muted)]">
                    {mode === 'BOOK' ? 'Session Time Slot' : 'Preferred Slot (Optional)'}
                  </span>
                  <select
                    value={selectedSlot}
                    onChange={(e) => setSelectedSlot(e.target.value)}
                    className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                  >
                    {safeSlots.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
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
                {config.instructions}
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
                disabled={submitting}
                className="h-10 px-6 bg-[var(--cobalt)] text-white border border-[var(--cobalt)] lbl text-[10px] inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--ink)] hover:border-[var(--ink)] transition-colors disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Submitting...'
                    : mode === 'BOOK'
                      ? `Confirm 1:1 Slot Request (${formatInrPrice(config.feeInr)})`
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
