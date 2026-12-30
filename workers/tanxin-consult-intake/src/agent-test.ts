import type { ConsultPayload } from './validation';

export function isAgentTestModeEnabled(env: Env): boolean {
  return env.AGENT_TEST_MODE === '1';
}

/** Respects TEST_CHANNEL_EXPIRES_AT (ISO 8601). */
export function isAgentTestChannelActive(env: Env): boolean {
  if (!isAgentTestModeEnabled(env)) return false;
  const expRaw = env.TEST_CHANNEL_EXPIRES_AT;
  if (expRaw) {
    const exp = Date.parse(expRaw);
    if (Number.isFinite(exp) && Date.now() > exp) return false;
  }
  return true;
}

export function agentTestChannelExpired(env: Env): boolean {
  return isAgentTestModeEnabled(env) && !isAgentTestChannelActive(env);
}

export function isAgentTestRequest(request: Request, body?: ConsultPayload | null): boolean {
  const header = request.headers.get('X-Agent-Test');
  if (header === '1' || header?.toLowerCase() === 'true') return true;
  if (body && body.agent_test === true) return true;
  return false;
}

export function resolveAgentTestConsult(
  env: Env,
  request: Request,
  body: ConsultPayload,
): { allowed: boolean; isTest: boolean } {
  const marked = isAgentTestRequest(request, body);
  if (!marked) return { allowed: false, isTest: false };
  if (!isAgentTestChannelActive(env)) return { allowed: false, isTest: false };
  return { allowed: true, isTest: true };
}