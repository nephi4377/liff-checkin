/**
 * 甘特測試版控制器：串 engine + view + interaction；存檔／讀取防呆。
 * 階段 2：FS 前置依賴連動＋多步 Undo/Redo。
 */

import {
  fromLegacySchedule,
  toLegacySchedule,
  buildHolidaySet,
  computeTimelineRange,
  extendTimelineIfNeeded,
  dayWidthForZoom,
  createSnapshotStack,
  applyDrag,
  addCalendarDays,
  buildDependencyCascadePreview,
  applyDependencyCascadePreview,
  setPredecessor,
  enforceFsAgainstPredecessors,
  setPlannedDates,
  mergeMissingTrades,
  canApplyFullTemplate,
  checkProjectEndWarning,
  cloneRows,
  listDependencyEdges,
} from '../gantt-engine/src/index.js';
import { renderGanttView, renderPreviewPanel, scrollMainToToday } from './ganttView.js';
import { attachGanttInteractions } from './ganttInteraction.js';
import { getDemoSchedule, getDemoTemplate } from './demoData.js';
import { applyLocalDeps, saveLocalDeps } from './depLocalStore.js';

/**
 * @param {HTMLElement} mountEl
 * @param {{
 *   overview?: object,
 *   schedule?: object[],
 *   holidays?: string[],
 *   projectId?: string,
 *   loadFailed?: boolean,
 *   demoMode?: boolean,
 *   baselineCount?: number,
 *   saveFn?: (legacyRows: object[]) => Promise<{ success: boolean, message?: string }>,
 *   reloadFn?: () => Promise<void>,
 *   templateFn?: (type: string) => Promise<void>,
 *   canEdit?: boolean,
 * }} options
 */
export function createGanttController(mountEl, options = {}) {
  const snapshots = createSnapshotStack(20);
  let interaction = null;
  let pendingPreview = null;
  let dragBefore = null;
  let keyHandler = null;

  const state = {
    rows: [],
    holidays: buildHolidaySet(options.holidays || []),
    overview: options.overview || {},
    projectId: options.projectId || '',
    loadFailed: !!options.loadFailed,
    demoMode: !!options.demoMode,
    zoom: 'day',
    /** 連動後續任務（FS 依賴）；預設開 */
    depCascadeEnabled: true,
    statusText: options.demoMode ? '示範模式（不會寫入正式後端）' : '',
    statusKind: '',
    canEdit: options.canEdit !== false,
    dirty: false,
    cycleMessage: '',
  };

  function persistDeps() {
    if (!state.projectId) return;
    saveLocalDeps(state.projectId, state.rows);
  }

  function commitHistory(label) {
    snapshots.push(state.rows, label);
  }

  function ingest(schedule, overview, holidays, loadFailed) {
    state.loadFailed = !!loadFailed;
    if (overview) state.overview = overview;
    if (holidays) {
      state.holidays = buildHolidaySet(holidays, {
        preferBackendOnly: holidays.length > 0,
      });
    }
    // 切換案件或重新載入排程 → 清空 Undo/Redo
    snapshots.clear();
    pendingPreview = null;
    state.cycleMessage = '';
    if (state.loadFailed) {
      state.rows = [];
    } else {
      const loaded = fromLegacySchedule(schedule || []);
      state.rows = applyLocalDeps(state.projectId, loaded);
    }
    paint();
  }

  ingest(options.schedule, options.overview, options.holidays || [], options.loadFailed);

  function range() {
    return computeTimelineRange(state.rows, { padDays: 14 });
  }

  function model() {
    const empty = !state.loadFailed && state.rows.length === 0;
    const warn = checkProjectEndWarning(state.rows, state.overview['預計完工日']);
    return {
      rows: state.rows,
      range: range(),
      holidays: state.holidays,
      zoom: state.zoom,
      depCascadeEnabled: state.depCascadeEnabled,
      cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
      statusText: state.cycleMessage || state.statusText,
      statusKind: state.cycleMessage ? 'error' : state.statusKind,
      loadFailed: state.loadFailed,
      empty,
      canSave: state.canEdit && !state.loadFailed && !empty && !state.demoMode,
      canTemplate: state.canEdit && !state.loadFailed,
      canUndo: snapshots.canUndo(),
      canRedo: snapshots.canRedo(),
      dependencyEdges: listDependencyEdges(state.rows),
      projectEndWarning: warn.exceeded
        ? `警告：最晚預排 ${warn.latestEnd} 已超過預計完工日 ${warn.projectEnd}（只提醒，不自動改）`
        : null,
    };
  }

  function paint() {
    if (interaction) {
      interaction.destroy();
      interaction = null;
    }
    renderGanttView(mountEl, model(), {
      onAction: handleAction,
      onFieldChange: handleFieldChange,
      onAfterRender: (root) => {
        interaction = attachGanttInteractions(root, {
          dayWidth: dayWidthForZoom(state.zoom),
          rangeStart: range().start,
          onDragStart: ({ rowId }) => {
            dragBefore = state.rows.find((r) => r.id === rowId) || null;
          },
          onDragMove: ({ rowId, mode, deltaDays, tipEl }) => {
            if (!dragBefore) return;
            const live = applyDragLocal(dragBefore, mode, deltaDays);
            if (tipEl && live) {
              tipEl.textContent = `${live.plannedStart} ～ ${live.plannedEnd}`;
            }
            const bar = mountEl.querySelector(`.gantt-bar-planned[data-row-id="${rowId}"]`);
            if (bar && live) {
              const dayW = dayWidthForZoom(state.zoom);
              const startIdx = dateIndex(live.plannedStart);
              const len =
                Math.round(
                  (Date.parse(live.plannedEnd + 'T00:00:00') -
                    Date.parse(live.plannedStart + 'T00:00:00')) /
                    86400000
                ) + 1;
              if (startIdx >= 0) {
                bar.style.left = `${startIdx * dayW}px`;
                bar.style.width = `${Math.max(dayW, len * dayW - 2)}px`;
              }
            }
          },
          onDragEnd: ({ rowId, mode, deltaDays }) => {
            if (!dragBefore || dragBefore.id !== rowId) return;
            const after = applyDragLocal(dragBefore, mode, deltaDays);
            if (!after) {
              dragBefore = null;
              paint();
              return;
            }
            pendingPreview = buildDependencyCascadePreview(dragBefore, after, state.rows, {
              enabled: state.depCascadeEnabled,
              holidays: state.holidays,
            });
            const host = mountEl.querySelector('.gantt-preview-host');
            renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
              cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
            });
            dragBefore = null;
          },
          onDragCancel: () => {
            pendingPreview = null;
            dragBefore = null;
            paint();
          },
        });
        scrollMainToToday(root);
      },
    });
  }

  function dateIndex(dateStr) {
    const r = range();
    const start = Date.parse(r.start + 'T00:00:00');
    const cur = Date.parse(dateStr + 'T00:00:00');
    if (Number.isNaN(start) || Number.isNaN(cur)) return -1;
    return Math.round((cur - start) / 86400000);
  }

  function applyDragLocal(before, mode, deltaDays) {
    if (mode === 'move') return applyDrag(before, 'move', { deltaDays });
    if (mode === 'resize-left') {
      const newStart = addCalendarDays(before.plannedStart, deltaDays);
      return applyDrag(before, 'resize-left', { newStart });
    }
    if (mode === 'resize-right') {
      const newEnd = addCalendarDays(before.plannedEnd, deltaDays);
      return applyDrag(before, 'resize-right', { newEnd });
    }
    return null;
  }

  function isTypingTarget(el) {
    if (!el || !(el instanceof Element)) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return !!el.closest('input, textarea, select, [contenteditable="true"]');
  }

  function bindKeyboard() {
    unbindKeyboard();
    keyHandler = (e) => {
      if (isTypingTarget(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = String(e.key || '').toLowerCase();
      if (key === 'z' && e.shiftKey) {
        e.preventDefault();
        handleAction('redo');
        return;
      }
      if (key === 'z') {
        e.preventDefault();
        handleAction('undo');
        return;
      }
      if (key === 'y') {
        e.preventDefault();
        handleAction('redo');
      }
    };
    window.addEventListener('keydown', keyHandler);
  }

  function unbindKeyboard() {
    if (keyHandler) {
      window.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
  }

  bindKeyboard();

  function applySetPredecessorSync(rowId, predId) {
    const result = setPredecessor(state.rows, rowId, predId || '');
    if (!result.ok) {
      state.cycleMessage = result.message;
      state.statusKind = 'error';
      paint();
      return false;
    }
    commitHistory('before-set-predecessor');
    let next = result.rows;
    if (state.depCascadeEnabled && predId) {
      const row = next.find((r) => r.id === rowId);
      if (row) {
        const enforced = enforceFsAgainstPredecessors(row, next, state.holidays);
        next = next.map((r) => (r.id === rowId ? enforced : r));
      }
    }
    state.rows = next;
    state.dirty = true;
    state.cycleMessage = '';
    state.statusText = predId ? '已設定前置任務（尚未存檔）' : '已清除前置任務（尚未存檔）';
    state.statusKind = '';
    persistDeps();
    paint();
    return true;
  }

  async function handleAction(action, value) {
    if (action === 'zoom-day') {
      state.zoom = 'day';
      paint();
      return;
    }
    if (action === 'zoom-week') {
      state.zoom = 'week';
      paint();
      return;
    }
    if (action === 'zoom-month') {
      state.zoom = 'month';
      paint();
      return;
    }
    if (action === 'scroll-today') {
      scrollMainToToday(mountEl);
      return;
    }
    if (action === 'cascade-mode' || action === 'dep-cascade') {
      const on =
        value === 'cascade' ||
        value === 'same-trade' ||
        value === 'on' ||
        value === 'true' ||
        value === true;
      state.depCascadeEnabled = on;
      state.cycleMessage = '';
      paint();
      return;
    }
    if (action === 'preview-nudge') {
      nudgePendingPreview(Number(value) || 0);
      return;
    }
    if (action === 'retry') {
      state.statusText = '重新讀取中…';
      state.statusKind = '';
      paint();
      await options.reloadFn?.();
      return;
    }
    if (action === 'preview-cancel') {
      pendingPreview = null;
      paint();
      return;
    }
    if (action === 'preview-apply') {
      if (!pendingPreview) return;
      commitHistory('before-drag-apply');
      state.rows = applyDependencyCascadePreview(state.rows, pendingPreview);
      const dragged = pendingPreview.changes.find((c) => c.kind === 'dragged');
      if (dragged) {
        state.rows = state.rows.map((r) =>
          r.id === dragged.id
            ? {
                ...r,
                plannedStart: dragged.after.plannedStart,
                plannedEnd: dragged.after.plannedEnd,
              }
            : r
        );
      }
      pendingPreview = null;
      state.dirty = true;
      state.cycleMessage = '';
      state.statusText = '已套用預覽（尚未存檔）';
      state.statusKind = '';
      const r0 = range();
      const focus = state.rows[0]?.plannedEnd;
      if (focus) extendTimelineIfNeeded(r0, focus);
      persistDeps();
      paint();
      return;
    }
    if (action === 'undo') {
      const prev = snapshots.undo(state.rows);
      if (prev) {
        state.rows = prev;
        state.dirty = true;
        state.cycleMessage = '';
        state.statusText = '已復原';
        state.statusKind = '';
        persistDeps();
        paint();
      }
      return;
    }
    if (action === 'redo') {
      const next = snapshots.redo(state.rows);
      if (next) {
        state.rows = next;
        state.dirty = true;
        state.cycleMessage = '';
        state.statusText = '已重做';
        state.statusKind = '';
        persistDeps();
        paint();
      }
      return;
    }
    if (action === 'save') {
      await doSave();
      return;
    }
    if (action === 'template-new' || action === 'template-old') {
      await doTemplate(action === 'template-new' ? '新屋案' : '老屋案');
      return;
    }
    if (action === 'add-missing') {
      doAddMissing();
      return;
    }
    if (action === 'set-predecessor') {
      const raw = String(value || '');
      const sep = raw.indexOf('::');
      const rowId = sep >= 0 ? raw.slice(0, sep) : raw;
      const predId = sep >= 0 ? raw.slice(sep + 2) : '';
      applySetPredecessorSync(rowId, predId);
    }
  }

  function nudgePendingPreview(deltaDays) {
    if (!pendingPreview || !deltaDays) return;
    const dragged = pendingPreview.changes.find((c) => c.kind === 'dragged');
    if (!dragged) return;
    const row = state.rows.find((r) => r.id === dragged.id);
    if (!row) return;
    const before = {
      ...row,
      plannedStart: dragged.before.plannedStart,
      plannedEnd: dragged.before.plannedEnd,
    };
    const after = {
      ...row,
      plannedStart: addCalendarDays(dragged.after.plannedStart, deltaDays),
      plannedEnd: addCalendarDays(dragged.after.plannedEnd, deltaDays),
    };
    if (!after.plannedStart || !after.plannedEnd) return;
    pendingPreview = buildDependencyCascadePreview(before, after, state.rows, {
      enabled: state.depCascadeEnabled,
      holidays: state.holidays,
    });
    const host = mountEl.querySelector('.gantt-preview-host');
    renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
      cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
    });
    const bar = mountEl.querySelector(`.gantt-bar-planned[data-row-id="${dragged.id}"]`);
    if (bar) {
      const dayW = dayWidthForZoom(state.zoom);
      const startIdx = dateIndex(after.plannedStart);
      const len =
        Math.round(
          (Date.parse(after.plannedEnd + 'T00:00:00') -
            Date.parse(after.plannedStart + 'T00:00:00')) /
            86400000
        ) + 1;
      if (startIdx >= 0) {
        bar.style.left = `${startIdx * dayW}px`;
        bar.style.width = `${Math.max(dayW, len * dayW - 2)}px`;
      }
    }
  }

  function handleFieldChange(rowId, field, value) {
    const row = state.rows.find((r) => r.id === rowId);
    if (!row) return;

    if (field === 'predecessorId') {
      applySetPredecessorSync(rowId, value || '');
      return;
    }

    commitHistory(`before-edit-${field}`);
    const beforeRows = cloneRows(state.rows);

    if (field === 'plannedStart' || field === 'plannedEnd') {
      const start = field === 'plannedStart' ? value : row.plannedStart;
      const end = field === 'plannedEnd' ? value : row.plannedEnd;
      const next = setPlannedDates(row, start, end);
      let rows = state.rows.map((r) => (r.id === rowId ? next : r));
      if (state.depCascadeEnabled) {
        const preview = buildDependencyCascadePreview(row, next, beforeRows, {
          enabled: true,
          holidays: state.holidays,
        });
        rows = applyDependencyCascadePreview(rows, preview);
      }
      state.rows = rows;
      state.dirty = true;
      state.statusText = '已改日期（尚未存檔）';
    } else if (field === 'actualStart' || field === 'actualEnd') {
      state.rows = state.rows.map((r) =>
        r.id === rowId ? { ...r, [field]: value || null } : r
      );
      state.dirty = true;
      state.statusText = '已改日期（尚未存檔）';
    } else if (field === 'status') {
      state.rows = state.rows.map((r) => (r.id === rowId ? { ...r, status: value } : r));
      state.dirty = true;
      state.statusText = '已改狀態（尚未存檔）';
    }
    state.cycleMessage = '';
    persistDeps();
    paint();
  }

  async function doSave() {
    if (state.loadFailed) {
      state.statusText = '讀取失敗時不能存檔';
      state.statusKind = 'error';
      paint();
      return;
    }
    if (state.demoMode) {
      commitHistory('before-demo-save');
      persistDeps();
      state.statusText = '示範模式：已在本機模擬儲存（未打後端）';
      state.statusKind = 'ok';
      state.dirty = false;
      paint();
      return;
    }
    if (!options.saveFn) {
      state.statusText = '沒有存成功：未接上存檔函式';
      state.statusKind = 'error';
      paint();
      return;
    }
    commitHistory('before-save');
    state.statusText = '儲存中…';
    state.statusKind = '';
    paint();
    // 重要：updateSchedule 只送既有欄位，不含依賴（本機相容層另存）
    const legacy = toLegacySchedule(state.rows);
    if ((options.baselineCount || 0) > 0 && legacy.length === 0) {
      state.statusText = '沒有存成功：存檔內容是空的，已擋下以免蓋掉舊排程';
      state.statusKind = 'error';
      paint();
      return;
    }
    try {
      const result = await options.saveFn(legacy);
      if (result && result.success) {
        persistDeps();
        state.statusText = `已儲存 ${new Date().toLocaleTimeString('zh-TW', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}`;
        state.statusKind = 'ok';
        state.dirty = false;
      } else {
        state.statusText = `沒有存成功${result?.message ? '：' + result.message : ''}`;
        state.statusKind = 'error';
      }
    } catch (err) {
      state.statusText = `沒有存成功：${err.message || err}`;
      state.statusKind = 'error';
    }
    paint();
  }

  async function doTemplate(type) {
    if (state.loadFailed) {
      state.statusText = '讀取失敗時不能套範本';
      state.statusKind = 'error';
      paint();
      return;
    }
    if (canApplyFullTemplate(state.rows)) {
      if (state.demoMode) {
        commitHistory('before-template');
        state.rows = applyLocalDeps(state.projectId, fromLegacySchedule(getDemoSchedule()));
        state.statusText = '示範：已套用示範排程';
        state.statusKind = 'ok';
        persistDeps();
        paint();
        return;
      }
      await options.templateFn?.(type);
      return;
    }
    doAddMissing();
  }

  function doAddMissing() {
    if (state.loadFailed) {
      state.statusText = '讀取失敗時不能套範本';
      state.statusKind = 'error';
      paint();
      return;
    }
    const template = state.demoMode
      ? getDemoTemplate()
      : options.templateRows || getDemoTemplate();
    const preview = mergeMissingTrades(state.rows, template);
    if (preview.added.length === 0) {
      state.statusText = '沒有缺少的工種可加入';
      state.statusKind = '';
      paint();
      return;
    }
    const ok = confirm(
      `將加入 ${preview.added.length} 個缺少的工種（既有日期不改）。確定？\n` +
        preview.added.map((a) => `- ${a.trade}／${a.name}`).join('\n')
    );
    if (!ok) return;
    commitHistory('before-add-missing');
    state.rows = preview.merged;
    state.dirty = true;
    state.statusText = `已加入 ${preview.added.length} 項（尚未存檔）`;
    state.statusKind = '';
    persistDeps();
    paint();
  }

  return {
    ingest,
    paint,
    getRows: () => cloneRows(state.rows),
    getLegacy: () => toLegacySchedule(state.rows),
    setLoadFailed(v) {
      state.loadFailed = !!v;
      paint();
    },
    setStatus(text, kind = '') {
      state.statusText = text;
      state.statusKind = kind;
      paint();
    },
    setPredecessorForTest(rowId, predId) {
      return applySetPredecessorSync(rowId, predId);
    },
    getHistorySize: () => snapshots.size(),
    canUndo: () => snapshots.canUndo(),
    canRedo: () => snapshots.canRedo(),
    isDepCascadeEnabled: () => state.depCascadeEnabled,
    async simulateSaveFailure() {
      state.statusText = '儲存中…';
      paint();
      state.statusText = '沒有存成功：測試模擬失敗';
      state.statusKind = 'error';
      paint();
    },
    destroy() {
      unbindKeyboard();
      interaction?.destroy();
      mountEl.innerHTML = '';
    },
  };
}
