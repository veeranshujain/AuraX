import { getSupabaseClient } from './supabaseCms';

export interface AiChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface AiDocumentRecord {
  id: string;
  file_name: string;
  file_type: string;
  file_size_bytes: number;
  analysis_mode: string;
  question: string | null;
  result_summary: string;
  key_points: string[];
  extracted_tables: string[][];
  created_at: string;
}

export interface AiTranscriptRecord {
  id: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  language: string;
  transcript_text: string;
  created_at: string;
}

export interface AiResearchCitation {
  title: string;
  url: string;
}

export type AiEdgeErrorCode =
  | 'EDGE_FUNCTION_UNREACHABLE'
  | 'EDGE_FUNCTION_NOT_FOUND'
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'AI_DISABLED'
  | 'AI_MODULE_DISABLED'
  | 'AI_NOT_CONFIGURED'
  | 'AI_INVALID_KEY'
  | 'AI_RATE_LIMITED'
  | 'AI_UNAVAILABLE'
  | 'AI_EMPTY_RESPONSE'
  | 'INVALID_REQUEST'
  | 'SERVER_ERROR';

export interface TtsVoiceOption {
  id: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  label: string;
  tone: string;
}

export const TTS_SUPPORTED_VOICES: TtsVoiceOption[] = [
  { id: 'Kore', label: 'Kore', tone: 'Clear Studio Neutral' },
  { id: 'Puck', label: 'Puck', tone: 'Bright & Crisp' },
  { id: 'Charon', label: 'Charon', tone: 'Deep Editorial' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Resonant & Steady' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Warm & Calm' },
];

export const TTS_SUPPORTED_LANGUAGES = [
  'English',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Japanese',
  'Arabic',
] as const;

export type TtsLanguage = (typeof TTS_SUPPORTED_LANGUAGES)[number];

export interface GeneratedSpeechResult {
  ok: boolean;
  audioBase64?: string;
  mimeType?: string;
  voice?: string;
  language?: string;
  model?: string;
  error?: string;
  code?: string;
}

export async function parseEdgeErrorResponse(
  fnName: string,
  error: { name?: string; message?: string; context?: Response },
): Promise<{ ok: false; code: string; status?: number; error: string }> {
  const ctx = error.context;
  const status = typeof ctx?.status === 'number' ? ctx.status : undefined;

  if (ctx && typeof ctx.clone === 'function') {
    try {
      const parsed = (await ctx.clone().json()) as { error?: unknown; code?: unknown };
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        return {
          ok: false,
          code:
            typeof parsed.code === 'string' && parsed.code.trim()
              ? parsed.code
              : status === 401
                ? 'AUTH_REQUIRED'
                : status === 404
                  ? 'EDGE_FUNCTION_NOT_FOUND'
                  : 'SERVER_ERROR',
          status,
          error: parsed.error.trim(),
        };
      }
    } catch {
      try {
        const text = (await ctx.clone().text()).trim();
        if (text && !text.startsWith('<')) {
          return {
            ok: false,
            code: status === 404 ? 'EDGE_FUNCTION_NOT_FOUND' : 'SERVER_ERROR',
            status,
            error: text.slice(0, 260),
          };
        }
      } catch {
        // ignore text read fallback
      }
    }
  }

  if (status === 404) {
    return {
      ok: false,
      code: 'EDGE_FUNCTION_NOT_FOUND',
      status: 404,
      error: `Edge Function "${fnName}" is not deployed on Supabase yet (HTTP 404). Deploy "${fnName}" and set GEMINI_API_KEY in Supabase Edge Function secrets.`,
    };
  }
  if (status === 401) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      status: 401,
      error: 'Authentication required. Please sign in to use this AI tool.',
    };
  }
  if (status === 403) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      status: 403,
      error: 'Access denied or this AI module is disabled in Admin Settings.',
    };
  }
  if (status === 429) {
    return {
      ok: false,
      code: 'AI_RATE_LIMITED',
      status: 429,
      error: 'AI quota or rate limit reached. Please wait a moment and retry.',
    };
  }
  if (status === 503) {
    return {
      ok: false,
      code: 'AI_NOT_CONFIGURED',
      status: 503,
      error: 'Gemini AI secret (GEMINI_API_KEY) is not configured on the Supabase Edge Function.',
    };
  }
  if (status === 502) {
    return {
      ok: false,
      code: 'AI_UNAVAILABLE',
      status: 502,
      error: 'Upstream AI model request failed. Please try again.',
    };
  }

  const rawMsg = (error.message || '').trim();
  const isFetchFailure =
    error.name === 'FunctionsFetchError' ||
    /failed to send a request to the edge function/i.test(rawMsg) ||
    /failed to fetch/i.test(rawMsg);

  if (isFetchFailure) {
    return {
      ok: false,
      code: 'EDGE_FUNCTION_UNREACHABLE',
      status,
      error: `Could not reach the "${fnName}" Edge Function. Either it is not deployed yet on Supabase (returning 404 on preflight) or the network/CORS request was blocked.`,
    };
  }

  return {
    ok: false,
    code: 'SERVER_ERROR',
    status,
    error: rawMsg || `Request to "${fnName}" failed.`,
  };
}

async function invokeAiEdge<T>(
  body: Record<string, unknown>,
): Promise<T & { ok?: boolean; code?: string; status?: number; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      code: 'EDGE_FUNCTION_UNREACHABLE',
      error: 'Supabase client is not configured (missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY).',
    } as T & { ok?: boolean; code?: string; status?: number; error?: string };
  }

  const headers: Record<string, string> = {};
  try {
    const { data: sessionData } = await client.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // allow public actions cleanly if session lookup fails
  }

  try {
    const { data, error } = await client.functions.invoke('ai-studio', {
      body,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    });
    if (error) {
      return (await parseEdgeErrorResponse(
        'ai-studio',
        error as { name?: string; message?: string; context?: Response },
      )) as T & { ok?: boolean; code?: string; status?: number; error?: string };
    }
    if (data && typeof data === 'object' && (data as { ok?: boolean }).ok === false) {
      return data as T & { ok?: boolean; code?: string; status?: number; error?: string };
    }
    return (data || { ok: true }) as T & { ok?: boolean; code?: string; status?: number; error?: string };
  } catch (err) {
    return {
      ok: false,
      code: 'EDGE_FUNCTION_UNREACHABLE',
      error:
        err instanceof Error
          ? err.message
          : 'Unexpected network error reaching ai-studio Edge Function.',
    } as T & { ok?: boolean; code?: string; status?: number; error?: string };
  }
}

export async function sendAiSupportChat(
  message: string,
  history: AiChatTurn[],
): Promise<{ ok: boolean; reply?: string; blockedByPolicy?: boolean; error?: string }> {
  return invokeAiEdge({ action: 'chat', message, history });
}

export async function runAiSemanticSearch(
  query: string,
): Promise<{ ok: boolean; rankedIds?: string[]; error?: string }> {
  return invokeAiEdge({ action: 'semantic_search', query });
}

export async function uploadPrivateUserFileForAi(
  userId: string,
  file: File,
): Promise<{ ok: boolean; storagePath?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 120) || 'upload.bin';
  const storagePath = `${userId}/${Date.now()}-${cleanName}`;
  const { error } = await client.storage.from('aurax-ai-uploads').upload(storagePath, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  });
  if (error) {
    return { ok: false, error: `Upload failed: ${error.message}` };
  }
  return { ok: true, storagePath };
}

export async function analyzeUserDocumentWithAi(input: {
  storagePath: string;
  fileName: string;
  mode: 'summary' | 'tables' | 'qa';
  question?: string;
}): Promise<{ ok: boolean; document?: AiDocumentRecord; error?: string }> {
  return invokeAiEdge({ action: 'analyze_document', ...input });
}

export async function listMyAiDocuments(): Promise<{
  ok: boolean;
  documents?: AiDocumentRecord[];
  error?: string;
}> {
  return invokeAiEdge({ action: 'list_my_documents' });
}

export async function deleteMyAiDocument(id: string): Promise<{ ok: boolean; error?: string }> {
  return invokeAiEdge({ action: 'delete_my_document', id });
}

export async function transcribeUserAudioWithAi(input: {
  storagePath: string;
  fileName: string;
  mimeType: string;
  language?: string;
}): Promise<{ ok: boolean; transcript?: AiTranscriptRecord; error?: string }> {
  return invokeAiEdge({ action: 'transcribe_audio', ...input });
}

export async function listMyAiTranscripts(): Promise<{
  ok: boolean;
  transcripts?: AiTranscriptRecord[];
  error?: string;
}> {
  return invokeAiEdge({ action: 'list_my_transcripts' });
}

export async function deleteMyAiTranscript(id: string): Promise<{ ok: boolean; error?: string }> {
  return invokeAiEdge({ action: 'delete_my_transcript', id });
}

export async function generateSpeechWithAi(input: {
  text: string;
  voice: TtsVoiceOption['id'];
  language: TtsLanguage;
}): Promise<GeneratedSpeechResult> {
  return invokeAiEdge({ action: 'generate_speech', ...input });
}

export async function runAiAssistedResearch(topic: string): Promise<{
  ok: boolean;
  summary?: string;
  citations?: AiResearchCitation[];
  error?: string;
}> {
  return invokeAiEdge({ action: 'research', topic });
}
