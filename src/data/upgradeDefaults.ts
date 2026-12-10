export type ConsultantAvatarMode = 'initials' | 'photo';

export interface ConsultancyConfig {
  enabled: boolean;
  sectionEyebrow: string;
  sectionHeading: string;
  sectionSubheading: string;
  consultantName: string;
  consultantDesignation: string;
  consultantEmail: string;
  consultantAvatarMode?: ConsultantAvatarMode;
  consultantInitials?: string;
  consultantAvatarUrl: string;
  consultantBio: string;
  durationMinutes: number;
  feeInr: number;
  paymentLink: string;
  availableDaysLabel: string;
  availableDates: string[];
  availableTimeSlots: string[];
  socialProofCount: number;
  socialProofLabel: string;
  instructions: string;
}

export type CounterMovementMode = 'static' | 'increasing' | 'decreasing' | 'both';
export type BannerCounterPlacement = 'template' | 'start' | 'end';

export interface OnlineVisitorsConfig {
  enabled: boolean;
  labelTemplate: string;
  showCounter?: boolean;
  counterPlacement?: BannerCounterPlacement;
  textBefore?: string;
  textAfter?: string;
  separator?: string;
  startCount: number;
  movementMode: CounterMovementMode;
  minCount: number;
  maxCount: number;
  updateIntervalSeconds: number;
  accent: 'cobalt' | 'vermilion' | 'gold';
}

export interface PurchasedTodayAutoConfig {
  enabled: boolean;
  initialCount: number;
  updateIntervalSeconds: number;
  timezone: string;
  estimateBadgeText: string;
}

export interface ComplianceConfig {
  consentVersion: string;
  cookieBannerTitle: string;
  cookieBannerDescription: string;
  grievanceOfficerName: string;
  grievanceOfficerRole: string;
  grievanceOfficerEmail: string;
  grievanceResponseWindow: string;
  privacyPolicyText: string;
  termsConditionsText: string;
  refundPolicyText: string;
  ecommerceDisclosuresText: string;
}

export interface AiModulesConfig {
  enabled: boolean;
  chatbotEnabled: boolean;
  documentAnalyzerEnabled: boolean;
  semanticSearchEnabled: boolean;
  audioTranscriptionEnabled: boolean;
  researchEnabled: boolean;
}

export type StorefrontSectionKey =
  | 'highlights'
  | 'insights'
  | 'catalog'
  | 'consultancy'
  | 'aiWorkspace'
  | 'aboutUs'
  | 'helpSupport'
  | 'workWithUs';

export const DEFAULT_SECTION_ORDER: StorefrontSectionKey[] = [
  'highlights',
  'insights',
  'catalog',
  'consultancy',
  'aiWorkspace',
  'aboutUs',
  'helpSupport',
  'workWithUs',
];

export interface SectionVisibilityConfig {
  showOnlineVisitorsBanner: boolean;
  showHighlights: boolean;
  showInsights: boolean;
  showConsultancy: boolean;
  showCatalog: boolean;
  showAiWorkspace: boolean;
  showAboutUs: boolean;
  showHelpSupport: boolean;
  showWorkWithUs: boolean;
  sectionOrder?: StorefrontSectionKey[];
}

export function normalizeSectionOrder(raw?: unknown): StorefrontSectionKey[] {
  const valid = new Set<StorefrontSectionKey>(DEFAULT_SECTION_ORDER);
  const seen = new Set<StorefrontSectionKey>();
  const ordered: StorefrontSectionKey[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && valid.has(item as StorefrontSectionKey)) {
        const key = item as StorefrontSectionKey;
        if (!seen.has(key)) {
          seen.add(key);
          ordered.push(key);
        }
      }
    }
  }
  for (const key of DEFAULT_SECTION_ORDER) {
    if (!seen.has(key)) {
      ordered.push(key);
    }
  }
  return ordered;
}

export function formatLocalYmd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function getConsultancyDateBounds(referenceNow: Date = new Date()): {
  minDate: string;
  maxDate: string;
  minDisplay: string;
  maxDisplay: string;
} {
  const todayLocal = new Date(
    referenceNow.getFullYear(),
    referenceNow.getMonth(),
    referenceNow.getDate(),
  );
  const maxLocal = addLocalDays(todayLocal, 365);
  const fmtOpts: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  };
  return {
    minDate: formatLocalYmd(todayLocal),
    maxDate: formatLocalYmd(maxLocal),
    minDisplay: todayLocal.toLocaleDateString(undefined, fmtOpts),
    maxDisplay: maxLocal.toLocaleDateString(undefined, fmtOpts),
  };
}

export function formatReadableConsultancyDate(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getLocalTimezoneInfo(): {
  iana: string;
  short: string;
  display: string;
} {
  let iana = 'Local Time';
  let short = '';
  try {
    iana = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time';
    const parts = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(
      new Date(),
    );
    short = parts.find((p) => p.type === 'timeZoneName')?.value || '';
  } catch {
    // ignore Intl fallback
  }
  const display = short && short !== iana ? `${iana} (${short})` : iana;
  return { iana, short, display };
}

function format12HourMinutes(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${period}`;
}

export interface ConsultancyTimeOption {
  startMinutes: number;
  label: string;
  slotValue: string;
}

export function getConsultancyTimeOptions(
  durationMinutes: number,
  selectedDate: string,
  referenceNow: Date = new Date(),
): ConsultancyTimeOption[] {
  const safeDuration = Math.max(15, Math.min(240, Math.round(durationMinutes || 45)));
  const todayStr = formatLocalYmd(referenceNow);
  const isToday = selectedDate === todayStr;
  const nowMinutes = referenceNow.getHours() * 60 + referenceNow.getMinutes();
  const minAllowedTodayMinutes = nowMinutes + 15;

  const tz = getLocalTimezoneInfo();
  const tzTag = tz.short && tz.short !== tz.iana ? `${tz.short}, ${tz.iana}` : tz.iana;

  const options: ConsultancyTimeOption[] = [];
  for (let start = 0; start < 1440; start += 30) {
    if (isToday && start < minAllowedTodayMinutes) {
      continue;
    }
    const startText = format12HourMinutes(start);
    const endText = format12HourMinutes(start + safeDuration);
    const windowText = `${startText} – ${endText}`;
    const fullSlot = `${windowText} (${tzTag})`;
    const compactSlot = `${windowText} (${tz.short || tz.iana})`;
    const slotValue = (fullSlot.length <= 80 ? fullSlot : compactSlot).slice(0, 80);

    options.push({
      startMinutes: start,
      label: tz.short ? `${windowText} (${tz.short})` : windowText,
      slotValue,
    });
  }
  return options;
}

function getDefaultUpcomingDates(): string[] {
  const dates: string[] = [];
  const base = new Date();
  for (let offset = 0; offset <= 10; offset += 1) {
    dates.push(formatLocalYmd(addLocalDays(base, offset)));
  }
  return dates;
}

export const DEFAULT_CONSULTANCY_CONFIG: ConsultancyConfig = {
  enabled: true,
  sectionEyebrow: 'Private 1:1 Advisory · Personalized Guidance',
  sectionHeading: '1:1 Personal Consultancy',
  sectionSubheading:
    'Focused individual guidance, clarity mapping, and a personalized post-session digital handbook delivered directly inside your private AuraX Library.',
  consultantName: 'Dr. Bharti Lodhi',
  consultantDesignation: 'Lead Personal Strategy & Career Mentor',
  consultantEmail: 'lodhibharti1216@gmail.com',
  consultantAvatarMode: 'initials',
  consultantInitials: 'BL',
  consultantAvatarUrl: '',
  consultantBio:
    'Dr. Bharti Lodhi guides students, creators, and working professionals through structured 1:1 Clarity & Strategy sessions covering career crossroads, academic direction, productivity systems, and personal confidence.',
  durationMinutes: 45,
  feeInr: 499,
  paymentLink: '',
  availableDaysLabel: 'Open Daily · Next 365 Days · Your Local Timezone',
  availableDates: getDefaultUpcomingDates(),
  availableTimeSlots: [
    '10:00 AM – 10:45 AM (Local)',
    '12:00 PM – 12:45 PM (Local)',
    '04:00 PM – 04:45 PM (Local)',
    '07:00 PM – 07:45 PM (Local)',
  ],
  socialProofCount: 120,
  socialProofLabel: 'people have taken personal consultancy and moved forward in life.',
  instructions:
    'Select any upcoming date and your preferred session time in your local timezone. After submitting, our team will review and coordinate your session schedule.',
};

export function normalizeConsultancyConfig(
  raw?: Partial<ConsultancyConfig> | null,
): ConsultancyConfig {
  const merged: ConsultancyConfig = {
    ...DEFAULT_CONSULTANCY_CONFIG,
    ...(raw || {}),
  };

  const cleanInitials = (merged.consultantInitials || '')
    .trim()
    .replace(/\s+/g, '')
    .slice(0, 4)
    .toUpperCase();
  merged.consultantInitials = cleanInitials || 'BL';

  const avatarUrl = typeof merged.consultantAvatarUrl === 'string' ? merged.consultantAvatarUrl.trim() : '';
  merged.consultantAvatarUrl = avatarUrl;

  if (raw?.consultantAvatarMode === 'photo' || raw?.consultantAvatarMode === 'initials') {
    merged.consultantAvatarMode = raw.consultantAvatarMode;
  } else {
    merged.consultantAvatarMode = avatarUrl ? 'photo' : 'initials';
  }

  const rawDays = (merged.availableDaysLabel || '').trim();
  if (!rawDays || rawDays === 'Monday – Saturday · IST Slots') {
    merged.availableDaysLabel = DEFAULT_CONSULTANCY_CONFIG.availableDaysLabel;
  }

  return merged;
}

export const DEFAULT_ONLINE_VISITORS_CONFIG: OnlineVisitorsConfig = {
  enabled: true,
  labelTemplate: '{count} visitors currently browsing AuraX',
  showCounter: true,
  counterPlacement: 'template',
  separator: ' ',
  startCount: 24,
  movementMode: 'both',
  minCount: 12,
  maxCount: 60,
  updateIntervalSeconds: 18,
  accent: 'gold',
};

const VALID_COUNTER_MOVEMENTS = new Set<CounterMovementMode>([
  'static',
  'increasing',
  'decreasing',
  'both',
]);

const VALID_COUNTER_PLACEMENTS = new Set<BannerCounterPlacement>(['template', 'start', 'end']);

const LEGACY_VISITOR_PRESENCE_TEMPLATES = new Set([
  'Estimated {count} readers browsing AuraX right now',
  '{count} readers browsing AuraX right now',
  '{count} readers online right now',
  'AuraX reader activity: {count}',
  'Curated Digital Editions · Instant Vault & 1:1 Advisory',
]);

export function normalizeOnlineVisitorsConfig(
  raw?: Partial<OnlineVisitorsConfig> | null,
): OnlineVisitorsConfig {
  const merged: OnlineVisitorsConfig = {
    ...DEFAULT_ONLINE_VISITORS_CONFIG,
    ...(raw || {}),
  };
  const trimmed = (merged.labelTemplate || '').trim();
  if (!trimmed || LEGACY_VISITOR_PRESENCE_TEMPLATES.has(trimmed)) {
    merged.labelTemplate = DEFAULT_ONLINE_VISITORS_CONFIG.labelTemplate;
  } else {
    merged.labelTemplate = trimmed;
  }

  const rawStart = Math.max(
    1,
    Math.round(Number(merged.startCount) || DEFAULT_ONLINE_VISITORS_CONFIG.startCount),
  );
  const hasExplicitMin = raw?.minCount !== undefined && Number.isFinite(Number(raw.minCount));
  const hasExplicitMax = raw?.maxCount !== undefined && Number.isFinite(Number(raw.maxCount));

  const minCount = hasExplicitMin
    ? Math.max(1, Math.round(Number(raw!.minCount)))
    : Math.min(DEFAULT_ONLINE_VISITORS_CONFIG.minCount, rawStart);
  const maxCount = hasExplicitMax
    ? Math.max(minCount, Math.round(Number(raw!.maxCount)))
    : Math.max(minCount, DEFAULT_ONLINE_VISITORS_CONFIG.maxCount, rawStart);

  merged.minCount = minCount;
  merged.maxCount = maxCount;
  merged.startCount = Math.min(maxCount, Math.max(minCount, rawStart));
  merged.movementMode = VALID_COUNTER_MOVEMENTS.has(merged.movementMode)
    ? merged.movementMode
    : DEFAULT_ONLINE_VISITORS_CONFIG.movementMode;
  merged.updateIntervalSeconds = Math.max(
    5,
    Math.min(86400, Math.round(Number(merged.updateIntervalSeconds) || 18)),
  );
  merged.counterPlacement = VALID_COUNTER_PLACEMENTS.has(merged.counterPlacement as BannerCounterPlacement)
    ? merged.counterPlacement
    : 'template';
  merged.showCounter =
    raw?.showCounter !== undefined
      ? Boolean(raw.showCounter)
      : merged.labelTemplate.includes('{count}');
  merged.separator = typeof raw?.separator === 'string' && raw.separator.length > 0 ? raw.separator : ' ';
  return merged;
}

export type VisitorsBannerSegment =
  | { kind: 'text'; value: string }
  | { kind: 'counter'; value: number };

/**
 * Ensures proper non-collapsing spacing around `{count}` when rendering inside flex containers
 * and supports both counter-driven templates and counter-free custom admin announcements.
 */
export function buildVisitorsBannerSegments(
  cfg: OnlineVisitorsConfig,
  count: number,
): { segments: VisitorsBannerSegment[]; fullText: string } {
  const safeCount = Math.max(0, Math.round(count));
  const separator = cfg.separator && cfg.separator.length > 0 ? cfg.separator : ' ';
  const showCounter = cfg.showCounter !== false;
  const rawTemplate =
    (cfg.labelTemplate || '').trim() || DEFAULT_ONLINE_VISITORS_CONFIG.labelTemplate;

  // Structured before/after mode when placement is explicitly start or end
  if (showCounter && cfg.counterPlacement === 'start') {
    const cleanAfter = (cfg.textAfter ?? rawTemplate.replace(/\{count\}/g, '')).trim();
    const segments: VisitorsBannerSegment[] = [{ kind: 'counter', value: safeCount }];
    if (cleanAfter) {
      segments.push({ kind: 'text', value: `${separator}${cleanAfter}` });
    }
    return {
      segments,
      fullText: cleanAfter ? `${safeCount}${separator}${cleanAfter}` : String(safeCount),
    };
  }

  if (showCounter && cfg.counterPlacement === 'end') {
    const cleanBefore = (cfg.textBefore ?? rawTemplate.replace(/\{count\}/g, '')).trim();
    const segments: VisitorsBannerSegment[] = [];
    if (cleanBefore) {
      segments.push({ kind: 'text', value: `${cleanBefore}${separator}` });
    }
    segments.push({ kind: 'counter', value: safeCount });
    return {
      segments,
      fullText: cleanBefore ? `${cleanBefore}${separator}${safeCount}` : String(safeCount),
    };
  }

  // Inline template mode without counter
  if (!showCounter) {
    const cleanText = rawTemplate
      .replace(/\{count\}/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const finalCopy = cleanText || 'Curated Digital Editions · AuraX Marketplace';
    return {
      segments: [{ kind: 'text', value: finalCopy }],
      fullText: finalCopy,
    };
  }

  // Inline template mode with `{count}` placeholder(s)
  if (rawTemplate.includes('{count}')) {
    const rawParts = rawTemplate.split('{count}');
    const segments: VisitorsBannerSegment[] = [];
    const textPieces: string[] = [];

    for (let i = 0; i < rawParts.length; i += 1) {
      const part = rawParts[i];
      const hasPrevCounter = i > 0;
      const hasNextCounter = i < rawParts.length - 1;
      let normalizedPart = part;

      // Prevent missing space right before/after {count} (e.g. "{count}visitors")
      if (hasPrevCounter && normalizedPart.length > 0 && !/^[\s.,:;!?·\-–—•]/.test(normalizedPart)) {
        normalizedPart = `${separator}${normalizedPart}`;
      }
      if (
        hasNextCounter &&
        normalizedPart.length > 0 &&
        !/[\s(\[{\-–—·•]$/.test(normalizedPart)
      ) {
        normalizedPart = `${normalizedPart}${separator}`;
      }

      if (normalizedPart.length > 0) {
        segments.push({ kind: 'text', value: normalizedPart });
        textPieces.push(normalizedPart);
      }

      if (hasNextCounter) {
        segments.push({ kind: 'counter', value: safeCount });
        textPieces.push(String(safeCount));
      }
    }

    return {
      segments,
      fullText: textPieces.join(''),
    };
  }

  // Show counter is on, but admin typed custom text without `{count}`: append after separator
  const cleanBefore = rawTemplate.trim();
  return {
    segments: [
      { kind: 'text', value: `${cleanBefore}${separator}` },
      { kind: 'counter', value: safeCount },
    ],
    fullText: `${cleanBefore}${separator}${safeCount}`,
  };
}

export const DEFAULT_PURCHASED_TODAY_AUTO_CONFIG: PurchasedTodayAutoConfig = {
  enabled: true,
  initialCount: 548,
  updateIntervalSeconds: 45,
  timezone: 'Asia/Kolkata',
  estimateBadgeText: 'Estimated daily pace counter',
};

export const DEFAULT_AI_MODULES_CONFIG: AiModulesConfig = {
  enabled: true,
  chatbotEnabled: true,
  documentAnalyzerEnabled: true,
  semanticSearchEnabled: true,
  audioTranscriptionEnabled: true,
  researchEnabled: true,
};

export const DEFAULT_SECTION_VISIBILITY_CONFIG: SectionVisibilityConfig = {
  showOnlineVisitorsBanner: true,
  showHighlights: true,
  showInsights: true,
  showConsultancy: true,
  showCatalog: true,
  showAiWorkspace: true,
  showAboutUs: true,
  showHelpSupport: true,
  showWorkWithUs: true,
  sectionOrder: [...DEFAULT_SECTION_ORDER],
};

export const DEFAULT_COMPLIANCE_CONFIG: ComplianceConfig = {
  consentVersion: '2026-12-08',
  cookieBannerTitle: 'Privacy & Cookie Preferences',
  cookieBannerDescription:
    'AuraX uses essential cookies/local storage for your cart, session security, and digital library. Optional analytics help us measure product interest only if you consent.',
  grievanceOfficerName: 'AuraX Grievance & Compliance Desk',
  grievanceOfficerRole: 'Designated Grievance Officer',
  grievanceOfficerEmail: 'aurax.studio@gmail.com',
  grievanceResponseWindow: 'Acknowledgement within 48 hours · Resolution target within 15 working days',
  privacyPolicyText: `AuraX respects your privacy and collects only the minimum information required to deliver your digital editions, 1:1 personal consultancy sessions, and customer support.

1. Information We Collect
- Account & Order Details: Name, email address, order line items, and test/manual payment verification references.
- Consultancy Details: Enquiries, selected slots, and notes you voluntarily submit for 1:1 sessions.
- AI Workspace Uploads: Documents and audio you upload explicitly for processing are isolated to your account and may be deleted by you at any time.
- Consented Analytics: Aggregated storefront view counts recorded only after you opt in via Cookie Preferences.

2. Paid Content & Data Isolation
Your private digital downloads and personalized consultancy ebooks are protected behind authenticated signed links and are never shared with other users or third-party AI training.

3. Your Rights (Access, Withdrawal & Deletion)
You can withdraw non-essential analytics or marketing consent at any time using Cookie & Consent Settings, or submit an account/data deletion request directly from the Compliance center or by contacting our Grievance Officer.`,
  termsConditionsText: `By accessing AuraX or purchasing curated digital editions and 1:1 consultancy sessions, you agree to the following storefront terms:

1. Digital License & Fair Use
Each paid edition includes a personal/single-studio non-transferable commercial license as stated inside the edition receipt. Redistribution, public re-uploading, or reselling of raw ZIP/PDF bundles is prohibited.

2. Pricing & Test Mode Checkout
All prices are displayed transparently in INR before checkout. Test-mode payment links are intended for order verification workflows; no real payouts are triggered for test cashback coupons.

3. 1:1 Personal Consultancy
Session timings are confirmed subject to availability and verification. Guidance provided is educational and advisory in nature.

4. Account Security
You are responsible for safeguarding your login credentials. Unauthorized scraping or attempts to bypass paid deliverable controls are strictly prohibited.`,
  refundPolicyText: `Digital Products & Personalized Consultancy Refund Policy:

1. Instant Digital Editions
Because digital ebooks, templates, software bundles, and unlockable chapters provide immediate permanent access upon payment confirmation, completed orders are generally non-refundable once delivered or downloaded.

2. Duplicate Charges & Undelivered Files
If an order experiences a technical delivery failure, duplicate transaction, or unresolved corrupted archive issue, contact our Support or Grievance email with your Order ID within 7 days for resolution or reversal review.

3. 1:1 Personal Consultancy
Rescheduling requests made at least 24 hours prior to the confirmed session slot are accommodated without fee. Personalized ebooks once delivered remain permanently accessible in your library.`,
  ecommerceDisclosuresText: `Marketplace Seller & Digital Fulfillment Disclosures:

- Platform Name: AuraX Digital Editions
- Storefront Mode: Curated Digital Marketplace & 1:1 Personal Consultancy
- Primary Support Contact: Please use the official Support Email published in the storefront footer and Help Desk.
- Pricing Transparency: Final payable amount in INR (including applicable coupon effects) is shown clearly prior to checkout.
- Deliverable Security: Paid files and personalized consultancy ebooks are delivered through authenticated account-scoped signed links.`,
};
