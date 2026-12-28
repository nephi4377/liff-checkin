import {
  BUDGET_TIER_IDS,
  CONSULT_MODE_IDS,
  HOUSE_AGE_IDS,
  HOUSE_TYPE_IDS,
  MAX_LEN,
  PREFERRED_TIME_IDS,
  REGION_IDS,
  SPACE_IDS,
  START_WHEN_IDS,
  isBudgetTierId,
  sanitizeText,
} from './consult-catalog';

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

  const nameRaw = trimStr(b.name);
  if (!nameRaw || nameRaw.length > MAX_LEN.name) {
    return { ok: false, error: 'invalid_name' };
  }
  const name = sanitizeText(nameRaw, MAX_LEN.name);

  const contactType = b.contact_type;
  if (contactType !== 'phone' && contactType !== 'line') {
    return { ok: false, error: 'invalid_contact_type' };
  }
  const contactRaw = trimStr(b.contact_value);
  if (!contactRaw || contactRaw.length > MAX_LEN.contact_value) {
    return { ok: false, error: 'invalid_contact_value' };
  }
  const contactValue = sanitizeText(contactRaw, MAX_LEN.contact_value);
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
  if (!submissionId || submissionId.length > 64 || !/^[a-zA-Z0-9-]{8,64}$/.test(submissionId)) {
    return { ok: false, error: 'invalid_submission_id' };
  }

  const turnstileToken = trimStr(b.turnstile_token);
  if (!turnstileToken && !opts?.allowMissingTurnstile) {
    return { ok: false, error: 'captcha_required' };
  }

  const formStarted = Number(b.form_started_at);
  if (!Number.isFinite(formStarted)) {
    return { ok: false, error: 'invalid_form_started_at' };
  }

  const honeypot = trimStr(b.website);
  if (honeypot) {
    return { ok: false, error: 'spam_detected' };
  }

  const consultMode = enumField(b.consult_mode, CONSULT_MODE_IDS);
  if (consultMode === 'invalid') return { ok: false, error: 'invalid_optional' };

  const region = enumField(b.region, REGION_IDS);
  if (region === 'invalid') return { ok: false, error: 'invalid_optional' };

  const houseType = enumField(b.house_type, HOUSE_TYPE_IDS);
  if (houseType === 'invalid') return { ok: false, error: 'invalid_optional' };

  const houseAge = enumField(b.house_age, HOUSE_AGE_IDS);
  if (houseAge === 'invalid') return { ok: false, error: 'invalid_optional' };

  const startWhen = enumField(b.start_when, START_WHEN_IDS);
  if (startWhen === 'invalid') return { ok: false, error: 'invalid_optional' };

  const budgetRaw = optionalStr(b.budget_tier);
  let budgetTier: string | undefined;
  if (budgetRaw) {
    if (!isBudgetTierId(budgetRaw)) return { ok: false, error: 'invalid_optional' };
    budgetTier = budgetRaw;
  }

  const preferred = whitelistArray(b.preferred_times, PREFERRED_TIME_IDS, 5);
  const spaces = whitelistArray(b.spaces, SPACE_IDS, 8);
  if (b.preferred_times != null && preferred === null) return { ok: false, error: 'invalid_optional' };
  if (b.spaces != null && spaces === null) return { ok: false, error: 'invalid_optional' };

  const regionNote = optionalTextField(b.region_note, MAX_LEN.region_note);
  if (regionNote === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const houseTypeOther = optionalTextField(b.house_type_other, MAX_LEN.house_type_other);
  if (houseTypeOther === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const pingShu = optionalTextField(b.ping_shu, MAX_LEN.ping_shu);
  if (pingShu === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const budgetNote = optionalTextField(b.budget_note, MAX_LEN.budget_note);
  if (budgetNote === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const style = optionalTextField(b.style, MAX_LEN.style);
  if (style === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const storageNeeds = optionalTextField(b.storage_needs, MAX_LEN.storage_needs);
  if (storageNeeds === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const usageNotes = optionalTextField(b.usage_notes, MAX_LEN.usage_notes);
  if (usageNotes === 'invalid') return { ok: false, error: 'invalid_optional_length' };
  const floorPlanNote = optionalTextField(b.floor_plan_note, MAX_LEN.floor_plan_note);
  if (floorPlanNote === 'invalid') return { ok: false, error: 'invalid_optional_length' };

  const quiz = optionalStrRecord(b.quiz);
  if (b.quiz != null && quiz === null) return { ok: false, error: 'invalid_optional_length' };
  const utm = optionalStrRecord(b.utm);
  if (b.utm != null && utm === null) return { ok: false, error: 'invalid_optional_length' };

  const data: ConsultPayload = {
    submission_id: submissionId,
    turnstile_token: turnstileToken,
    form_started_at: formStarted,
    name,
    contact_type: contactType,
    contact_value: contactValue,
    privacy_agreed: true,
    consult_mode: consultMode,
    preferred_times: preferred || undefined,
    region,
    region_note: regionNote,
    house_type: houseType,
    house_type_other: houseTypeOther,
    house_age: houseAge,
    ping_shu: pingShu,
    budget_tier: budgetTier,
    budget_note: budgetNote,
    start_when: startWhen,
    spaces: spaces || undefined,
    style,
    storage_needs: storageNeeds,
    usage_notes: usageNotes,
    floor_plan_note: floorPlanNote,
    quiz,
    utm,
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

type EnumResult<T extends readonly string[]> = T[number] | undefined | 'invalid';

function enumField<T extends readonly string[]>(v: unknown, allowed: T): EnumResult<T> {
  if (v === undefined || v === null || v === '') return undefined;
  const s = trimStr(v);
  if (!s) return undefined;
  return (allowed as readonly string[]).includes(s) ? (s as T[number]) : 'invalid';
}

function optionalTextField(v: unknown, max: number): string | undefined | 'invalid' {
  const raw = trimStr(v);
  if (!raw) return undefined;
  if (raw.length > max) return 'invalid';
  return sanitizeText(raw, max);
}

function optionalStr(v: unknown): string | undefined {
  const s = trimStr(v);
  return s || undefined;
}

function whitelistArray(
  v: unknown,
  allowed: readonly string[],
  maxItems: number,
): string[] | null | undefined {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v)) return null;
  const items: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string') return null;
    const t = x.trim();
    if (!allowed.includes(t)) return null;
    if (!items.includes(t)) items.push(t);
    if (items.length > maxItems) return null;
  }
  return items;
}

function optionalStrRecord(v: unknown): Record<string, string> | undefined | null {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val !== 'string' || k.length > 40) return null;
    if (!/^[a-zA-Z0-9_.-]+$/.test(k)) return null;
    const raw = val.trim();
    if (raw.length > 500) return null;
    out[k] = sanitizeText(raw, 500);
  }
  return Object.keys(out).length ? out : undefined;
}

export function normalizeContact(type: 'phone' | 'line', value: string): string {
  if (type === 'phone') {
    return value.replace(/\D/g, '');
  }
  return value.trim().toLowerCase();
}

export { BUDGET_TIER_IDS };