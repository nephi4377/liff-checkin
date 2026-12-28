import { agentTestChannelExpired, isAgentTestChannelActive, isAgentTestModeEnabled } from './agent-test';
import { handleConsultPost } from './consult';
import { corsHeaders, jsonResponse } from './cors';
import { handleInternalAck, handleInternalPending, handleInternalTestSubmission } from './internal';
import { handlePreviewRequest } from './preview';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/health') {
      const body: Record<string, unknown> = { ok: true, service: 'tanxin-consult-intake' };
      if (isAgentTestModeEnabled(env)) {
        body.agent_test_mode = true;
        body.agent_test_channel_active = isAgentTestChannelActive(env);
      }
      return jsonResponse(body, 200);
    }

    const previewResponse = handlePreviewRequest(request, env);
    if (previewResponse !== null) {
      return previewResponse;
    }
    if (path.startsWith('/preview')) {
      if (agentTestChannelExpired(env)) {
        return jsonResponse({ ok: false, message: '預覽已關閉' }, 403);
      }
      if (!isAgentTestModeEnabled(env)) {
        return jsonResponse({ ok: false, error: 'not_found' }, 404);
      }
    }

    const testSubmissionMatch = path.match(/^\/internal\/test-submissions\/([^/]+)$/);
    if (testSubmissionMatch) {
      if (!isAgentTestChannelActive(env)) {
        const status = agentTestChannelExpired(env) ? 403 : 404;
        return jsonResponse({ ok: false, error: 'not_found' }, status);
      }
      return handleInternalTestSubmission(request, env, decodeURIComponent(testSubmissionMatch[1]));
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