export const DELIVERABLES_BUCKET = 'aurax-deliverables';

export const SAFE_STORAGE_PATH_RE =
  /^products\/[a-zA-Z0-9_-]{1,80}(?:\/chapters\/[a-zA-Z0-9_-]{1,80})?\/[a-zA-Z0-9._-]{1,180}$/;

export function isSafeStoragePath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//')) return false;
  return SAFE_STORAGE_PATH_RE.test(trimmed);
}

export function deriveDeliverableFileName(
  explicitFileName: unknown,
  storagePath: unknown,
  productId: string,
): string | null {
  if (typeof explicitFileName === 'string' && explicitFileName.trim()) {
    return explicitFileName.trim();
  }
  if (typeof storagePath === 'string' && storagePath.trim()) {
    const leaf = storagePath.trim().split('/').pop() || '';
    const stripped = leaf.replace(/^\d{10,16}-/, '').trim();
    if (stripped) return stripped;
    if (leaf) return leaf;
  }
  return productId ? `${productId}.zip` : null;
}

export interface StoredDeliverableRow {
  file_name?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
  file_data_url?: string | null;
  external_url?: string | null;
}

export type SignStorageUrlFn = (
  bucket: string,
  path: string,
  downloadFileName: string | null,
) => Promise<{ ok: true; signedUrl: string } | { ok: false; message: string; notFound?: boolean }>;

export type ResolveDeliverableResult =
  | {
      kind: 'signed_storage';
      bucket: string;
      path: string;
      fileName: string | null;
      mimeType: string | null;
      fileSizeBytes: number | null;
      signedDownloadUrl: string;
      fileDataUrl: null;
      externalUrl: string | null;
      hasActualFile: true;
      hasExternalUrl: boolean;
      deliverableMissing: false;
    }
  | {
      kind: 'storage_error';
      status: number;
      deliverableMissing: true;
      error: string;
    }
  | {
      kind: 'legacy_or_empty';
      fileName: string | null;
      mimeType: string | null;
      fileSizeBytes: number | null;
      signedDownloadUrl: null;
      fileDataUrl: string | null;
      externalUrl: string | null;
      hasActualFile: boolean;
      hasExternalUrl: boolean;
      deliverableMissing: boolean;
    };

/**
 * H2 Deliverable Precedence Policy:
 * - When `storage_path` is present, private Storage is strictly authoritative.
 * - Any bucket mismatch, invalid path, or Storage signing failure MUST return an error
 *   and NEVER fall back to legacy `file_data_url` (or `external_url`).
 * - Legacy `file_data_url` (and `external_url`) downloads are preserved ONLY when the record
 *   does not specify a `storage_path`.
 */
export async function resolveDeliverableDownload(
  deliverable: StoredDeliverableRow | null | undefined,
  productId: string,
  signStorageUrl: SignStorageUrlFn,
): Promise<ResolveDeliverableResult> {
  const rawStoragePath =
    typeof deliverable?.storage_path === 'string'
      ? deliverable.storage_path.trim().replace(/^\/+/, '')
      : '';
  const hasStoragePath = rawStoragePath.length > 0;
  const resolvedFileName = deliverable
    ? deriveDeliverableFileName(deliverable.file_name, rawStoragePath, productId)
    : null;

  if (hasStoragePath) {
    const rawBucket =
      typeof deliverable?.storage_bucket === 'string' ? deliverable.storage_bucket.trim() : '';
    const effectiveBucket = rawBucket || DELIVERABLES_BUCKET;

    if (effectiveBucket !== DELIVERABLES_BUCKET || !isSafeStoragePath(rawStoragePath)) {
      return {
        kind: 'storage_error',
        status: 500,
        deliverableMissing: true,
        error:
          'Configured private storage location for this edition is invalid. Legacy file fallback is disabled when a storage path is configured. You can still download your verified License (.txt) separately.',
      };
    }

    const signed = await signStorageUrl(effectiveBucket, rawStoragePath, resolvedFileName);
    if (!signed.ok || !signed.signedUrl) {
      const reason = !signed.ok ? signed.message : 'Storage signing failed';
      return {
        kind: 'storage_error',
        status: !signed.ok && signed.notFound ? 404 : 500,
        deliverableMissing: true,
        error: `Protected edition file could not be retrieved from private storage (${reason}). You can still download your verified License (.txt) separately.`,
      };
    }

    const externalUrl = deliverable?.external_url ?? null;
    return {
      kind: 'signed_storage',
      bucket: effectiveBucket,
      path: rawStoragePath,
      fileName: resolvedFileName,
      mimeType: deliverable?.mime_type ?? null,
      fileSizeBytes: deliverable?.file_size_bytes ?? null,
      signedDownloadUrl: signed.signedUrl,
      fileDataUrl: null,
      externalUrl,
      hasActualFile: true,
      hasExternalUrl: Boolean(externalUrl),
      deliverableMissing: false,
    };
  }

  // Legacy records without any storage_path preserve legacy file_data_url & external_url
  const legacyDataUrl = deliverable?.file_data_url ?? null;
  const externalUrl = deliverable?.external_url ?? null;
  const hasActualFile = Boolean(legacyDataUrl);
  const hasExternalUrl = Boolean(externalUrl);
  const hasDeliverable = hasActualFile || hasExternalUrl;

  return {
    kind: 'legacy_or_empty',
    fileName: resolvedFileName,
    mimeType: deliverable?.mime_type ?? null,
    fileSizeBytes: deliverable?.file_size_bytes ?? null,
    signedDownloadUrl: null,
    fileDataUrl: legacyDataUrl,
    externalUrl,
    hasActualFile,
    hasExternalUrl,
    deliverableMissing: !hasDeliverable,
  };
}

export function normalizeSupportEmail(rawEmail: unknown): string {
  if (typeof rawEmail !== 'string') return '';
  return rawEmail.trim().toLowerCase();
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

const VALID_IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const VALID_IPV6_RE = /^[0-9a-f:]{2,45}$/i;

function isPlausibleIpLiteral(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45) return false;
  if (VALID_IPV4_RE.test(trimmed)) {
    return trimmed.split('.').every((oct) => {
      const n = Number(oct);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  return trimmed.includes(':') && VALID_IPV6_RE.test(trimmed);
}

/**
 * IP rate limiting is DISABLED by default unless:
 * 1) `TRUSTED_PROXY_HEADER_ENABLED` is explicitly `'true'`,
 * 2) a non-empty `TRUSTED_PROXY_SECRET` env var is configured AND matches the `x-aurax-proxy-secret` header
 *    in constant time, and
 * 3) `TRUSTED_PROXY_IP_HEADER` names an explicit trusted single-value proxy header (never `x-forwarded-for`).
 * Unverified client-controlled headers including `X-Forwarded-For` are always ignored.
 */
export function extractVerifiedProxyIp(
  headers: Headers,
  getEnv: (name: string) => string | undefined,
): string | null {
  if (getEnv('TRUSTED_PROXY_HEADER_ENABLED') !== 'true') {
    return null;
  }
  const expectedSecret = (getEnv('TRUSTED_PROXY_SECRET') || '').trim();
  const ipHeaderName = (getEnv('TRUSTED_PROXY_IP_HEADER') || '').trim().toLowerCase();
  if (!expectedSecret || !ipHeaderName || ipHeaderName === 'x-forwarded-for') {
    return null;
  }

  const suppliedSecret = (headers.get('x-aurax-proxy-secret') || '').trim();
  if (!suppliedSecret || !timingSafeStringEqual(suppliedSecret, expectedSecret)) {
    return null;
  }

  const rawIp = headers.get(ipHeaderName) || '';
  if (!isPlausibleIpLiteral(rawIp)) {
    return null;
  }
  return rawIp.trim().toLowerCase();
}

export interface HashedRateLimitBucket {
  scope: 'email' | 'user' | 'ip';
  identifier_hash: string;
}

export async function buildSupportRateLimitBuckets(input: {
  normalizedEmail: string;
  userId?: string | null;
  headers: Headers;
  getEnv: (name: string) => string | undefined;
}): Promise<HashedRateLimitBucket[]> {
  const salt =
    (input.getEnv('RATE_LIMIT_SALT') || input.getEnv('SUPABASE_SERVICE_ROLE_KEY') || '').trim() ||
    'aurax-support-rate-limit-v1';

  const buckets: HashedRateLimitBucket[] = [];
  const normalizedEmail = normalizeSupportEmail(input.normalizedEmail);
  if (normalizedEmail) {
    buckets.push({
      scope: 'email',
      identifier_hash: await sha256Hex(`${salt}|support:email|${normalizedEmail}`),
    });
  }

  const cleanUserId = typeof input.userId === 'string' ? input.userId.trim() : '';
  if (cleanUserId) {
    buckets.push({
      scope: 'user',
      identifier_hash: await sha256Hex(`${salt}|support:user|${cleanUserId}`),
    });
  }

  const verifiedIp = extractVerifiedProxyIp(input.headers, input.getEnv);
  if (verifiedIp) {
    buckets.push({
      scope: 'ip',
      identifier_hash: await sha256Hex(`${salt}|support:ip|${verifiedIp}`),
    });
  }

  return buckets;
}

export const SAFE_CONSULTANCY_PATH_RE =
  /^consultancy\/[0-9a-f-]{36}\/[a-zA-Z0-9._-]{1,180}$/;

export function isSafeConsultancyPath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//')) return false;
  return SAFE_CONSULTANCY_PATH_RE.test(trimmed);
}

export const AI_UPLOADS_BUCKET = 'aurax-ai-uploads';

export const SAFE_AI_UPLOAD_PATH_RE =
  /^[0-9a-f-]{36}\/[a-zA-Z0-9._-]{1,180}$/;

export function isSafeAiUploadPath(path: unknown, ownerUserId: string): path is string {
  if (typeof path !== 'string' || !ownerUserId) return false;
  const trimmed = path.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//')) return false;
  if (!SAFE_AI_UPLOAD_PATH_RE.test(trimmed)) return false;
  return trimmed.startsWith(`${ownerUserId.trim()}/`);
}

