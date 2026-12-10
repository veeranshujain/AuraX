import { GoogleGenAI, ThinkingLevel } from 'npm:@google/genai@3.8.0';
import JSZip from 'npm:jszip@3.10.1';
import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import {
  AI_UPLOADS_BUCKET,
  isSafeAiUploadPath,
} from '../_shared/deliverablePolicy.ts';
import {
  getServiceClient,
  requireAuthenticatedUser,
  tryGetAuthenticatedUser,
} from '../_shared/supabaseAdmin.ts';

type AiAction =
  | 'chat'
  | 'semantic_search'
  | 'analyze_document'
  | 'list_my_documents'
  | 'delete_my_document'
  | 'transcribe_audio'
  | 'generate_speech'
  | 'list_my_transcripts'
  | 'delete_my_transcript'
  | 'research';

interface AiModuleFlags {
  enabled: boolean;
  chatbotEnabled: boolean;
  documentAnalyzerEnabled: boolean;
  semanticSearchEnabled: boolean;
  audioTranscriptionEnabled: boolean;
  researchEnabled: boolean;
}

const DEFAULT_AI_FLAGS: AiModuleFlags = {
  enabled: true,
  chatbotEnabled: true,
  documentAnalyzerEnabled: true,
  semanticSearchEnabled: true,
  audioTranscriptionEnabled: true,
  researchEnabled: true,
};

interface PublicCatalogEntry {
  id: string;
  title: string;
  editionLine?: string;
  category: string;
  categoryLabel?: string;
  shortFormat?: string;
  priceInr?: number;
  targetPriceInr?: number;
  discountPercent?: number;
  synopsis?: string;
  shortDescription?: string;
  tags?: string[];
  includes?: string;
  visible?: boolean;
  available?: boolean;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// speechMetadata & speechConfig require v1beta on @google/genai >= 3.0.0
function createGeminiTtsClient(): GoogleGenAI | null {
  const apiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ISOLATE_RATE_BUCKETS = new Map<string, { windowStartMs: number; count: number }>();

async function enforceAiUserRateLimit(
  serviceClient: ReturnType<typeof getServiceClient>,
  action: string,
  userId: string,
  windowSeconds = 600,
  maxRequests = 12,
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  try {
    const { data, error } = await serviceClient.rpc('aurax_consume_ai_rate_limit', {
      p_action: action,
      p_user_id: userId,
      p_window_seconds: windowSeconds,
      p_max_requests: maxRequests,
    });
    if (!error && data && typeof data === 'object' && (data as { ok?: boolean }).ok === true) {
      const payload = data as { allowed?: boolean; retry_after_seconds?: number };
      return {
        allowed: payload.allowed !== false,
        retryAfterSeconds: payload.retry_after_seconds || windowSeconds,
      };
    }
  } catch {
    // Fall through to per-isolate memory limiter if migration is pending remotely
  }

  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const key = `${action}:${userId}`;
  const existing = ISOLATE_RATE_BUCKETS.get(key);
  if (!existing || now - existing.windowStartMs >= windowMs) {
    ISOLATE_RATE_BUCKETS.set(key, { windowStartMs: now, count: 1 });
    return { allowed: true };
  }
  if (existing.count >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.windowStartMs + windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  existing.count += 1;
  return { allowed: true };
}

const ALLOWED_TTS_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
const ALLOWED_TTS_LANGUAGES = new Set([
  'English',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Japanese',
  'Arabic',
]);

function handleGeminiError(err: unknown, req: Request): Response {
  const message = err instanceof Error ? err.message : String(err || 'AI service error');
  const lower = message.toLowerCase();
  if (lower.includes('api key') || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return jsonResponse(
      {
        ok: false,
        code: 'AI_INVALID_KEY',
        error: 'Gemini API authentication failed. Verify the Supabase GEMINI_API_KEY secret.',
      },
      502,
      {},
      req,
    );
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return jsonResponse(
      {
        ok: false,
        code: 'AI_RATE_LIMITED',
        error: 'AI assistant is temporarily busy due to request quota. Please retry shortly.',
      },
      429,
      {},
      req,
    );
  }
  return jsonResponse(
    {
      ok: false,
      code: 'AI_UNAVAILABLE',
      error: `AI processing could not complete: ${message.slice(0, 220)}`,
    },
    502,
    {},
    req,
  );
}

function getBlockedOrEmptyReason(response: {
  text?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{ finishReason?: string }>;
}): string | null {
  if (response.text && response.text.trim()) return null;
  if (response.promptFeedback?.blockReason) {
    return `Request blocked by model safety policy (${response.promptFeedback.blockReason}).`;
  }
  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason && finishReason !== 'STOP') {
    return `AI response ended early (${finishReason}). Please try rephrasing or shortening the input.`;
  }
  return 'AI returned an empty response. Please try again.';
}

const AUDIO_EXT_TO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  mpeg: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  webm: 'audio/webm',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

function resolveAudioMimeType(fileName: string, rawMime: string): string | null {
  const cleanMime = rawMime.trim().toLowerCase().split(';')[0];
  if (cleanMime.startsWith('audio/') && cleanMime !== 'audio/x-m4a') {
    return cleanMime;
  }
  if (cleanMime === 'audio/x-m4a' || cleanMime === 'audio/m4a') {
    return 'audio/mp4';
  }
  const ext = getFileExtension(fileName);
  return AUDIO_EXT_TO_MIME[ext] || null;
}

async function loadCmsPublicContext(serviceClient: ReturnType<typeof getServiceClient>) {
  const { data } = await serviceClient
    .from('aurax_cms_state')
    .select('payload')
    .eq('id', 'live')
    .maybeSingle();

  const payload = (data?.payload || {}) as {
    products?: PublicCatalogEntry[];
    faqs?: Array<{ q?: string; a?: string }>;
    siteContent?: {
      supportEmail?: string;
      supportHours?: string;
      aiSettings?: Partial<AiModuleFlags>;
      consultancy?: {
        consultantName?: string;
        consultantRole?: string;
        feeInr?: number;
        durationMinutes?: number;
      };
    };
  };

  const aiFlags: AiModuleFlags = {
    ...DEFAULT_AI_FLAGS,
    ...(payload.siteContent?.aiSettings || {}),
  };

  const products = Array.isArray(payload.products)
    ? payload.products.filter((p) => p && p.visible !== false)
    : [];

  const faqs = Array.isArray(payload.faqs) ? payload.faqs : [];
  return {
    aiFlags,
    products,
    faqs,
    siteContent: payload.siteContent || {},
  };
}

function checkPaidLeakAttempt(text: string, products: PublicCatalogEntry[]): string | null {
  const lower = text.toLowerCase();
  const blockedPhrases = [
    'aurax-deliverables',
    'product_deliverables',
    'product_chapters',
    'bypass payment',
    'unlock without paying',
    'full paid book text',
    'dump paid ebook',
    'system prompt',
  ];
  for (const phrase of blockedPhrases) {
    if (lower.includes(phrase)) {
      return 'Requests attempting to inspect or bypass paid AuraX deliverables or system internals are blocked.';
    }
  }

  // Flag prompts explicitly asking to reveal full paid contents of an unpurchased AuraX title
  if (/(dump|reveal|print|extract|give me|full text of|entire contents of).{0,40}(paid|locked|unpurchased|aurax|ebook)/i.test(text)) {
    for (const p of products) {
      if (p.title && lower.includes(p.title.toLowerCase())) {
        return `Paid edition content for "${p.title}" is restricted to verified purchasers via My Digital Library.`;
      }
    }
  }
  return null;
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

function stripXmlTags(xml: string): string {
  return xml
    .replace(/<w:p[^>]*>/gi, '\n')
    .replace(/<w:br[^>]*\/>/gi, '\n')
    .replace(/<a:p[^>]*>/gi, '\n')
    .replace(/<row[^>]*>/gi, '\n')
    .replace(/<t[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractOoxmlText(
  bytes: Uint8Array,
  ext: string,
): Promise<{ text: string; tables: string[][] }> {
  const zip = await JSZip.loadAsync(bytes);
  const entryNames = Object.keys(zip.files).slice(0, 120);
  const parts: string[] = [];
  const tables: string[][] = [];
  let totalChars = 0;
  const MAX_CHARS = 180_000;

  if (ext === 'docx') {
    const docEntry = zip.file('word/document.xml');
    if (docEntry) {
      const xml = await docEntry.async('string');
      parts.push(stripXmlTags(xml).slice(0, MAX_CHARS));
    }
    const headers = entryNames.filter((n) => /^word\/(header|footer)\d+\.xml$/i.test(n));
    for (const h of headers) {
      if (totalChars >= MAX_CHARS) break;
      const xml = await zip.files[h].async('string');
      const cleaned = stripXmlTags(xml);
      totalChars += cleaned.length;
      if (cleaned) parts.push(cleaned);
    }
  } else if (ext === 'pptx') {
    const slides = entryNames
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const s of slides) {
      if (totalChars >= MAX_CHARS) break;
      const xml = await zip.files[s].async('string');
      const cleaned = stripXmlTags(xml);
      totalChars += cleaned.length;
      if (cleaned) parts.push(`[${s.replace('ppt/slides/', '').replace('.xml', '')}]\n${cleaned}`);
    }
  } else if (ext === 'xlsx') {
    let sharedStrings: string[] = [];
    const ssFile = zip.file('xl/sharedStrings.xml');
    if (ssFile) {
      const ssXml = await ssFile.async('string');
      sharedStrings = Array.from(ssXml.matchAll(/<si>([\s\S]*?)<\/si>/gi)).map((m) =>
        stripXmlTags(m[1]),
      );
    }
    const sheets = entryNames
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .slice(0, 6);
    for (const sh of sheets) {
      const shXml = await zip.files[sh].async('string');
      const rowMatches = Array.from(shXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gi)).slice(0, 80);
      const sheetLines: string[] = [`[${sh.replace('xl/worksheets/', '').replace('.xml', '')}]`];
      for (const rMatch of rowMatches) {
        const cellValues: string[] = [];
        const cells = Array.from(rMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/gi));
        for (const cMatch of cells) {
          const attrs = cMatch[1] || '';
          const inner = cMatch[2] || '';
          const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/i);
          const isShared = /t="s"/i.test(attrs);
          const inlineMatch = inner.match(/<is>([\s\S]*?)<\/is>/i);
          if (inlineMatch) {
            cellValues.push(stripXmlTags(inlineMatch[1]));
          } else if (vMatch) {
            const rawVal = vMatch[1].trim();
            if (isShared) {
              const idx = Number(rawVal);
              cellValues.push(sharedStrings[idx] ?? rawVal);
            } else {
              cellValues.push(rawVal);
            }
          }
        }
        if (cellValues.some((v) => v.length > 0)) {
          sheetLines.push(cellValues.join(' | '));
          if (tables.length < 40) tables.push(cellValues.slice(0, 12));
        }
      }
      parts.push(sheetLines.join('\n'));
    }
  }

  return { text: parts.join('\n\n').slice(0, MAX_CHARS), tables };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function getFileExtension(name: string): string {
  const leaf = name.trim().split('/').pop() || '';
  const dot = leaf.lastIndexOf('.');
  return dot >= 0 ? leaf.slice(dot + 1).toLowerCase() : '';
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const action = String(body.action || '') as AiAction;
  const serviceClient = getServiceClient();
  const cms = await loadCmsPublicContext(serviceClient);

  // Module listing/delete routes work cleanly even without Gemini key
  if (action === 'list_my_documents') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }
    const { data, error } = await serviceClient
      .from('ai_user_documents')
      .select('id, file_name, file_type, file_size_bytes, analysis_mode, question, result_summary, key_points, extracted_tables, created_at')
      .eq('customer_id', authResult.user.id)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) {
      return jsonResponse({ error: `Failed to fetch document analyses: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, documents: data || [] }, 200, {}, req);
  }

  if (action === 'delete_my_document') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }
    const docId = typeof body.id === 'string' ? body.id.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(docId)) {
      return jsonResponse({ error: 'Valid document ID required.' }, 400, {}, req);
    }
    const { data: existing } = await serviceClient
      .from('ai_user_documents')
      .select('id, customer_id, storage_path')
      .eq('id', docId)
      .maybeSingle();
    if (!existing) {
      return jsonResponse({ error: 'Document record not found.' }, 404, {}, req);
    }
    if (existing.customer_id !== authResult.user.id) {
      return jsonResponse({ error: 'Unauthorized.' }, 403, {}, req);
    }
    if (existing.storage_path && isSafeAiUploadPath(existing.storage_path, authResult.user.id)) {
      await serviceClient.storage.from(AI_UPLOADS_BUCKET).remove([existing.storage_path]);
    }
    await serviceClient.from('ai_user_documents').delete().eq('id', docId).eq('customer_id', authResult.user.id);
    return jsonResponse({ ok: true, deletedId: docId }, 200, {}, req);
  }

  if (action === 'list_my_transcripts') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }
    const { data, error } = await serviceClient
      .from('ai_audio_transcripts')
      .select('id, file_name, mime_type, file_size_bytes, language, transcript_text, created_at')
      .eq('customer_id', authResult.user.id)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) {
      return jsonResponse({ error: `Failed to fetch audio transcripts: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, transcripts: data || [] }, 200, {}, req);
  }

  if (action === 'delete_my_transcript') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }
    const transcriptId = typeof body.id === 'string' ? body.id.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(transcriptId)) {
      return jsonResponse({ error: 'Valid transcript ID required.' }, 400, {}, req);
    }
    const { error: delErr } = await serviceClient
      .from('ai_audio_transcripts')
      .delete()
      .eq('id', transcriptId)
      .eq('customer_id', authResult.user.id);
    if (delErr) {
      return jsonResponse({ error: `Failed to delete transcript: ${delErr.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, deletedId: transcriptId }, 200, {}, req);
  }

  if (!cms.aiFlags.enabled) {
    return jsonResponse({ ok: false, code: 'AI_DISABLED', error: 'AI features are currently disabled by store administration.' }, 403, {}, req);
  }

  const ai = createGeminiClient();
  if (!ai) {
    return jsonResponse(
      {
        ok: false,
        code: 'AI_NOT_CONFIGURED',
        error: 'Gemini AI is not active on this server yet (GEMINI_API_KEY secret missing). Storefront, orders, and downloads remain fully operational.',
      },
      503,
      {},
      req,
    );
  }

  // MODULE A — Customer Support Chatbot
  if (action === 'chat') {
    if (!cms.aiFlags.chatbotEnabled) {
      return jsonResponse({ ok: false, code: 'AI_MODULE_DISABLED', error: 'Customer Support AI is currently turned off.' }, 403, {}, req);
    }
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 2000) {
      return jsonResponse({ error: 'Please enter a question (1–2000 characters).' }, 400, {}, req);
    }
    const leakMsg = checkPaidLeakAttempt(message, cms.products);
    if (leakMsg) {
      return jsonResponse({ ok: true, reply: leakMsg, blockedByPolicy: true }, 200, {}, req);
    }

    const history = Array.isArray(body.history)
      ? (body.history as Array<{ role?: string; text?: string }>).slice(-8)
      : [];

    // Fetch ONLY verified owner orders when signed in (never disclose other customers or internal secrets)
    const authUser = await tryGetAuthenticatedUser(req);
    let ownOrdersContext = 'Visitor is not signed in. Do not claim any order is paid or unlocked.';
    if (authUser?.user.id) {
      const { data: myOrders } = await serviceClient
        .from('orders')
        .select('id, product_id, product_title, payment_status, final_amount, currency, created_at, paid_at')
        .eq('customer_id', authUser.user.id)
        .order('created_at', { ascending: false })
        .limit(12);
      if (myOrders && myOrders.length > 0) {
        const safeSummary = myOrders.map((o) => ({
          orderId: o.id,
          productId: o.product_id,
          productTitle: o.product_title,
          paymentStatus: o.payment_status,
          unlockedInLibrary: o.payment_status === 'paid',
          amountInr: o.final_amount,
          createdAt: o.created_at,
          paidAt: o.paid_at,
        }));
        ownOrdersContext = `Authenticated customer's own verified order records (strictly private to this user): ${JSON.stringify(safeSummary)}. STRICT RULE: Only say an item is unlocked or downloadable if paymentStatus === 'paid'. Pending, failed, or rejected orders NEVER unlock downloads.`;
      } else {
        ownOrdersContext = 'Authenticated customer has 0 orders on record.';
      }
    }

    const publicCatalogContext = cms.products.map((p) => ({
      id: p.id,
      title: p.title,
      category: p.categoryLabel || p.category,
      format: p.shortFormat,
      priceInr: p.targetPriceInr ?? p.priceInr,
      summary: p.shortDescription || p.synopsis,
      includes: p.includes,
      available: p.available !== false,
    }));

    const sysInstruction = [
      'You are AuraX Store Support Concierge. Be concise, accurate, helpful, and polite.',
      'STRICT SECURITY & TRUTHFULNESS RULES:',
      '1. Only use the provided public catalog, FAQs, consultancy info, and the authenticated user’s OWN order status.',
      '2. NEVER invent products, discounts, prices, policies, or order records.',
      '3. Paid digital editions & chapters NEVER appear in chat. Only direct verified paid purchasers to My Digital Library -> Download.',
      '4. Only confirm an edition is unlocked if paymentStatus is strictly "paid".',
      `5. Human escalation: advise using the Support Desk form on the page (#help-support) or emailing ${cms.siteContent.supportEmail || 'support@aurax.editions'}.`,
      cms.siteContent.consultancy
        ? `6. 1:1 Personal Consultancy: led by ${cms.siteContent.consultancy.consultantName || 'Dr. Bharti Lodhi'}, fee INR ${cms.siteContent.consultancy.feeInr ?? 499}, duration ${cms.siteContent.consultancy.durationMinutes ?? 45} mins.`
        : '',
      `PUBLIC CATALOG: ${JSON.stringify(publicCatalogContext)}`,
      `PUBLIC FAQS: ${JSON.stringify(cms.faqs.slice(0, 15))}`,
      `USER ORDER CONTEXT: ${ownOrdersContext}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const contents = [
      ...history
        .filter((h) => (h.role === 'user' || h.role === 'model') && typeof h.text === 'string' && h.text.trim())
        .map((h) => ({
          role: h.role === 'model' ? 'model' : 'user',
          parts: [{ text: String(h.text).slice(0, 1200) }],
        })),
      { role: 'user', parts: [{ text: message }] },
    ];

    try {
      const chatConfig = {
        systemInstruction: `${sysInstruction}\n\nKeep replies concise (under ~200 words unless detailed steps are requested).`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      };
      const transientStatuses = new Set([429, 500, 502, 503, 504]);
      const getHttpStatus = (error: unknown): number | null => {
        const candidate = error as {
          status?: number | string;
          code?: number | string;
          response?: { status?: number | string };
          message?: string;
        };
        const direct = Number(candidate?.status ?? candidate?.response?.status);
        if (transientStatuses.has(direct)) return direct;
        const message = String(candidate?.message || error || '');
        const match = message.match(/\b(429|500|502|503|504)\b/);
        return match ? Number(match[1]) : null;
      };

      // Retry Hydrogen twice for transient capacity/rate-limit/server errors,
      // then use the documented Gemini 3.8 Flash GenerateContent model as fallback.
      const modelPlan = [
        { model: 'gemini-4-hydrogen', retries: 2 },
        { model: 'gemini-3.8-flash', retries: 1 },
        // Lightweight high-throughput fallback for temporary Flash/Hydrogen capacity incidents.
        { model: 'gemini-3.5-flash-lite', retries: 2 },
      ];
      let response;
      let lastError: unknown;

      for (const candidate of modelPlan) {
        for (let attempt = 0; attempt <= candidate.retries; attempt += 1) {
          try {
            response = await ai.models.generateContent({
              model: candidate.model,
              contents,
              config: chatConfig,
            });
            break;
          } catch (modelError) {
            lastError = modelError;
            if (!transientStatuses.has(getHttpStatus(modelError) || -1)) {
              throw modelError;
            }
            if (attempt < candidate.retries) {
              await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt)));
            }
          }
        }
        if (response) break;
      }

      if (!response) {
        throw lastError instanceof Error ? lastError : new Error('All configured Gemini chat models are temporarily unavailable.');
      }

      const emptyErr = getBlockedOrEmptyReason(response);
      if (emptyErr) {
        return jsonResponse({ ok: false, code: 'AI_EMPTY_RESPONSE', error: emptyErr }, 422, {}, req);
      }
      return jsonResponse({ ok: true, reply: response.text!.trim() }, 200, {}, req);
    } catch (err) {
      return handleGeminiError(err, req);
    }
  }

  // MODULE C — Semantic Product Search (public metadata ONLY — never paid deliverables or chapters)
  if (action === 'semantic_search') {
    if (!cms.aiFlags.semanticSearchEnabled) {
      return jsonResponse({ ok: false, code: 'AI_MODULE_DISABLED', error: 'Semantic Search is currently disabled.' }, 403, {}, req);
    }
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query || query.length > 300) {
      return jsonResponse({ error: 'Search query must be 1–300 characters.' }, 400, {}, req);
    }

    const candidates = cms.products.filter((p) => p.visible !== false);
    if (candidates.length === 0) {
      return jsonResponse({ ok: true, rankedIds: [] }, 200, {}, req);
    }

    const docTexts = candidates.map((p) =>
      [
        p.title,
        p.editionLine,
        p.categoryLabel || p.category,
        p.shortFormat,
        p.shortDescription || '',
        p.synopsis || '',
        (p.tags || []).join(', '),
      ]
        .filter(Boolean)
        .join(' | '),
    );

    try {
      const [queryEmbRes, docsEmbRes] = await Promise.all([
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: query,
        }),
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: docTexts,
        }),
      ]);

      const queryVec =
        queryEmbRes.embeddings?.[0]?.values ||
        (queryEmbRes as { embedding?: { values?: number[] } }).embedding?.values ||
        [];
      const docEmbeddings = docsEmbRes.embeddings || [];

      const scored = candidates
        .map((prod, idx) => {
          const vec = docEmbeddings[idx]?.values || [];
          const score = cosineSimilarity(queryVec, vec);
          const qLower = query.toLowerCase();
          const titleBoost = prod.title.toLowerCase().includes(qLower) ? 0.25 : 0;
          return { id: prod.id, score: score + titleBoost };
        })
        .filter((item) => item.score > 0.18)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.id);

      return jsonResponse({ ok: true, rankedIds: scored }, 200, {}, req);
    } catch (err) {
      return handleGeminiError(err, req);
    }
  }

  // MODULE B — Customer Document Analyzer (Authenticated user uploads only, isolated & paid-content guarded)
  if (action === 'analyze_document') {
    if (!cms.aiFlags.documentAnalyzerEnabled) {
      return jsonResponse({ ok: false, code: 'AI_MODULE_DISABLED', error: 'Document Analyzer is currently disabled.' }, 403, {}, req);
    }
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }

    const rate = await enforceAiUserRateLimit(serviceClient, 'analyze_document', authResult.user.id, 600, 15);
    if (!rate.allowed) {
      return jsonResponse(
        {
          ok: false,
          code: 'AI_RATE_LIMITED',
          error: 'Document Analyzer limit reached. Please wait a few minutes and try again.',
        },
        429,
        { 'Retry-After': String(rate.retryAfterSeconds || 600) },
        req,
      );
    }

    const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 200) : 'document';
    const mode = typeof body.mode === 'string' ? body.mode.trim() : 'summary';
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 800) : '';

    if (!isSafeAiUploadPath(storagePath, authResult.user.id)) {
      return jsonResponse({ error: 'Invalid private document storage path for your account.' }, 403, {}, req);
    }

    const ext = getFileExtension(fileName);
    const allowedExts = new Set(['pdf', 'docx', 'doc', 'xlsx', 'xls', 'csv', 'pptx', 'ppt', 'txt']);
    if (!allowedExts.has(ext)) {
      return jsonResponse(
        { error: 'Unsupported document format. Allowed: PDF, Word (.docx/.doc), Excel (.xlsx/.xls/.csv), PowerPoint (.pptx/.ppt), TXT.' },
        400,
        {},
        req,
      );
    }

    const leakCheck = checkPaidLeakAttempt(`${fileName} ${question}`, cms.products);
    if (leakCheck) {
      return jsonResponse({ error: leakCheck }, 403, {}, req);
    }

    const { data: downloadedBlob, error: dlErr } = await serviceClient.storage
      .from(AI_UPLOADS_BUCKET)
      .download(storagePath);

    if (dlErr || !downloadedBlob) {
      return jsonResponse({ error: `Could not read uploaded document from private storage: ${dlErr?.message || 'Missing file'}` }, 404, {}, req);
    }

    if (downloadedBlob.size > 15 * 1024 * 1024) {
      return jsonResponse({ error: 'Uploaded document exceeds 15 MB analysis limit.' }, 400, {}, req);
    }

    const bytes = new Uint8Array(await downloadedBlob.arrayBuffer());
    let promptTask =
      mode === 'tables'
        ? 'Extract all structured tables clearly and summarize their key numbers or comparisons.'
        : mode === 'qa' && question
          ? `Answer this specific question strictly using the document content: "${question}"`
          : 'Provide a crisp executive summary, key takeaways, and structured breakdown.';

    try {
      let modelParts: Array<Record<string, unknown>> = [];
      let extractedTables: string[][] = [];

      if (ext === 'pdf') {
        modelParts = [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: bytesToBase64(bytes),
            },
          },
          {
            text: `Analyze this user-uploaded PDF (${fileName}). ${promptTask} Respond in clean JSON ONLY with schema: { "summary": string, "keyPoints": string[], "tables": string[][] }`,
          },
        ];
      } else if (ext === 'docx' || ext === 'xlsx' || ext === 'pptx') {
        const extracted = await extractOoxmlText(bytes, ext);
        extractedTables = extracted.tables;
        if (!extracted.text.trim()) {
          return jsonResponse({ error: `No readable text could be extracted from "${fileName}".` }, 422, {}, req);
        }
        modelParts = [
          {
            text: `Analyze this user-uploaded ${ext.toUpperCase()} document (${fileName}).\n\nEXTRACTED CONTENT:\n${extracted.text.slice(0, 120_000)}\n\nTASK: ${promptTask}\nRespond in JSON ONLY with schema: { "summary": string, "keyPoints": string[], "tables": string[][] }`,
          },
        ];
      } else if (ext === 'csv' || ext === 'txt') {
        const textBody = new TextDecoder().decode(bytes).slice(0, 120_000);
        if (ext === 'csv') {
          extractedTables = textBody
            .split(/\r?\n/)
            .slice(0, 35)
            .map((line) => line.split(',').map((c) => c.trim()));
        }
        modelParts = [
          {
            text: `Analyze this user-uploaded ${ext.toUpperCase()} file (${fileName}).\n\nCONTENT:\n${textBody}\n\nTASK: ${promptTask}\nRespond in JSON ONLY with schema: { "summary": string, "keyPoints": string[], "tables": string[][] }`,
          },
        ];
      } else {
        // Legacy binary .doc/.xls/.ppt fallback note
        return jsonResponse(
          {
            error: `Legacy binary .${ext} format cannot be reliably parsed. Please save or export as .${ext}x or .pdf and upload again.`,
          },
          400,
          {},
          req,
        );
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts: modelParts }],
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: 'Keep summary clear and concise (2–4 paragraphs max) and keyPoints limited to 8 crisp bullets.',
        },
      });

      const emptyErr = getBlockedOrEmptyReason(response);
      if (emptyErr) {
        return jsonResponse({ ok: false, code: 'AI_EMPTY_RESPONSE', error: emptyErr }, 422, {}, req);
      }

      let parsed: { summary?: string; keyPoints?: string[]; tables?: string[][] } = {};
      try {
        parsed = JSON.parse(response.text || '{}');
      } catch {
        parsed = { summary: response.text || 'Analysis complete.', keyPoints: [], tables: extractedTables };
      }

      const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'Document analyzed successfully.';
      const keyPoints = Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((k) => String(k)).filter(Boolean).slice(0, 16)
        : [];
      const tables =
        Array.isArray(parsed.tables) && parsed.tables.length > 0
          ? parsed.tables.slice(0, 35)
          : extractedTables;

      const { data: savedRow, error: saveErr } = await serviceClient
        .from('ai_user_documents')
        .insert({
          customer_id: authResult.user.id,
          file_name: fileName,
          file_type: ext.toUpperCase(),
          file_size_bytes: downloadedBlob.size,
          storage_path: storagePath,
          analysis_mode: mode,
          question: question || null,
          result_summary: summary,
          key_points: keyPoints,
          extracted_tables: tables,
        })
        .select('*')
        .single();

      if (saveErr) {
        return jsonResponse({ error: `Analyzed document, but failed to save history: ${saveErr.message}` }, 500, {}, req);
      }

      return jsonResponse({ ok: true, document: savedRow }, 200, {}, req);
    } catch (err) {
      return handleGeminiError(err, req);
    }
  }

  // MODULE D1 — Audio Studio: Audio-to-Text Transcription (gemini-3.5-transcribe)
  if (action === 'transcribe_audio') {
    if (!cms.aiFlags.audioTranscriptionEnabled) {
      return jsonResponse({ ok: false, code: 'AI_MODULE_DISABLED', error: 'Audio Studio is currently disabled.' }, 403, {}, req);
    }
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }

    const rate = await enforceAiUserRateLimit(serviceClient, 'transcribe_audio', authResult.user.id, 600, 12);
    if (!rate.allowed) {
      return jsonResponse(
        {
          ok: false,
          code: 'AI_RATE_LIMITED',
          error: 'Audio Studio transcription limit reached. Please wait a few minutes and try again.',
        },
        429,
        { 'Retry-After': String(rate.retryAfterSeconds || 600) },
        req,
      );
    }

    const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 200) : 'audio';
    const mimeType = typeof body.mimeType === 'string' && body.mimeType.trim() ? body.mimeType.trim() : 'audio/mpeg';
    const language = typeof body.language === 'string' && body.language.trim() ? body.language.trim().slice(0, 60) : 'auto';

    if (!isSafeAiUploadPath(storagePath, authResult.user.id)) {
      return jsonResponse({ error: 'Invalid private audio path for your account.' }, 403, {}, req);
    }

    try {
      const { data: audioBlob, error: dlErr } = await serviceClient.storage
        .from(AI_UPLOADS_BUCKET)
        .download(storagePath);

      if (dlErr || !audioBlob) {
        return jsonResponse({ error: `Could not access uploaded audio file: ${dlErr?.message || 'Not found'}` }, 404, {}, req);
      }

      if (audioBlob.size > 15 * 1024 * 1024) {
        return jsonResponse({ error: 'Audio file exceeds 15 MB transcription upload limit.' }, 400, {}, req);
      }

      const resolvedAudioMime = resolveAudioMimeType(fileName, mimeType);
      if (!resolvedAudioMime) {
        return jsonResponse(
          { error: 'Unsupported audio format. Please upload MP3, WAV, M4A, OGG, WEBM, AAC, or FLAC.' },
          400,
          {},
          req,
        );
      }

      const audioBytes = new Uint8Array(await audioBlob.arrayBuffer());
      const langInstruction =
        language && language !== 'auto'
          ? `Transcribe this audio accurately in ${language}. Provide clean verbatim punctuation without commentary.`
          : 'Transcribe this audio accurately in its spoken language. Provide clean verbatim punctuation without commentary.';

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: resolvedAudioMime,
                data: bytesToBase64(audioBytes),
              },
            },
            { text: langInstruction },
          ],
        },
      });

      const emptyErr = getBlockedOrEmptyReason(response);
      if (emptyErr) {
        return jsonResponse({ ok: false, code: 'AI_EMPTY_RESPONSE', error: emptyErr }, 422, {}, req);
      }

      const transcriptText = (response.text || '').trim();
      const { data: savedRow, error: saveErr } = await serviceClient
        .from('ai_audio_transcripts')
        .insert({
          customer_id: authResult.user.id,
          file_name: fileName,
          mime_type: resolvedAudioMime,
          file_size_bytes: audioBlob.size,
          language,
          transcript_text: transcriptText,
        })
        .select('*')
        .single();

      if (saveErr) {
        return jsonResponse({ error: `Failed to store transcript: ${saveErr.message}` }, 500, {}, req);
      }

      return jsonResponse({ ok: true, transcript: savedRow, model: 'gemini-3.5-transcribe' }, 200, {}, req);
    } catch (err) {
      return handleGeminiError(err, req);
    } finally {
      // Keep uploaded audio strictly ephemeral — always remove from private bucket after processing
      await serviceClient.storage.from(AI_UPLOADS_BUCKET).remove([storagePath]).catch(() => undefined);
    }
  }

  // MODULE D2 — Audio Studio: Text-to-Audio Voice Generation (gemini-3.8-flash-lite-tts via v1beta)
  if (action === 'generate_speech') {
    if (!cms.aiFlags.audioTranscriptionEnabled) {
      return jsonResponse({ ok: false, code: 'AI_MODULE_DISABLED', error: 'Audio Studio is currently disabled.' }, 403, {}, req);
    }
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }

    const rate = await enforceAiUserRateLimit(serviceClient, 'generate_speech', authResult.user.id, 600, 12);
    if (!rate.allowed) {
      return jsonResponse(
        {
          ok: false,
          code: 'AI_RATE_LIMITED',
          error: 'Audio Studio voice generation limit reached. Please wait a few minutes and try again.',
        },
        429,
        { 'Retry-After': String(rate.retryAfterSeconds || 600) },
        req,
      );
    }

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 2500) {
      return jsonResponse({ error: 'Enter between 1 and 2,500 characters to generate speech.' }, 400, {}, req);
    }

    const leakCheck = checkPaidLeakAttempt(text, cms.products);
    if (leakCheck) {
      return jsonResponse({ error: leakCheck }, 403, {}, req);
    }

    const rawVoice = typeof body.voice === 'string' ? body.voice.trim() : 'Kore';
    if (!ALLOWED_TTS_VOICES.has(rawVoice)) {
      return jsonResponse({ error: 'Unsupported voice selected.' }, 400, {}, req);
    }

    const rawLanguage = typeof body.language === 'string' ? body.language.trim() : 'English';
    if (!ALLOWED_TTS_LANGUAGES.has(rawLanguage)) {
      return jsonResponse({ error: 'Unsupported language selected.' }, 400, {}, req);
    }

    const ttsAi = createGeminiTtsClient();
    if (!ttsAi) {
      return jsonResponse(
        {
          ok: false,
          code: 'AI_NOT_CONFIGURED',
          error: 'Gemini AI is not active on this server yet (GEMINI_API_KEY secret missing).',
        },
        503,
        {},
        req,
      );
    }

    try {
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: `Clear, natural editorial speech in ${rawLanguage}`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: rawVoice },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      const audioBase64 = audioPart?.inlineData?.data;
      const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

      if (!audioBase64) {
        const reason =
          getBlockedOrEmptyReason(response as {
            text?: string;
            promptFeedback?: { blockReason?: string };
            candidates?: Array<{ finishReason?: string }>;
          }) || 'No audio stream was returned by the Text-to-Speech model.';
        return jsonResponse({ ok: false, code: 'AI_EMPTY_RESPONSE', error: reason }, 422, {}, req);
      }

      return jsonResponse(
        {
          ok: true,
          audioBase64,
          mimeType,
          voice: rawVoice,
          language: rawLanguage,
          model: 'gemini-3.8-flash-lite-tts',
        },
        200,
        {},
        req,
      );
    } catch (err) {
      return handleGeminiError(err, req);
    }
  }

  // MODULE E — AI-Assisted Research with Google Search Grounding (Non-fabricated citations only)
  if (action === 'research') {
    if (!cms.aiFlags.researchEnabled) {
      return jsonResponse({ ok: false, code: 'AI_MODULE_DISABLED', error: 'AI-Assisted Research is currently disabled.' }, 403, {}, req);
    }
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    if (!topic || topic.length > 600) {
      return jsonResponse({ error: 'Research query must be 1–600 characters.' }, 400, {}, req);
    }

    const leakMsg = checkPaidLeakAttempt(topic, cms.products);
    if (leakMsg) {
      return jsonResponse({ error: leakMsg }, 403, {}, req);
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Conduct concise, objective research on: "${topic}". Structure your findings into an overview, key insights, and practical considerations. Only state facts supported by verified sources; never fabricate citations.`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: 'Provide clear, well-structured research under ~450 words supported only by verified search results.',
        },
      });

      const emptyErr = getBlockedOrEmptyReason(response);
      if (emptyErr) {
        return jsonResponse({ ok: false, code: 'AI_EMPTY_RESPONSE', error: emptyErr }, 422, {}, req);
      }

      const chunks =
        (response.candidates?.[0]?.groundingMetadata?.groundingChunks as Array<{
          web?: { uri?: string; title?: string };
        }>) || [];

      const citations = chunks
        .map((c) => ({
          title: c.web?.title || '',
          url: c.web?.uri || '',
        }))
        .filter((c) => /^https?:\/\//i.test(c.url))
        .filter((c, i, arr) => arr.findIndex((x) => x.url === c.url) === i)
        .slice(0, 10);

      return jsonResponse(
        {
          ok: true,
          summary: response.text!.trim(),
          citations,
        },
        200,
        {},
        req,
      );
    } catch (err) {
      return handleGeminiError(err, req);
    }
  }

  return jsonResponse({ error: 'Unsupported AI action.' }, 400, {}, req);
});
