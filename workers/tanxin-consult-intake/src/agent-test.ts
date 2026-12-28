import type { ConsultPayload } from './validation';

export function isAgentTestModeEnabled(env: Env): boolean {
  return env.AGENT_TEST_MODE === '1';
}

export function isAgentTestRequest(request: Request, body?: ConsultPayload | null): boolean {
  const header = request.headers.get('X-Agent-Test');
  if (header === '1' || header?.toLowerCase() === 'true') return true;
  if (body && body.agent_test === true) {
    return true;
  }
  return false;
}

/** Agent test consult only when mode is on and request is explicitly marked. */
export function resolveAgentTestConsult(
  env: Env,
  request: Request,
  body: ConsultPayload,
): { allowed: boolean; isTest: boolean } {
  const marked = isAgentTestRequest(request, body);
  if (!marked) return { allowed: false, isTest: false };
  if (!isAgentTestModeEnabled(env)) return { allowed: false, isTest: false };
  return { allowed: true, isTest: true };
}