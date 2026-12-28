import { CLIENT_ERROR_MESSAGES } from './consult-catalog';
import { jsonResponse } from './cors';

export function clientErrorResponse(
  code: keyof typeof CLIENT_ERROR_MESSAGES | string,
  status: number,
  cors: HeadersInit = {},
): Response {
  const message = CLIENT_ERROR_MESSAGES[code] || '送出未成功，請稍後再試或使用官方 LINE 聯繫我們';
  return jsonResponse({ ok: false, message }, status, cors);
}