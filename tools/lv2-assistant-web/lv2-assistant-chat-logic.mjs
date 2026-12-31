/**
 * GB-92 聊天改版：快捷方向、案件比對、追問上下文（前後端合約共用邏輯）
 */

export const LV2_UNSPECIFIED_PROJECT_ID = 'unspecified';
export const LV2_UNSPECIFIED_PROJECT_NAME = '未指定案件';

export const LV2_CHAT_SHORTCUTS = Object.freeze([
  { id: 'quote', label: '寫報價單', task_type: 'draft_proposal', draft_only: true },
  { id: 'search', label: '找資料／文件', task_type: 'doc_search_internal' },
  { id: 'summarize', label: '做摘要', task_type: 'doc_summarize' },
  { id: 'format', label: '整理格式', task_type: 'format_cleanup' },
  { id: 'verify', label: '核對資料', task_type: 'confirm_pending_data' },
  { id: 'other', label: '其他', task_type: 'format_cleanup' },
]);

const SHORTCUT_BY_ID = new Map(LV2_CHAT_SHORTCUTS.map((s) => [s.id, s]));

export function isLv2UnspecifiedProjectId(projectId) {
  const id = String(projectId || '').trim();
  return !id || id === LV2_UNSPECIFIED_PROJECT_ID;
}

export function resolveShortcutTaskType(shortcutId) {
  const key = String(shortcutId || '').trim();
  const hit = SHORTCUT_BY_ID.get(key);
  if (hit) return { ok: true, shortcut_id: hit.id, task_type: hit.task_type, draft_only: !!hit.draft_only, label: hit.label };
  return { ok: true, shortcut_id: '', task_type: 'format_cleanup', draft_only: false, label: '' };
}

export function applyDraftOnlyInstruction(instructionText, shortcutId) {
  const text = String(instructionText || '').trim();
  const shortcut = resolveShortcutTaskType(shortcutId);
  if (!shortcut.draft_only) return text;
  if (/只產草稿|僅產草稿|報價草稿/.test(text)) return text;
  return `請只產出報價草稿，不要對外寄出。\n${text}`;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textHasCaseId(text, projectId) {
  const id = String(projectId || '').trim();
  if (!id || id === LV2_UNSPECIFIED_PROJECT_ID) return false;
  const re = new RegExp(`(?:^|[^A-Za-z0-9_-])${escapeRegExp(id)}(?:$|[^A-Za-z0-9_-])`);
  return re.test(String(text || ''));
}

function textHasCaseName(text, projectName) {
  const name = String(projectName || '').trim();
  if (name.length < 2) return false;
  return String(text || '').includes(name);
}

/**
 * 下拉有選就用下拉；沒選才從文字比對有權案號／案名。
 * 比對到剛好一筆才指定；沒比到或多筆都當未指定案件。
 */
export function resolveLv2JobCase({ selected_project_id, instruction_text, authorized_cases } = {}) {
  const cases = Array.isArray(authorized_cases) ? authorized_cases : [];
  const selected = String(selected_project_id || '').trim();
  if (selected && selected !== LV2_UNSPECIFIED_PROJECT_ID) {
    const hit = cases.find((c) => String(c?.project_id || c || '').trim() === selected);
    if (!hit) {
      return { ok: false, code: 'CASE_AUTH_DENIED', message: '未獲此案件授權' };
    }
    const projectId = String(hit.project_id || hit).trim();
    return {
      ok: true,
      project_id: projectId,
      project_name: String(hit.project_name || projectId).trim() || projectId,
      case_unspecified: false,
      matched_from: 'selected',
    };
  }
  const text = String(instruction_text || '');
  const matches = [];
  const seen = new Set();
  for (const row of cases) {
    const projectId = String(row?.project_id || row || '').trim();
    if (!projectId || seen.has(projectId) || projectId === LV2_UNSPECIFIED_PROJECT_ID) continue;
    const projectName = String(row?.project_name || projectId).trim() || projectId;
    if (textHasCaseId(text, projectId) || textHasCaseName(text, projectName)) {
      seen.add(projectId);
      matches.push({ project_id: projectId, project_name: projectName });
    }
  }
  if (matches.length === 1) {
    return {
      ok: true,
      project_id: matches[0].project_id,
      project_name: matches[0].project_name,
      case_unspecified: false,
      matched_from: 'text',
    };
  }
  return {
    ok: true,
    project_id: LV2_UNSPECIFIED_PROJECT_ID,
    project_name: LV2_UNSPECIFIED_PROJECT_NAME,
    case_unspecified: true,
    matched_from: matches.length > 1 ? 'ambiguous' : 'none',
  };
}

export function composeFollowUpInstruction({ parent, follow_up_text } = {}) {
  const next = String(follow_up_text || '').trim();
  const prevAsk = String(parent?.user_instruction_text || parent?.instruction_text || '').trim();
  const prevResult = String(parent?.worker_summary_text || '').trim() || '（尚無文字結果）';
  return [
    '【接續上一則】',
    `上一則需求：${prevAsk || '（無）'}`,
    `上一則結果：${prevResult}`,
    `這一則：${next}`,
  ].join('\n');
}

export function groupJobsIntoThreads(jobs) {
  const list = Array.isArray(jobs) ? jobs.slice() : [];
  const byId = new Map(list.map((j) => [j.job_id, j]));
  const threads = new Map();
  for (const job of list) {
    let root = job;
    const guard = new Set();
    while (root?.parent_job_id && byId.has(root.parent_job_id) && !guard.has(root.job_id)) {
      guard.add(root.job_id);
      root = byId.get(root.parent_job_id);
    }
    const threadId = String(job.thread_id || root?.job_id || job.job_id);
    if (!threads.has(threadId)) threads.set(threadId, []);
    threads.get(threadId).push(job);
  }
  const out = [];
  for (const [threadId, items] of threads.entries()) {
    items.sort((a, b) => Number(a.created_at_ms || 0) - Number(b.created_at_ms || 0));
    const latest = items[items.length - 1];
    out.push({
      thread_id: threadId,
      jobs: items,
      latest,
      updated_at_ms: Number(latest?.updated_at_ms || latest?.created_at_ms || 0),
    });
  }
  out.sort((a, b) => b.updated_at_ms - a.updated_at_ms);
  return out;
}
