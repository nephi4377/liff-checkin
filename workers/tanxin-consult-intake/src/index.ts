import { handleConsultPost } from './consult';
import { corsHeaders, jsonResponse } from './cors';
import { handleInternalAck, handleInternalPending } from './internal';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/health') {
      return jsonResponse({ ok: true, service: 'tanxin-consult-intake' }, 200);
    }

    if (path === '/consult') {
      if (request.method !== 'POST') {
        return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
      }
      return handleConsultPost(request, env);
    }

    if (path === '/internal/pending') {
      if (request.method !== 'GET') {
        return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
      }
      return handleInternalPending(request, env);
    }

    if (path === '/internal/ack') {
      if (request.method !== 'POST') {
        return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
      }
      return handleInternalAck(request, env);
    }

    const origin = request.headers.get('Origin');
    return jsonResponse({ ok: false, error: 'not_found' }, 404, corsHeaders(origin, env.ALLOWED_ORIGIN));
  },
};