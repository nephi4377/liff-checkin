/**
 * 甘特測試版控制器：串 engine + view + interaction；存檔／讀取防呆。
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
  buildCascadePreview,
  applyCascadePreview,
  setPlannedDates,
  mergeMissingTrades,
  canApplyFullTemplate,
  checkProjectEndWarning,
  cloneRows,
} from '../gantt-engine/src/index.js';
import { renderGanttView, renderPreviewPanel, scrollMainToToday } from './ganttView.js';
import { attachGanttInteractions } from './ganttInteraction.js';
import { getDemoSchedule, getDemoTemplate } from './demoData.js';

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
  const snapshots = createSnapshotStack();
  let interaction = null;
  let pendingPreview = null;
  let dragBefore = null;

  const state = {
    rows: [],
    holidays: buildHolidaySet(options.holidays || []),
    overview: options.overview || {},
    projectId: options.projectId || '',
    loadFailed: !!options.loadFailed,
    demoMode: !!options.demoMode,
    zoom: 'day',
    cascadeMode: 'none', // 預設自由拖曳（可重疊）；可切「連動後續」
    statusText: options.demoMode ? '示範模式（不會寫入正式後端）' : '',
    statusKind: '',
    canEdit: options.canEdit !== false,
    dirty: false,
  };

  function ingest(schedule, overview, holidays, loadFailed) {
    state.loadFailed = !!loadFailed;
    if (overview) state.overview = overview;
    if (holidays) state.holidays = buildHolidaySet(holidays, { preferBackendOnly: holidays.length > 0 });
    if (state.loadFailed) {
      state.rows = [];
    } else {
      state.rows = fromLegacySchedule(schedule || []);
    }
    pendingPreview = null;
    paint();
  }

  ingest(options.schedule, options.overview, options.holidays || [], options.loadFailed);

  function range() {
    let r = computeTimelineRange(state.rows, { padDays: 14 });
    return r;
  }

  function model() {
    const empty = !state.loadFailed && state.rows.length === 0;
    const warn = checkProjectEndWarning(state.rows, state.overview['預計完工日']);
    return {
      rows: state.rows,
      range: range(),
      holidays: state.holidays,
      zoom: state.zoom,
      cascadeMode: state.cascadeMode,
      statusText: state.statusText,
      statusKind: state.statusKind,
      loadFailed: state.loadFailed,
      empty,
      canSave: state.canEdit && !state.loadFailed && !empty && !state.demoMode,
      canTemplate: state.canEdit && !state.loadFailed,
      canUndo: snapshots.canUndo(),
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
            // 即時挪 bar 位置（視覺）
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
            pendingPreview = buildCascadePreview(dragBefore, after, state.rows, {
              cascadeMode: state.cascadeMode,
              holidays: state.holidays,
            });
            const host = mountEl.querySelector('.gantt-preview-host');
            renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
              cascadeMode: state.cascadeMode,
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
    if (action === 'cascade-mode') {
      state.cascadeMode = value === 'cascade' || value === 'same-trade' ? value : 'none';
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
      const host = mountEl.querySelector('.gantt-preview-host');
      const checked = [...(host?.querySelectorAll('[data-overlap-id]:checked') || [])].map((el) =>
        el.getAttribute('data-overlap-id')
      );
      snapshots.push(state.rows, 'before-drag-apply');
      state.rows = applyCascadePreview(state.rows, pendingPreview, {
        includeOverlapIds: checked,
        holidays: state.holidays,
      });
      // 確保 dragged after 套上
      const dragged = pendingPreview.changes.find((c) => c.kind === 'dragged');
      if (dragged) {
        state.rows = state.rows.map((r) =>
          r.id === dragged.id
            ? { ...r, plannedStart: dragged.after.plannedStart, plannedEnd: dragged.after.plannedEnd }
            : r
        );
      }
      pendingPreview = null;
      state.dirty = true;
      state.statusText = '已套用預覽（尚未存檔）';
      state.statusKind = '';
      // 時間軸延長
      const r0 = range();
      const focus = state.rows[0]?.plannedEnd;
      if (focus) {
        const ext = extendTimelineIfNeeded(r0, focus);
        if (ext.extended) {
          /* range() 依 rows 重算即可 */
        }
      }
      paint();
      return;
    }
    if (action === 'undo') {
      const prev = snapshots.undo();
      if (prev) {
        state.rows = prev;
        state.statusText = '已回復上一版（記憶體內）';
        state.statusKind = '';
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
    pendingPreview = buildCascadePreview(before, after, state.rows, {
      cascadeMode: state.cascadeMode,
      holidays: state.holidays,
    });
    const host = mountEl.querySelector('.gantt-preview-host');
    renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
      cascadeMode: state.cascadeMode,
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
    if (field === 'plannedStart' || field === 'plannedEnd') {
      const start = field === 'plannedStart' ? value : row.plannedStart;
      const end = field === 'plannedEnd' ? value : row.plannedEnd;
      const next = setPlannedDates(row, start, end);
      state.rows = state.rows.map((r) => (r.id === rowId ? next : r));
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
      snapshots.push(state.rows, 'before-demo-save');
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
    snapshots.push(state.rows, 'before-save');
    state.statusText = '儲存中…';
    state.statusKind = '';
    paint();
    const legacy = toLegacySchedule(state.rows);
    // 前端保底：載入時有資料卻要存空表 → 不呼叫後端
    if ((options.baselineCount || 0) > 0 && legacy.length === 0) {
      state.statusText = '沒有存成功：存檔內容是空的，已擋下以免蓋掉舊排程';
      state.statusKind = 'error';
      paint();
      return;
    }
    try {
      const result = await options.saveFn(legacy);
      if (result && result.success) {
        state.statusText = `已儲存 ${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
        state.statusKind = 'ok';
        state.dirty = false;
      } else {
        state.statusText = `沒有存成功${result?.message ? '：' + result.message : ''}`;
        state.statusKind = 'error';
        // 保留畫面內容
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
        snapshots.push(state.rows, 'before-template');
        state.rows = fromLegacySchedule(getDemoSchedule());
        state.statusText = '示範：已套用示範排程';
        state.statusKind = 'ok';
        paint();
        return;
      }
      await options.templateFn?.(type);
      return;
    }
    // 已有排程 → 走加入缺少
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
    snapshots.push(state.rows, 'before-add-missing');
    state.rows = preview.merged;
    state.dirty = true;
    state.statusText = `已加入 ${preview.added.length} 項（尚未存檔）`;
    state.statusKind = '';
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
    /** 測試用：模擬存檔失敗 */
    async simulateSaveFailure() {
      state.statusText = '儲存中…';
      paint();
      state.statusText = '沒有存成功：測試模擬失敗';
      state.statusKind = 'error';
      paint();
    },
    destroy() {
      interaction?.destroy();
      mountEl.innerHTML = '';
    },
  };
}
