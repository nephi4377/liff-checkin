/**
 * GB-92 Lv2 助理 — 共用 UI 繪製（繁中顯示；data-* 保留英文枚舉）
 */
import {
  GB92_TASK_TYPES,
} from './lv2-assistant-contract.mjs';
import {
  escHtml,
  formatTaipeiDateTime,
  jobBlocksAttachActions,
  jobBlocksRevokeAction,
  jobIsRevoked,
  resolveJobLinkHrefs,
  resolveLv2JobUiStatus,
  taskTypeLabelZh,
  buildJobStatusMessage,
} from './lv2-assistant-display.mjs';

export function taskTypeSelectHtml(types = GB92_TASK_TYPES) {
  return types.map((t) => `<option value="${escHtml(t)}">${escHtml(taskTypeLabelZh(t))}</option>`).join('');
}

/**
 * @param {HTMLElement} listEl
 * @param {object[]} jobs
 * @param {string|null} selectedJobId
 * @param {{ days: number, mark: string }} retentionHint
 * @param {{ buildResultPreviewUrl?: Function }} [opts]
 */
export function renderJobList(listEl, jobs, selectedJobId, retentionHint, opts = {}) {
  if (!jobs.length) {
    listEl.innerHTML = '<li class="py-2 text-gray-400">尚無工作</li>';
    return;
  }
  listEl.innerHTML = jobs
    .map((j) => {
      const ui = resolveLv2JobUiStatus(j);
      const selected = j.job_id === selectedJobId;
      const mark =
        j.staging_cleanup_mark === 'pending_cleanup'
          ? `<span class="text-amber-700 text-xs">暫存逾 ${retentionHint.days} 天 · ${retentionHint.mark}</span>`
          : '';
      const statusTone =
        ui.bucket === 'failed' || ui.bucket === 'timed_out'
          ? 'text-red-800'
          : ui.bucket === 'revoked'
            ? 'text-gray-600'
            : ui.bucket === 'done'
              ? 'text-emerald-800'
              : '';
      return `<li class="py-2 cursor-pointer rounded-lg px-2 -mx-2 ${selected ? 'bg-violet-50 ring-1 ring-violet-200' : 'hover:bg-gray-50'}"
          role="button" tabindex="0"
          data-job-id="${escHtml(j.job_id)}"
          data-status="${escHtml(ui.dataStatus)}"
          data-ui-bucket="${escHtml(ui.bucket)}"
          data-task-type="${escHtml(j.task_type || '')}">
          <div class="font-mono text-xs text-gray-500 break-all">${escHtml(j.job_id)}</div>
          <div><span class="font-medium ${statusTone}">${escHtml(ui.labelZh)}</span> · ${escHtml(j.project_id)}${j.project_name ? ` ${escHtml(j.project_name)}` : ''}</div>
          <div class="text-xs text-gray-600 line-clamp-2">${escHtml(j.instruction_text)}</div>
          ${j.worker_summary_text ? `<div class="text-xs text-emerald-800 mt-1 whitespace-pre-wrap">${escHtml(j.worker_summary_text)}</div>` : ''}
          ${mark}
        </li>`;
    })
    .join('');
}

/**
 * @param {HTMLElement} detailEl
 * @param {object|null} job
 * @param {{ buildResultPreviewUrl?: Function }} [opts]
 */
export function renderJobDetail(detailEl, job, opts = {}) {
  if (!job) {
    detailEl.innerHTML = '<p class="text-sm text-gray-400">點選上方工作可查看詳情</p>';
    detailEl.classList.add('hidden');
    return;
  }
  detailEl.classList.remove('hidden');
  const ui = resolveLv2JobUiStatus(job);
  const links = resolveJobLinkHrefs(job, opts);
  const statusMsg = buildJobStatusMessage(job);
  const inputFileIdsHtml = links.inputFileIds.length
    ? `<span class="font-mono break-all">${links.inputFileIds.map((id) => escHtml(id)).join(', ')}</span>`
    : '<span class="text-gray-400">—</span>';
  const inputPreviewHtml = links.inputPreviewHref
    ? `<a class="text-sky-700 underline break-all block mt-1" href="${escHtml(links.inputPreviewHref)}" target="_blank" rel="noopener noreferrer">隔離預覽（合成 harness）</a>`
    : '';
  const inputLink = `${inputFileIdsHtml}${inputPreviewHtml}<p class="text-gray-500 mt-1 leading-snug">${escHtml(links.inputAccessNoteZh)}</p>`;
  const resultParts = [
    ...links.resultHrefs.map(
      (l) =>
        `<a class="text-emerald-700 underline break-all block" href="${escHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escHtml(l.label)}</a>`,
    ),
    ...links.resultFileRefs.map(
      (r) =>
        `<div><span class="text-gray-600">${escHtml(r.label)}：</span><span class="font-mono break-all">${escHtml(r.file_id)}</span></div>`,
    ),
  ];
  if (links.resultAccessNoteZh) {
    resultParts.push(`<p class="text-gray-500 mt-1 leading-snug">${escHtml(links.resultAccessNoteZh)}</p>`);
  }
  const resultLinks = resultParts.length ? resultParts.join('') : '<span class="text-gray-400">—</span>';

  detailEl.innerHTML = `
    <h3 class="text-sm font-semibold mb-2">工作詳情</h3>
    <dl class="text-xs space-y-1.5 break-words">
      <div><dt class="text-gray-500 inline">工作編號：</dt><dd class="inline font-mono">${escHtml(job.job_id)}</dd></div>
      <div><dt class="text-gray-500 inline">任務類型：</dt><dd class="inline" data-task-type="${escHtml(job.task_type || '')}">${escHtml(taskTypeLabelZh(job.task_type))}</dd></div>
      <div><dt class="text-gray-500 inline">狀態：</dt><dd class="inline" data-status="${escHtml(ui.dataStatus)}" data-ui-bucket="${escHtml(ui.bucket)}">${escHtml(ui.labelZh)}</dd></div>
      <div><dt class="text-gray-500 inline">案件：</dt><dd class="inline">${escHtml(job.project_id)}${job.project_name ? ` ${escHtml(job.project_name)}` : ''}</dd></div>
      <div><dt class="text-gray-500 inline">說明：</dt><dd class="block mt-0.5 text-gray-800">${escHtml(job.instruction_text)}</dd></div>
      <div><dt class="text-gray-500 inline">輸入 Dropbox：</dt><dd class="block mt-0.5">${inputLink}</dd></div>
      <div><dt class="text-gray-500 inline">成果連結：</dt><dd class="block mt-0.5">${resultLinks}</dd></div>
      <div><dt class="text-gray-500 inline">成果摘要：</dt><dd class="block mt-0.5">${escHtml(job.worker_summary_text || '—')}</dd></div>
      <div><dt class="text-gray-500 inline">建立（台北）：</dt><dd class="inline">${escHtml(formatTaipeiDateTime(job.created_at_ms))}</dd></div>
      <div><dt class="text-gray-500 inline">更新（台北）：</dt><dd class="inline">${escHtml(formatTaipeiDateTime(job.updated_at_ms || job.created_at_ms))}</dd></div>
      ${
        statusMsg
          ? `<div class="${escHtml(resolveStatusBannerClass(ui.bucket))} rounded px-2 py-1 mt-2">${escHtml(statusMsg)}</div>`
          : ''
      }
    </dl>`;
}

function resolveStatusBannerClass(bucket) {
  if (bucket === 'revoked') {
    return 'text-gray-800 bg-gray-100 border border-gray-200';
  }
  if (bucket === 'failed' || bucket === 'timed_out') {
    return 'text-red-800 bg-red-50 border border-red-100';
  }
  return 'text-amber-800 bg-amber-50 border border-amber-100';
}

export function syncAttachPanelState({
  job,
  attachPanelEl,
  btnAttach,
  btnDispatch,
  btnRevoke,
}) {
  if (!job) return;
  const blockAttachDispatch = jobBlocksAttachActions(job);
  const blockRevoke = jobBlocksRevokeAction(job);
  if (attachPanelEl) {
    attachPanelEl.classList.toggle('opacity-60', blockAttachDispatch && blockRevoke);
  }
  if (btnAttach) btnAttach.disabled = blockAttachDispatch;
  if (btnDispatch) btnDispatch.disabled = blockAttachDispatch;
  if (btnRevoke) btnRevoke.disabled = blockRevoke;
}

export function bindJobListSelection(listEl, onSelect) {
  listEl.addEventListener('click', (ev) => {
    const li = ev.target.closest('[data-job-id]');
    if (!li) return;
    onSelect(li.getAttribute('data-job-id'));
  });
  listEl.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const li = ev.target.closest('[data-job-id]');
    if (!li) return;
    ev.preventDefault();
    onSelect(li.getAttribute('data-job-id'));
  });
}

export {
  jobIsRevoked,
  jobBlocksAttachActions,
  jobBlocksRevokeAction,
  resolveLv2JobUiStatus,
  taskTypeLabelZh,
};