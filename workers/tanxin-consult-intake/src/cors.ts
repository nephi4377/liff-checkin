const DEFAULT_ALLOWED = 'https://tanxin.space';

export function corsHeaders(origin: string | null, allowedOrigin: string): HeadersInit {
  const allowed = allowedOrigin || DEFAULT_ALLOWED;
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
  if (origin && (origin === allowed || origin === allowed.replace(/\/$/, ''))) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export function jsonResponse(
  body: unknown,
  status: number,
  extra: HeadersInit = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...Object.fromEntries(new Headers(extra).entries()),
    },
  });
}