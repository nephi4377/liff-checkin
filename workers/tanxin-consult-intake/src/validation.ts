const MAX_BODY_BYTES = 16 * 1024;
const MIN_FORM_MS = 3000;
const MAX_FORM_MS = 2 * 60 * 60 * 1000;

export type ConsultPayload = {
  submission_id: string;
  turnstile_token: string;
  form_started_at: number;
  website?: string;
  name: string;
  contact_type: 'phone' | 'line';
  contact_value: string;
  privacy_agreed: boolean;
  consult_mode?: string;
  preferred_times?: string[];
  region?: string;
  region_note?: string;
  house_type?: string;
  house_type_other?: string;
  house_age?: string;
  ping_shu?: string;
  budget_tier?: string;
  budget_note?: string;
  start_when?: string;
  spaces?: string[];
  style?: string;
  storage_needs?: string;
  usage_notes?: string;
  floor_plan_note?: string;
  quiz?: Record<string, string>;
  utm?: Record<string, string>;
  agent_test?: boolean;
};

export function parseConsultBody(
  raw: string,
  opts?: { allowMissingTurnstile?: boolean },
): { ok: true; data: ConsultPayload } | { ok: false; error: string } {
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return { ok: false, error: 'payload_too_large' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'invalid_body' };
  }
  const b = parsed as Record<string, unknown>;

  const name = trimStr(b.name);
  if (!name || name.length < 1 || name.length > 20) {
    return { ok: false, error: 'invalid_name' };
  }

  const contactType = b.contact_type;
  if (contactType !== 'phone' && contactType !== 'line') {
    return { ok: false, error: 'invalid_contact_type' };
  }
  const contactValue = trimStr(b.contact_value);
  if (!contactValue || contactValue.length > 80) {
    return { ok: false, error: 'invalid_contact_value' };
  }
  if (contactType === 'phone') {
    const digits = contactValue.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 12) {
      return { ok: false, error: 'invalid_phone' };
    }
  }
  if (contactType === 'line' && contactValue.length < 2) {
    return { ok: false, error: 'invalid_line' };
  }

  if (b.privacy_agreed !== true) {
    return { ok: false, error: 'privacy_required' };
  }

  const submissionId = trimStr(b.submission_id);
  if (!submissionId || submissionId.length > 64) {
    return { ok: false, error: 'invalid_submission_id' };
  }

  const turnstileToken = trimStr(b.turnstile_token);
  if (!turnstileToken && !opts?.allowMissingTurnstile) {
    return { ok: false, error: 'turnstile_required' };
  }

  const formStarted = Number(b.form_started_at);
  if (!Number.isFinite(formStarted)) {
    return { ok: false, error: 'invalid_form_started_at' };
  }

  const honeypot = trimStr(b.website);
  if (honeypot) {
    return { ok: false, error: 'spam_detected' };
  }

  const data: ConsultPayload = {
    submission_id: submissionId,
    turnstile_token: turnstileToken,
    form_started_at: formStarted,
    name,
    contact_type: contactType,
    contact_value: contactValue,
    privacy_agreed: true,
    consult_mode: optionalStr(b.consult_mode),
    preferred_times: optionalStrArray(b.preferred_times),
    region: optionalStr(b.region),
    region_note: optionalStr(b.region_note),
    house_type: optionalStr(b.house_type),
    house_type_other: optionalStr(b.house_type_other),
    house_age: optionalStr(b.house_age),
    ping_shu: optionalStr(b.ping_shu),
    budget_tier: optionalStr(b.budget_tier),
    budget_note: optionalStr(b.budget_note),
    start_when: optionalStr(b.start_when),
    spaces: optionalStrArray(b.spaces),
    style: optionalStr(b.style),
    storage_needs: optionalStr(b.storage_needs),
    usage_notes: optionalStr(b.usage_notes),
    floor_plan_note: optionalStr(b.floor_plan_note),
    quiz: optionalStrRecord(b.quiz),
    utm: optionalStrRecord(b.utm),
    agent_test: b.agent_test === true ? true : undefined,
  };

  return { ok: true, data };
}

export function validateFormTiming(formStartedAt: number, now = Date.now()): string | null {
  const elapsed = now - formStartedAt;
  if (elapsed < MIN_FORM_MS) return 'form_too_fast';
  if (elapsed > MAX_FORM_MS) return 'form_expired';
  return null;
}

function trimStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function optionalStr(v: unknown): string | undefined {
  const s = trimStr(v);
  return s || undefined;
}

function optionalStrArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const items = v
    .filter((x) => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20);
  return items.length ? items : undefined;
}

function optionalStrRecord(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'string' && k.length <= 40) {
      out[k] = val.slice(0, 500);
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export function normalizeContact(type: 'phone' | 'line', value: string): string {
  if (type === 'phone') {
    return value.replace(/\D/g, '');
  }
  return value.trim().toLowerCase();
}