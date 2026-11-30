/**
 * 甘特測試版控制器：串 engine + view + interaction；存檔／讀取防呆。
 * 階段 2：FS 前置依賴連動＋多步 Undo/Redo。
 * 階段 3：跨案撞期提示、假日底色名稱、依師傅看全部（只讀）。
 * 階段 4：叫料／進場前提醒（唯讀清單＋複製草稿；不發 LINE、不寫入）。
 * 階段 5：客人版乾淨進度匯出（列印／存圖／分享）＋手機觸控優化。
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
  applyPredecessorWithCascade,
  setPlannedDates,
  mergeMissingTrades,
  canApplyFullTemplate,
  checkProjectEndWarning,
  cloneRows,
  listDependencyEdges,
  detectAssigneeConflicts,
  buildAssigneeViewRows,
  assigneeGroupHeaders,
  applyAvoidHolidaysToRow,
  applyAvoidHolidaysToPreview,
  buildMaterialReminders,
  formatReminderDraft,
  formatReminderListDraft,
  buildClientProgressExport,
  clientPayloadForbiddenToken,
} from '../gantt-engine/src/index.js';
import { renderGanttView, renderPreviewPanel, scrollMainToToday } from './ganttView.js';
import { attachGanttInteractions } from './ganttInteraction.js';
import { getDemoSchedule, getDemoTemplate, getDemoCrossProjectSchedules, getDemoOverview } from './demoData.js';
import { applyLocalDeps, saveLocalDeps } from './depLocalStore.js';
import {
  listCachedOtherProjectIds,
  loadOtherProjectSchedules,
  flattenProjectSchedules,
} from './crossProjectLoader.js';
import {
  prepareClientExport,
  printClientProgress,
  renderClientProgressPngBlob,
  downloadBlob,
  shareClientProgress,
} from './clientExportActions.js';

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
 *   listOtherProjectIdsFn?: (currentProjectId: string) => string[]|Promise<string[]>,
 *   fetchProjectScheduleFn?: (projectId: string) => Promise<{ schedule?: object[], overview?: object }|null>,
 *   crossProjectSchedules?: { projectId: string, projectName?: string, schedule: object[] }[],
 * }} options
 */
export function createGanttController(mountEl, options = {}) {
  const snapshots = createSnapshotStack(20);
  let interaction = null;
  let pendingPreview = null;
  let dragBefore = null;
  let keyHandler = null;
  let crossLoadToken = 0;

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
    /** 避開假日（不強制）；預設關——拖／連動後可把落在假日／週日的起迄往後推 */
    avoidHolidays: false,
    /** project = 本案編輯；assignee = 依師傅看全部（只讀） */
    viewMode: 'project',
    statusText: options.demoMode ? '示範模式（不會寫入正式後端）' : '',
    statusKind: '',
    canEdit: options.canEdit !== false,
    dirty: false,
    cycleMessage: '',
    /** @type {{ projectId: string, projectName: string, schedule: object[] }[]} */
    crossProjects: Array.isArray(options.crossProjectSchedules)
      ? options.crossProjectSchedules
      : [],
    crossLoadState: 'idle', // idle | loading | ready | skipped
    conflictByRowId: new Map(),
    assigneeRows: [],
    assigneeHeaders: new Map(),
    /** 客人版匯出預覽開合（純前端，不上傳） */
    clientExportOpen: false,
  };

  if (!state.crossProjects.length && (state.demoMode || options.demoMode)) {
    state.crossProjects = getDemoCrossProjectSchedules();
  }

  function persistDeps() {
    if (!state.projectId) return;
    saveLocalDeps(state.projectId, state.rows);
  }

  function commitHistory(label) {
    snapshots.push(state.rows, label);
  }

  function refreshConflicts() {
    if (state.viewMode === 'assignee') {
      state.conflictByRowId = new Map();
      return;
    }
    const foreign = flattenProjectSchedules(state.crossProjects || []);
    state.conflictByRowId = detectAssigneeConflicts(state.rows, foreign, {
      currentProjectId: state.projectId,
    });
  }

  function rebuildAssigneeRows() {
    const selfSchedule = toLegacySchedule(state.rows).map((row) => ({
      ...row,
      案號: row['案號'] || state.projectId,
      案場名稱:
        row['案場名稱'] ||
        state.overview['案場名稱'] ||
        state.overview.siteName ||
        '',
    }));
    const projects = [
      {
        projectId: state.projectId || 'current',
        projectName:
          state.overview['案場名稱'] ||
          state.overview.siteName ||
          (state.demoMode ? getDemoOverview()['案場名稱'] : ''),
        schedule: selfSchedule,
      },
      ...(state.crossProjects || []),
    ];
    state.assigneeRows = buildAssigneeViewRows(projects);
    state.assigneeHeaders = assigneeGroupHeaders(state.assigneeRows);
  }

  function ingest(schedule, overview, holidays, loadFailed) {
    state.loadFailed = !!loadFailed;
    if (overview) state.overview = overview;
    if (holidays) {
      // 畫面名稱仍靠前端設定檔；工作天集合：有後端清單就聯集內建，避免缺 2026/2027 名稱日
      state.holidays = buildHolidaySet(holidays, { preferBackendOnly: false });
    }
    // 切換案件或重新載入排程 → 清空 Undo/Redo
    snapshots.clear();
    pendingPreview = null;
    state.cycleMessage = '';
    state.viewMode = 'project';
    if (state.loadFailed) {
      state.rows = [];
    } else {
      const loaded = fromLegacySchedule(schedule || []);
      state.rows = applyLocalDeps(state.projectId, loaded);
    }
    refreshConflicts();
    rebuildAssigneeRows();
    paint();
    void ensureCrossProjectsLoaded();
  }

  ingest(options.schedule, options.overview, options.holidays || [], options.loadFailed);

  function visibleRows() {
    return state.viewMode === 'assignee' ? state.assigneeRows : state.rows;
  }

  function range() {
    return computeTimelineRange(visibleRows(), { padDays: 14 });
  }

  function model() {
    const rows = visibleRows();
    const projectEmpty = !state.loadFailed && state.rows.length === 0;
    const assigneeEmpty = state.viewMode === 'assignee' && rows.length === 0;
    const warn =
      state.viewMode === 'project'
        ? checkProjectEndWarning(state.rows, state.overview['預計完工日'])
        : { exceeded: false };
    const canEditDates = state.canEdit && state.viewMode === 'project' && !state.loadFailed;
    return {
      rows,
      range: range(),
      holidays: state.holidays,
      zoom: state.zoom,
      viewMode: state.viewMode,
      depCascadeEnabled: state.depCascadeEnabled,
      avoidHolidays: state.avoidHolidays,
      cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
      statusText: state.cycleMessage || state.statusText,
      statusKind: state.cycleMessage ? 'error' : state.statusKind,
      loadFailed: state.loadFailed,
      empty: state.viewMode === 'assignee' ? assigneeEmpty : projectEmpty,
      emptyKind: state.viewMode === 'assignee' ? 'assignee' : 'project',
      canSave: canEditDates && !projectEmpty && !state.demoMode,
      canTemplate: canEditDates && state.viewMode === 'project',
      canUndo: canEditDates && snapshots.canUndo(),
      canRedo: canEditDates && snapshots.canRedo(),
      canEditDates,
      conflictByRowId: state.conflictByRowId,
      assigneeGroupHeaders: state.assigneeHeaders,
      dependencyEdges: state.viewMode === 'project' ? listDependencyEdges(state.rows) : [],
      projectEndWarning: warn.exceeded
        ? `警告：最晚預排 ${warn.latestEnd} 已超過預計完工日 ${warn.projectEnd}（只提醒，不自動改）`
        : null,
      materialReminders:
        state.viewMode === 'project' && !state.loadFailed
          ? buildMaterialReminders(state.rows, state.holidays)
          : [],
      clientExportOpen: state.viewMode === 'project' && state.clientExportOpen,
      clientExport:
        state.viewMode === 'project' && state.clientExportOpen
          ? buildClientProgressExport(state.rows, {
              projectId: state.projectId,
              projectName: projectLabel(),
            })
          : null,
    };
  }

  function openClientExport() {
    if (state.viewMode !== 'project' || state.loadFailed) return;
    const prepared = prepareClientExport(state.rows, {
      projectId: state.projectId,
      projectName: projectLabel(),
    });
    const leaked = clientPayloadForbiddenToken(prepared.payload);
    if (leaked) {
      state.statusText = '客人版產生失敗：仍含內部欄位';
      state.statusKind = 'error';
      paint({ restorePreview: true });
      return;
    }
    state.clientExportOpen = true;
    state.cycleMessage = '';
    state.statusText = '已開啟客人版進度表（不含師傅／成本／備註）';
    state.statusKind = 'ok';
    paint({ restorePreview: true });
  }

  function closeClientExport() {
    state.clientExportOpen = false;
    paint({ restorePreview: true });
  }

  async function runClientExportPrint() {
    const { payload } = prepareClientExport(state.rows, {
      projectId: state.projectId,
      projectName: projectLabel(),
    });
    const res = printClientProgress(payload);
    state.statusText = res.ok
      ? '已開啟列印預覽（請自行確認後列印）'
      : res.reason === 'popup-blocked'
        ? '瀏覽器擋住預覽視窗，請允許後再試'
        : '無法開啟列印預覽';
    state.statusKind = res.ok ? 'ok' : 'error';
    paint({ restorePreview: true });
  }

  async function runClientExportImage() {
    try {
      const { payload } = prepareClientExport(state.rows, {
        projectId: state.projectId,
        projectName: projectLabel(),
      });
      const blob = await renderClientProgressPngBlob(payload);
      const safeId = String(state.projectId || 'progress').replace(/[^\w.-]+/g, '_');
      downloadBlob(blob, `施工進度-客人版-${safeId}.png`);
      state.statusText = '已下載進度圖（僅存本機，未上傳）';
      state.statusKind = 'ok';
    } catch (_) {
      state.statusText = '存圖失敗，請改用列印或分享文字';
      state.statusKind = 'error';
    }
    paint({ restorePreview: true });
  }

  async function runClientExportShare() {
    const prepared = prepareClientExport(state.rows, {
      projectId: state.projectId,
      projectName: projectLabel(),
    });
    let file;
    try {
      const blob = await renderClientProgressPngBlob(prepared.payload);
      file = new File([blob], '施工進度-客人版.png', { type: 'image/png' });
    } catch (_) {
      file = undefined;
    }
    const shared = await shareClientProgress({
      title: prepared.payload.title,
      text: prepared.text,
      file,
    });
    if (shared.ok) {
      state.statusText = '已叫出分享（不會自動發送）';
      state.statusKind = 'ok';
    } else if (shared.mode === 'cancelled') {
      state.statusText = '已取消分享';
      state.statusKind = '';
    } else {
      const ok = await copyTextToClipboard(prepared.text);
      state.statusText = ok
        ? '此裝置不支援系統分享，已複製客人版文字到剪貼簿'
        : '分享失敗，請改用列印或存圖';
      state.statusKind = ok ? 'ok' : 'error';
    }
    paint({ restorePreview: true });
  }

  function projectLabel() {
    return (
      state.overview['案場名稱'] ||
      state.overview.siteName ||
      (state.projectId ? `案 ${state.projectId}` : '本案')
    );
  }

  async function copyTextToClipboard(text) {
    const value = String(text || '');
    if (!value) return false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_) {
      /* fall through */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (_) {
      return false;
    }
  }

  async function copyReminderDraft(reminderId) {
    const items = buildMaterialReminders(state.rows, state.holidays);
    const opts = { projectName: projectLabel() };
    let text = '';
    if (!reminderId || reminderId === '__all__') {
      text = formatReminderListDraft(items, opts);
    } else {
      const hit = items.find((x) => x.id === reminderId);
      text = hit ? formatReminderDraft(hit, opts) : formatReminderListDraft(items, opts);
    }
    const ok = await copyTextToClipboard(text);
    state.cycleMessage = '';
    state.statusText = ok
      ? '已複製提醒草稿（不會自動發 LINE）'
      : '複製失敗，請手動選取文字';
    state.statusKind = ok ? 'ok' : 'error';
    // Codex P2：複製唯讀草稿不可沖掉拖拉 pendingPreview（套用／取消）
    paint({ restorePreview: true });
  }

  function restorePendingPreviewIfAny() {
    if (!pendingPreview || state.viewMode !== 'project') return;
    const host = mountEl.querySelector('.gantt-preview-host');
    if (!host) return;
    renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
      cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
      avoidHolidays: state.avoidHolidays,
    });
  }

  /**
   * 背景跨案載入完成時用：拖拉中延後重畫；有預覽則重畫後還原預覽面板。
   */
  function paintAfterBackgroundLoad() {
    if (dragBefore) {
      // 拖拉進行中：只更新衝突／依師傅資料，畫面等拖完再畫
      refreshConflicts();
      rebuildAssigneeRows();
      return;
    }
    paint({ restorePreview: true });
  }

  function paint(opts = {}) {
    const restorePreview = !!opts.restorePreview;
    if (interaction) {
      interaction.destroy();
      interaction = null;
    }
    renderGanttView(mountEl, model(), {
      onAction: handleAction,
      onFieldChange: handleFieldChange,
      onAfterRender: (root) => {
        const canDrag = state.canEdit && state.viewMode === 'project' && !state.loadFailed;
        if (canDrag) {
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
              let preview = buildDependencyCascadePreview(dragBefore, after, state.rows, {
                enabled: state.depCascadeEnabled,
                holidays: state.holidays,
              });
              preview = applyAvoidHolidaysToPreview(preview, state.holidays, {
                enabled: state.avoidHolidays,
              });
              pendingPreview = preview;
              const host = mountEl.querySelector('.gantt-preview-host');
              renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
                cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
                avoidHolidays: state.avoidHolidays,
              });
              dragBefore = null;
            },
            onDragCancel: () => {
              pendingPreview = null;
              dragBefore = null;
              paint();
            },
          });
        }
        if (restorePreview) restorePendingPreviewIfAny();
        scrollMainToToday(root);
      },
    });
  }

  async function ensureCrossProjectsLoaded() {
    if (state.demoMode) {
      // ingest 前若已填示範跨案，衝突已算過並 paint 過 → 避免再 paint 干擾長按 e2e
      if (!state.crossProjects.length) {
        state.crossProjects = getDemoCrossProjectSchedules();
        state.crossLoadState = 'ready';
        refreshConflicts();
        rebuildAssigneeRows();
        paintAfterBackgroundLoad();
      } else {
        state.crossLoadState = 'ready';
      }
      return;
    }
    if (Array.isArray(options.crossProjectSchedules) && options.crossProjectSchedules.length) {
      const already = state.crossLoadState === 'ready' && state.crossProjects === options.crossProjectSchedules;
      state.crossProjects = options.crossProjectSchedules;
      state.crossLoadState = 'ready';
      refreshConflicts();
      rebuildAssigneeRows();
      if (!already) paintAfterBackgroundLoad();
      return;
    }
    if (typeof options.fetchProjectScheduleFn !== 'function') {
      state.crossLoadState = 'skipped';
      return;
    }
    const token = ++crossLoadToken;
    state.crossLoadState = 'loading';
    try {
      let ids = [];
      if (typeof options.listOtherProjectIdsFn === 'function') {
        ids = (await options.listOtherProjectIdsFn(state.projectId)) || [];
      } else {
        ids = listCachedOtherProjectIds(state.projectId);
      }
      const loaded = await loadOtherProjectSchedules(ids, options.fetchProjectScheduleFn, {
        maxProjects: 24,
        concurrency: 3,
      });
      if (token !== crossLoadToken) return;
      state.crossProjects = loaded;
      state.crossLoadState = 'ready';
      refreshConflicts();
      rebuildAssigneeRows();
      paintAfterBackgroundLoad();
    } catch (_) {
      if (token !== crossLoadToken) return;
      state.crossLoadState = 'skipped';
      // 靜默：不擋操作
    }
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
    // 先算結果再入歷史，失敗不佔 Undo；成功則「設前置＋整批連動」算單一步
    const result = applyPredecessorWithCascade(state.rows, rowId, predId || '', {
      enabled: state.depCascadeEnabled,
      holidays: state.holidays,
    });
    if (!result.ok) {
      state.cycleMessage = result.message;
      state.statusKind = 'error';
      paint();
      return false;
    }
    commitHistory('before-set-predecessor');
    state.rows = result.rows;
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
    if (action === 'copy-reminder-draft') {
      // 只複製文字；不寫入、不發 LINE；依師傅檢視也可複製
      await copyReminderDraft(value);
      return;
    }
    if (action === 'client-export-open') {
      openClientExport();
      return;
    }
    if (action === 'client-export-close') {
      closeClientExport();
      return;
    }
    if (action === 'client-export-print') {
      await runClientExportPrint();
      return;
    }
    if (action === 'client-export-image') {
      await runClientExportImage();
      return;
    }
    if (action === 'client-export-share') {
      await runClientExportShare();
      return;
    }
    if (action === 'view-mode') {
      const next = value === 'assignee' ? 'assignee' : 'project';
      if (next === state.viewMode) return;
      pendingPreview = null;
      state.clientExportOpen = false;
      state.viewMode = next;
      if (next === 'assignee') {
        await ensureCrossProjectsLoaded();
        rebuildAssigneeRows();
        state.statusText = '依師傅看全部案件（只讀）';
        state.statusKind = '';
        state.cycleMessage = '';
      } else {
        refreshConflicts();
        state.statusText = state.demoMode ? '示範模式（不會寫入正式後端）' : state.dirty ? '尚未存檔' : '';
        state.statusKind = '';
      }
      paint();
      return;
    }
    if (state.viewMode === 'assignee') {
      // 只讀模式：僅允許縮放／今天／切回本案件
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
    if (action === 'avoid-holidays') {
      state.avoidHolidays = value === 'on' || value === 'true' || value === true;
      state.cycleMessage = '';
      state.statusText = state.avoidHolidays
        ? '已開「避開假日」（不強制：只在套用時往後推）'
        : '已關「避開假日」';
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
      refreshConflicts();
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
        refreshConflicts();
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
        refreshConflicts();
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
    let preview = buildDependencyCascadePreview(before, after, state.rows, {
      enabled: state.depCascadeEnabled,
      holidays: state.holidays,
    });
    preview = applyAvoidHolidaysToPreview(preview, state.holidays, {
      enabled: state.avoidHolidays,
    });
    pendingPreview = preview;
    const host = mountEl.querySelector('.gantt-preview-host');
    renderPreviewPanel(host, pendingPreview, { onAction: handleAction }, {
      cascadeMode: state.depCascadeEnabled ? 'cascade' : 'none',
      avoidHolidays: state.avoidHolidays,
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
    if (state.viewMode === 'assignee' || !state.canEdit) return;
    const row = state.rows.find((r) => r.id === rowId);
    if (!row) return;

    if (field === 'predecessorId') {
      applySetPredecessorSync(rowId, value || '');
      refreshConflicts();
      return;
    }

    commitHistory(`before-edit-${field}`);
    const beforeRows = cloneRows(state.rows);

    if (field === 'plannedStart' || field === 'plannedEnd') {
      const start = field === 'plannedStart' ? value : row.plannedStart;
      const end = field === 'plannedEnd' ? value : row.plannedEnd;
      let next = setPlannedDates(row, start, end);
      next = applyAvoidHolidaysToRow(next, state.holidays, { enabled: state.avoidHolidays });
      let rows = state.rows.map((r) => (r.id === rowId ? next : r));
      if (state.depCascadeEnabled) {
        let preview = buildDependencyCascadePreview(row, next, beforeRows, {
          enabled: true,
          holidays: state.holidays,
        });
        preview = applyAvoidHolidaysToPreview(preview, state.holidays, {
          enabled: state.avoidHolidays,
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
    refreshConflicts();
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
    getViewMode: () => state.viewMode,
    getConflictInfo: (rowId) => state.conflictByRowId.get(rowId) || null,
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
    async setViewModeForTest(mode) {
      await handleAction('view-mode', mode);
    },
    /** 測試：改欄位（走正式 handleFieldChange） */
    applyFieldChangeForTest(rowId, field, value) {
      handleFieldChange(rowId, field, value);
    },
    async undoForTest() {
      await handleAction('undo');
    },
    async redoForTest() {
      await handleAction('redo');
    },
    /**
     * 測試：模擬「跨案背景載入完成」重畫路徑（拖拉中應延後；有預覽應還原）。
     * @param {{ simulateDrag?: boolean }} [opts]
     */
    simulateBackgroundCrossLoadPaintForTest(opts = {}) {
      if (opts.simulateDrag) {
        dragBefore = state.rows[0] || { id: 'drag-stub' };
      }
      // 假裝已有放開後預覽
      if (opts.withFakePreview) {
        pendingPreview = {
          changes: [
            {
              kind: 'dragged',
              id: state.rows[0]?.id || 'x',
              before: { plannedStart: '2026-11-01', plannedEnd: '2026-11-02' },
              after: { plannedStart: '2026-11-03', plannedEnd: '2026-11-04' },
            },
          ],
        };
      }
      paintAfterBackgroundLoad();
      if (opts.simulateDrag) {
        // 清理 stub，避免後續誤觸
        dragBefore = null;
      }
    },
    getHistorySize: () => snapshots.size(),
    canUndo: () => snapshots.canUndo(),
    canRedo: () => snapshots.canRedo(),
    isDepCascadeEnabled: () => state.depCascadeEnabled,
    getMaterialRemindersForTest: () => buildMaterialReminders(state.rows, state.holidays),
    async copyReminderDraftForTest(id) {
      await copyReminderDraft(id);
    },
    openClientExportForTest() {
      openClientExport();
    },
    getClientExportPayloadForTest() {
      return buildClientProgressExport(state.rows, {
        projectId: state.projectId,
        projectName: projectLabel(),
      });
    },
    async runClientExportShareForTest() {
      await runClientExportShare();
    },
    async setViewModeForTest(mode) {
      await handleAction('view-mode', mode === 'assignee' ? 'assignee' : 'project');
    },
    async simulateSaveFailure() {
      state.statusText = '儲存中…';
      paint();
      state.statusText = '沒有存成功：測試模擬失敗';
      state.statusKind = 'error';
      paint();
    },
    destroy() {
      crossLoadToken += 1;
      unbindKeyboard();
      interaction?.destroy();
      mountEl.innerHTML = '';
    },
  };
}
