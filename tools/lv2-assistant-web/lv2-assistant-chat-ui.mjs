/**
 * GB-92 聊天畫面繪製（手機優先）
 */
import { LV2_CHAT_SHORTCUTS, groupJobsIntoThreads } from './lv2-assistant-chat-logic.mjs';
import { escHtml, resolveLv2JobUiStatus, resolveJobLinkHrefs } from './lv2-assistant-display.mjs';

export function shortcutButtonsHtml(selectedId = '') {
  return LV2_CHAT_SHORTCUTS.map((s) => {
    const on = s.id === selectedId;
    return `<button type="button" class="lv2-shortcut min-h-[44px] px-3 py-2 rounded-full text-sm border ${
      on ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-gray-700 border-gray-300'
    }" data-shortcut-id="${escHtml(s.id)}" aria-pressed="${on ? 'true' : 'false'}">${escHtml(s.label)}</button>`;
  }).join('');
}

export function caseSelectHtml(cases, selectedId = '') {
  const opts = ['<option value="">不指定案件</option>'];
  for (const c of cases || []) {
    const id = String(c.project_id || '').trim();
    if (!id) continue;
    const label = c.project_name && c.project_name !== id ? `${id} ${c.project_name}` : id;
    const sel = id === selectedId ? ' selected' : '';
    opts.push(`<option value="${escHtml(id)}"${sel}>${escHtml(label)}</option>`);
  }
  return opts.join('');
}

function userBubbleText(job) {
  return String(job?.user_instruction_text || job?.instruction_text || '').trim();
}

function assistantText(job) {
  const ui = resolveLv2JobUiStatus(job);
  if (ui.bucket === 'processing') return '處理中';
  if (ui.bucket === 'done') return String(job.worker_summary_text || '已完成').trim();
  if (ui.bucket === 'failed') return String(job.error_message || '處理失敗，請再送一次或換個說法。');
  if (ui.bucket === 'timed_out') return String(job.error_message || '處理逾時，結果回來後仍會顯示。');
  if (ui.bucket === 'revoked') return '這則已撤銷。';
  if (ui.bucket === 'link_logged') return '檔案已登錄，還沒派出。可以再送一次，或取消這則。';
  if (ui.bucket === 'awaiting_link') return '還沒送出。可以再送一次，或取消這則。';
  return ui.labelZh || '還沒送出。可以再送一次，或取消這則。';
}

function pendingActionsHtml(job, ui) {
  if (ui.bucket !== 'awaiting_link' && ui.bucket !== 'link_logged') return '';
  const id = escHtml(job.job_id);
  return `<div class="mt-2 flex flex-wrap gap-3">
    <button type="button" class="lv2-retry min-h-[44px] text-sm text-violet-700 underline" data-retry-job-id="${id}">再送一次</button>
    <button type="button" class="lv2-cancel min-h-[44px] text-sm text-gray-600 underline" data-cancel-job-id="${id}">取消</button>
  </div>`;
}

export function renderChatThreads(container, jobs, opts = {}) {
  if (!container) return;
  const threads = groupJobsIntoThreads(jobs);
  if (!threads.length) {
    container.innerHTML = `<div class="text-center py-8 space-y-3">
      <p class="text-sm text-gray-500">還沒有對話。直接在下面寫要交代的事，或先點一個例子。</p>
      <div class="flex flex-col gap-2 items-stretch">
        <button type="button" class="lv2-example min-h-[44px] px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-700" data-example="幫我整理今天的會議重點">幫我整理今天的會議重點</button>
        <button type="button" class="lv2-example min-h-[44px] px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-700" data-example="幫我摘要這份文件">幫我摘要這份文件</button>
        <button type="button" class="lv2-example min-h-[44px] px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-700" data-example="幫我核對還有哪些待確認">幫我核對還有哪些待確認</button>
      </div>
    </div>`;
    return;
  }
  container.innerHTML = threads
    .map((thread) => {
      const latest = thread.latest || {};
      const canFollow = ['done', 'failed', 'timed_out'].includes(String(latest.status || '').toLowerCase());
      const bubbles = thread.jobs
        .map((job) => {
          const ui = resolveLv2JobUiStatus(job);
          const caseLabel = job.case_unspecified || job.project_id === 'unspecified'
            ? '未指定案件'
            : `${job.project_id || ''}${job.project_name && job.project_name !== job.project_id ? ` ${job.project_name}` : ''}`;
          const links = resolveJobLinkHrefs(job, opts);
          const resultLinks = ui.bucket === 'done'
            ? links.resultHrefs
              .map((l) => `<a class="text-emerald-700 underline break-all block mt-1" href="${escHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escHtml(l.label)}</a>`)
              .join('')
            : '';
          const attachCount = Array.isArray(job.input_file_ids) ? job.input_file_ids.length : 0;
          const attachNote = attachCount ? `<div class="text-[11px] text-violet-100 mt-1">已附 ${attachCount} 個檔案</div>` : '';
          return `
            <div class="space-y-2" data-job-id="${escHtml(job.job_id)}" data-status="${escHtml(ui.dataStatus)}" data-ui-bucket="${escHtml(ui.bucket)}" data-task-type="${escHtml(job.task_type || '')}">
              <div class="flex justify-end">
                <div class="lv2-chat-bubble lv2-chat-bubble-user max-w-[85%] bg-violet-600 text-white rounded-2xl rounded-br-md px-3 py-2 text-sm">
                  <div class="lv2-bubble-text">${escHtml(userBubbleText(job))}</div>
                  <div class="text-[11px] text-violet-100 mt-1">${escHtml(caseLabel)}</div>
                  ${attachNote}
                </div>
              </div>
              <div class="flex justify-start">
                <div class="lv2-chat-bubble lv2-chat-bubble-assistant max-w-[85%] bg-white border border-gray-200 rounded-2xl rounded-bl-md px-3 py-2 text-sm ${
                  ui.bucket === 'processing' ? 'text-amber-800' : 'text-gray-800'
                }">
                  <div class="text-[11px] text-gray-400 mb-1">助理</div>
                  <div class="lv2-bubble-text">${escHtml(assistantText(job))}</div>
                  ${resultLinks}
                  ${pendingActionsHtml(job, ui)}
                </div>
              </div>
            </div>`;
        })
        .join('');
      const follow = canFollow
        ? `<button type="button" class="lv2-follow min-h-[44px] mt-2 text-sm text-violet-700 underline" data-follow-job-id="${escHtml(latest.job_id)}">繼續問</button>`
        : '';
      return `<section class="bg-gray-50 rounded-xl border border-gray-200 p-3 space-y-3" data-thread-id="${escHtml(thread.thread_id)}">${bubbles}${follow}</section>`;
    })
    .join('');
}

export function bindExampleButtons(container, onPick) {
  if (!container) return;
  container.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-example]');
    if (!btn || typeof onPick !== 'function') return;
    onPick(btn.getAttribute('data-example') || '');
  });
}

export function bindFollowUpButtons(container, onFollow) {
  if (!container) return;
  container.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-follow-job-id]');
    if (!btn) return;
    onFollow(btn.getAttribute('data-follow-job-id'));
  });
}

export function bindPendingJobActions(container, { onRetry, onCancel } = {}) {
  if (!container) return;
  container.addEventListener('click', (ev) => {
    const retry = ev.target.closest('[data-retry-job-id]');
    if (retry && typeof onRetry === 'function') {
      onRetry(retry.getAttribute('data-retry-job-id'));
      return;
    }
    const cancel = ev.target.closest('[data-cancel-job-id]');
    if (cancel && typeof onCancel === 'function') {
      onCancel(cancel.getAttribute('data-cancel-job-id'));
    }
  });
}
