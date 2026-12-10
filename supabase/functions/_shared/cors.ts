const STATIC_ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://auraxofficial.vercel.app',
  'https://ais-dev-nqlmbhc6qzg36ond6jlsai-947916870559.asia-northeast1.run.app',
  'https://ais-pre-nqlmbhc6qzg36ond6jlsai-947916870559.asia-northeast1.run.app',
]);

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '');
  const envOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (envOrigins.includes(normalized) || STATIC_ALLOWED_ORIGINS.has(normalized)) {
    return true;
  }

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
    if (
      parsed.protocol === 'https:' &&
      (/^auraxofficial([a-z0-9-]*)\.vercel\.app$/i.test(parsed.hostname) ||
        /^ais-(dev|pre)-[a-z0-9-]+\.asia-northeast1\.run\.app$/i.test(parsed.hostname))
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function getCorsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get('Origin') || req?.headers.get('origin') || '';
  const allowOrigin = isAllowedOrigin(origin)
    ? origin.trim().replace(/\/+$/, '')
    : 'https://auraxofficial.vercel.app';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
  };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
  req?: Request,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...getCorsHeaders(req),
      ...extraHeaders,
    },
  });
}

export function handleCorsOptions(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    const origin = req.headers.get('Origin') || req.headers.get('origin') || '';
    if (origin && !isAllowedOrigin(origin)) {
      return new Response('Forbidden origin', { status: 403, headers: getCorsHeaders(req) });
    }
    return new Response('ok', { headers: getCorsHeaders(req) });
  }
  return null;
}
