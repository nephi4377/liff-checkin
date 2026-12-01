/**
 * 甘特畫面渲染（無業務寫入）。資料運算交給 gantt-engine。
 */

import {
  eachDateInclusive,
  calendarDaysInclusive,
  dayOfWeek,
  todayStr,
  dayWidthForZoom,
  rowDurationInfo,
  holidayName,
  holidayShortName,
} from '../gantt-engine/src/index.js';

const STATUS_CYCLE = ['未完成', '施工中', '已完成'];

/**
 * @param {HTMLElement} root
 * @param {{
 *   rows: import('../gantt-engine/src/scheduleModel.js').GanttRow[],
 *   range: { start: string, end: string },
 *   holidays: Set<string>,
 *   zoom: 'day'|'week'|'month',
 *   cascadeMode?: string,
 *   depCascadeEnabled?: boolean,
 *   statusText?: string,
 *   statusKind?: 'ok'|'error'|'',
 *   loadFailed?: boolean,
 *   empty?: boolean,
 *   canSave?: boolean,
 *   canTemplate?: boolean,
 *   canUndo?: boolean,
 *   canRedo?: boolean,
 *   canEditDates?: boolean,
 *   viewMode?: 'project'|'assignee',
 *   avoidHolidays?: boolean,
 *   conflictByRowId?: Map<string, { hasConflict?: boolean, tooltip?: string }>|Record<string, { hasConflict?: boolean, tooltip?: string }>,
 *   assigneeGroupHeaders?: Map<string, string>|Record<string, string>,
 *   dependencyEdges?: { fromId: string, toId: string }[],
 *   projectEndWarning?: string|null,
 *   materialReminders?: object[],
 *   clientExportOpen?: boolean,
 *   clientExport?: object|null,
 * }} model
 * @param {object} handlers
 */
export function renderGanttView(root, model, handlers = {}) {
  const dayW = dayWidthForZoom(model.zoom || 'day');
  root.style.setProperty('--gantt-day-w', `${dayW}px`);

  if (model.loadFailed) {
    root.innerHTML = `
      <div class="gantt-load-error" data-testid="gantt-load-error">
        <p><strong>讀取排程失敗，不是沒有排程</strong></p>
        <p>請檢查網路或稍後再試。此時不能存檔、也不能套範本，以免蓋掉原排程。</p>
        <button type="button" data-gantt-action="retry">重試</button>
      </div>`;
    bindRootActions(root, handlers);
    return;
  }

  if (model.empty) {
    if (model.emptyKind === 'assignee' || model.viewMode === 'assignee') {
      root.innerHTML = `
        <div class="gantt-root is-assignee-view" data-testid="gantt-root" data-view-mode="assignee">
          <div class="gantt-toolbar">
            <div class="gantt-mode-toggle" role="group" aria-label="檢視方式" data-testid="gantt-view-toggle">
              <button type="button" class="gantt-mode-seg" data-gantt-action="view-mode" data-value="project" data-testid="gantt-view-project">本案件</button>
              <button type="button" class="gantt-mode-seg is-active" data-gantt-action="view-mode" data-value="assignee" data-testid="gantt-view-assignee" aria-pressed="true">依師傅看全部案件</button>
            </div>
            <span class="gantt-readonly-badge" data-testid="gantt-readonly-badge">只讀：此模式不可改日期</span>
          </div>
          <div class="gantt-empty" data-testid="gantt-empty-assignee">
            <p>目前看不到有填師傅／工班的跨案排程</p>
            <button type="button" data-gantt-action="view-mode" data-value="project">回本案件</button>
          </div>
        </div>`;
      bindRootActions(root, handlers);
      return;
    }
    root.innerHTML = `
      <div class="gantt-root" data-testid="gantt-root" data-view-mode="project">
        <div class="gantt-toolbar">
          <div class="gantt-mode-toggle" role="group" aria-label="檢視方式" data-testid="gantt-view-toggle">
            <button type="button" class="gantt-mode-seg is-active" data-gantt-action="view-mode" data-value="project" data-testid="gantt-view-project" aria-pressed="true">本案件</button>
            <button type="button" class="gantt-mode-seg" data-gantt-action="view-mode" data-value="assignee" data-testid="gantt-view-assignee" aria-pressed="false">依師傅看全部案件</button>
          </div>
        </div>
        <div class="gantt-empty" data-testid="gantt-empty">
          <p>這一案還沒有排程</p>
          <button type="button" data-gantt-action="template-new" ${model.canTemplate ? '' : 'disabled'}>套用新屋案範本</button>
          <button type="button" data-gantt-action="template-old" ${model.canTemplate ? '' : 'disabled'}>套用舊屋案範本</button>
        </div>
      </div>`;
    bindRootActions(root, handlers);
    return;
  }

  const dates = eachDateInclusive(model.range.start, model.range.end);
  const today = todayStr();
  const todayIdx = dates.indexOf(today);
  const viewMode = model.viewMode === 'assignee' ? 'assignee' : 'project';
  const canEditDates = model.canEditDates !== false && viewMode === 'project';
  const depOn =
    canEditDates &&
    model.depCascadeEnabled !== false &&
    (model.cascadeMode || 'cascade') !== 'none';
  const cascadeMode = depOn ? 'cascade' : 'none';
  const conflictMap = toLookup(model.conflictByRowId);
  const groupHeaders = toLookup(model.assigneeGroupHeaders);

  let monthsHtml = '';
  let daysHtml = '';
  let curMonth = '';
  let monthCount = 0;
  dates.forEach((d, i) => {
    const m = d.slice(0, 7);
    if (m !== curMonth) {
      if (monthCount) {
        monthsHtml += `<div class="gantt-month" style="width:${monthCount * dayW}px">${formatMonthLabel(curMonth)}</div>`;
      }
      curMonth = m;
      monthCount = 0;
    }
    monthCount += 1;
    const dow = dayOfWeek(d);
    const isSunday = dow === 0;
    const isSaturday = dow === 6;
    const isWeekend = isSunday || isSaturday;
    const isHoliday = !!(model.holidays && model.holidays.has(d));
    const isToday = d === today;
    const holFull = isHoliday ? holidayName(d) || '國定假日' : '';
    const holShort = isHoliday ? holidayShortName(d) || holFull : '';
    const cls = [
      isWeekend ? 'is-weekend' : '',
      isSunday ? 'is-sunday' : '',
      isSaturday ? 'is-saturday' : '',
      isHoliday ? 'is-holiday' : '',
      isToday ? 'is-today' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const title = [isSaturday ? '週六' : '', isSunday ? '週日' : '', holFull].filter(Boolean).join('／');
    daysHtml += `<div class="gantt-day ${cls}" style="width:${dayW}px" title="${escapeHtml(title)}" data-date="${d}" ${isHoliday ? 'data-testid="gantt-holiday-day"' : isWeekend ? 'data-testid="gantt-weekend-day"' : ''}>
      <span class="gantt-day-num">${Number(d.slice(8))}</span>
      ${isHoliday ? `<span class="gantt-day-hol" data-testid="gantt-holiday-name">${escapeHtml(holShort)}</span>` : ''}
    </div>`;
    if (i === dates.length - 1 && monthCount) {
      monthsHtml += `<div class="gantt-month" style="width:${monthCount * dayW}px">${formatMonthLabel(curMonth)}</div>`;
    }
  });

  const totalW = dates.length * dayW;
  const dateIndex = new Map(dates.map((d, i) => [d, i]));

  const sideRows = model.rows
    .map((row) => {
      const info = rowDurationInfo(row, model.holidays);
      const status = row.status || '未完成';
      const badgeClass = statusBadgeClass(status);
      const dateRange = formatShortRange(row.plannedStart, row.plannedEnd);
      const conflict = conflictMap.get(row.id);
      const hasConflict = !!(conflict && conflict.hasConflict);
      const conflictTip = hasConflict ? conflict.tooltip || '' : '';
      const groupTitle = groupHeaders.get(row.id) || '';
      const projectMeta =
        viewMode === 'assignee'
          ? `<div class="gantt-project-meta" data-testid="gantt-project-meta">案 ${escapeHtml(row.projectId || '')}${row.projectName ? `｜${escapeHtml(row.projectName)}` : ''}</div>`
          : '';
      const predId = Array.isArray(row.predecessorIds) && row.predecessorIds[0] ? row.predecessorIds[0] : '';
      const predOptions = model.rows
        .filter((r) => r.id !== row.id && viewMode === 'project')
        .map((r) => {
          const label = r.trade || r.name || r.id;
          const sel = r.id === predId ? 'selected' : '';
          return `<option value="${escapeHtml(r.id)}" ${sel}>${escapeHtml(label)}</option>`;
        })
        .join('');
      const predBlock =
        viewMode === 'project'
          ? `<label class="gantt-pred-label">前置
            <select class="gantt-pred-select" data-testid="gantt-pred-select" data-gantt-pred-for="${escapeHtml(row.id)}" aria-label="前置任務" ${canEditDates ? '' : 'disabled'}>
              <option value="">（無）</option>
              ${predOptions}
            </select>
          </label>`
          : `<div class="gantt-assignee-tag" data-testid="gantt-assignee-tag">${escapeHtml(row.assignee || '')}</div>`;
      const statusBtn = canEditDates
        ? `<button type="button" class="gantt-status-badge ${badgeClass}" data-status-badge data-gantt-status-cycle data-testid="gantt-status-badge" title="點一下切換狀態" aria-label="狀態：${escapeHtml(status)}，點一下切換">${escapeHtml(status)}</button>`
        : `<span class="gantt-status-badge ${badgeClass}" data-status-badge data-testid="gantt-status-badge" title="只讀">${escapeHtml(status)}</span>`;
      return `
      <div class="gantt-side-row ${hasConflict ? 'is-conflict' : ''}" data-row-id="${row.id}" data-status="${escapeHtml(status)}" data-testid="${hasConflict ? 'gantt-conflict-row' : 'gantt-side-row'}" ${hasConflict ? `title="${escapeHtml(conflictTip)}" data-conflict-tip="${escapeHtml(conflictTip)}"` : ''}>
        <div class="gantt-side-primary">
          ${groupTitle ? `<div class="gantt-assignee-group" data-testid="gantt-assignee-group">${escapeHtml(groupTitle)}</div>` : ''}
          <div class="trade-name">${escapeHtml(row.trade || row.name || '（未命名）')}${hasConflict ? '<span class="gantt-conflict-dot" aria-hidden="true">⚠</span>' : ''}</div>
          ${projectMeta}
          <div class="days-meta">${info.calendarDays ?? '—'} 天／工作天 ${info.workDays ?? '—'}</div>
          <div class="gantt-side-meta-row">
            <span class="gantt-date-range" data-testid="gantt-date-range" title="預排 ${escapeHtml(row.plannedStart || '')}～${escapeHtml(row.plannedEnd || '')}">${escapeHtml(dateRange)}</span>
            ${statusBtn}
          </div>
          ${predBlock}
          ${hasConflict ? `<div class="gantt-conflict-tip" data-testid="gantt-conflict-tip">${escapeHtml(conflictTip)}</div>` : ''}
        </div>
      </div>`;
    })
    .join('');

  const barRows = model.rows
    .map((row) => {
      const conflict = conflictMap.get(row.id);
      const hasConflict = !!(conflict && conflict.hasConflict);
      const conflictTip = hasConflict ? conflict.tooltip || '' : '';
      const bg = dates
        .map((d) => {
          const dow = dayOfWeek(d);
          const isWeekend = dow === 0 || dow === 6;
          const hol = !!(model.holidays && model.holidays.has(d));
          return `<span class="${isWeekend ? 'is-weekend' : ''} ${dow === 0 ? 'is-sunday' : ''} ${hol ? 'is-holiday' : ''}"></span>`;
        })
        .join('');

      const status = row.status || '未完成';
      const barTone = statusBarClass(status);
      const days =
        row.plannedStart && row.plannedEnd
          ? calendarDaysInclusive(row.plannedStart, row.plannedEnd) || 1
          : 0;
      const shortName = shortTradeLabel(row.trade || row.name || '');
      const barLabel = days > 0 ? (days >= 3 ? `${days}天` : shortName || `${days}天`) : '';
      const handles = canEditDates
        ? `<span class="gantt-handle left" data-handle="left"></span>
            <span class="gantt-handle right" data-handle="right"></span>`
        : '';
      const barExtraClass = [
        hasConflict ? 'is-conflict' : '',
        canEditDates ? '' : 'is-readonly',
      ]
        .filter(Boolean)
        .join(' ');
      const barTitle = hasConflict
        ? conflictTip
        : `${row.name || row.trade || ''} ${row.plannedStart || ''}～${row.plannedEnd || ''}`;

      let planned = '';
      if (row.plannedStart && row.plannedEnd && dateIndex.has(row.plannedStart)) {
        const i0 = dateIndex.get(row.plannedStart);
        const len = days || 1;
        const left = i0 * dayW;
        const width = Math.max(dayW, len * dayW - 2);
        planned = `
          <div class="gantt-bar-planned ${barTone} ${barExtraClass}" data-row-id="${row.id}" data-testid="gantt-bar" data-status="${escapeHtml(status)}" ${hasConflict ? 'data-conflict="1"' : ''}
               style="left:${left}px;width:${width}px"
               title="${escapeHtml(barTitle)}">
            <span class="gantt-bar-label">${escapeHtml(barLabel)}</span>
            ${handles}
          </div>`;
      } else if (row.plannedStart && row.plannedEnd) {
        const i0 = Math.max(0, dates.findIndex((d) => d >= row.plannedStart));
        const len = days || 1;
        planned = `
          <div class="gantt-bar-planned ${barTone} ${barExtraClass}" data-row-id="${row.id}" data-testid="gantt-bar" data-status="${escapeHtml(status)}" ${hasConflict ? 'data-conflict="1"' : ''}
               style="left:${i0 * dayW}px;width:${Math.max(dayW, len * dayW - 2)}px"
               title="${escapeHtml(barTitle)}">
            <span class="gantt-bar-label">${escapeHtml(barLabel)}</span>
            ${handles}
          </div>`;
      }

      let actual = '';
      if (row.actualStart && row.actualEnd && dateIndex.has(row.actualStart)) {
        const i0 = dateIndex.get(row.actualStart);
        const len = calendarDaysInclusive(row.actualStart, row.actualEnd) || 1;
        actual = `<div class="gantt-bar-actual" style="left:${i0 * dayW}px;width:${Math.max(dayW, len * dayW - 2)}px"></div>`;
      } else if (row.actualStart && !row.actualEnd && dateIndex.has(row.actualStart)) {
        const i0 = dateIndex.get(row.actualStart);
        actual = `<div class="gantt-bar-actual" style="left:${i0 * dayW}px;width:${dayW}px;opacity:0.5" title="實排進行中"></div>`;
      }

      return `<div class="gantt-row ${hasConflict ? 'is-conflict' : ''}" data-row-id="${row.id}" ${hasConflict ? `title="${escapeHtml(conflictTip)}"` : ''}>
        <div class="gantt-row-bg">${bg}</div>
        ${planned}${actual}
      </div>`;
    })
    .join('');

  const todayLine =
    todayIdx >= 0
      ? `<div class="gantt-today-line" style="left:${todayIdx * dayW + dayW / 2}px" data-testid="gantt-today-line">
          <span class="gantt-today-marker" aria-hidden="true"></span>
          <span class="gantt-today-label">今天</span>
        </div>`
      : '';

  const warn = model.projectEndWarning
    ? `<span class="gantt-status-msg is-error">${escapeHtml(model.projectEndWarning)}</span>`
    : '';

  const freePressed = cascadeMode === 'none' ? 'true' : 'false';
  const cascadePressed = cascadeMode !== 'none' ? 'true' : 'false';
  const avoidOn = !!model.avoidHolidays;
  const depSvg =
    viewMode === 'project'
      ? buildDependencySvg(model.rows, model.dependencyEdges || [], dateIndex, dayW)
      : `<svg class="gantt-dep-svg" data-testid="gantt-dep-svg" aria-hidden="true"></svg>`;
  const sidebarHead = viewMode === 'assignee' ? '師傅／案件／日期' : '工種／日期／前置';

  root.innerHTML = `
    <div class="gantt-root ${viewMode === 'assignee' ? 'is-assignee-view' : ''}" data-testid="gantt-root" data-view-mode="${viewMode}">
      <div class="gantt-toolbar">
        <div class="gantt-toolbar-group" role="group" aria-label="縮放">
          <button type="button" data-gantt-action="zoom-day">日</button>
          <button type="button" data-gantt-action="zoom-week">週</button>
          <button type="button" data-gantt-action="zoom-month">月</button>
          <button type="button" data-gantt-action="scroll-today">今天</button>
        </div>
        <div class="gantt-mode-toggle" role="group" aria-label="檢視方式" data-testid="gantt-view-toggle">
          <button type="button" class="gantt-mode-seg ${viewMode === 'project' ? 'is-active' : ''}"
                  data-gantt-action="view-mode" data-value="project" data-testid="gantt-view-project"
                  aria-pressed="${viewMode === 'project' ? 'true' : 'false'}">本案件</button>
          <button type="button" class="gantt-mode-seg ${viewMode === 'assignee' ? 'is-active' : ''}"
                  data-gantt-action="view-mode" data-value="assignee" data-testid="gantt-view-assignee"
                  aria-pressed="${viewMode === 'assignee' ? 'true' : 'false'}">依師傅看全部案件</button>
        </div>
        ${
          viewMode === 'project'
            ? `<div class="gantt-mode-toggle" role="group" aria-label="連動後續任務" data-testid="gantt-cascade-toggle">
          <button type="button" class="gantt-mode-seg ${cascadeMode !== 'none' ? 'is-active' : ''}"
                  data-gantt-action="cascade-mode" data-value="cascade" data-testid="gantt-dep-cascade-on"
                  aria-pressed="${cascadePressed}">連動後續任務</button>
          <button type="button" class="gantt-mode-seg ${cascadeMode === 'none' ? 'is-active' : ''}"
                  data-gantt-action="cascade-mode" data-value="none" data-testid="gantt-dep-cascade-off"
                  aria-pressed="${freePressed}">不連動</button>
        </div>
        <div class="gantt-mode-toggle" role="group" aria-label="避開假日（不強制）" data-testid="gantt-avoid-holidays-toggle">
          <button type="button" class="gantt-mode-seg ${avoidOn ? 'is-active' : ''}"
                  data-gantt-action="avoid-holidays" data-value="on" data-testid="gantt-avoid-holidays-on"
                  aria-pressed="${avoidOn ? 'true' : 'false'}" title="套用時把落在假日／週日的日期往後推；不強制">避開假日</button>
          <button type="button" class="gantt-mode-seg ${!avoidOn ? 'is-active' : ''}"
                  data-gantt-action="avoid-holidays" data-value="off" data-testid="gantt-avoid-holidays-off"
                  aria-pressed="${!avoidOn ? 'true' : 'false'}">不避開</button>
        </div>
        <div class="gantt-toolbar-group" role="group" aria-label="復原重做">
          <button type="button" data-gantt-action="undo" data-testid="gantt-undo" ${model.canUndo ? '' : 'disabled'} title="Ctrl/Cmd+Z">復原</button>
          <button type="button" data-gantt-action="redo" data-testid="gantt-redo" ${model.canRedo ? '' : 'disabled'} title="Ctrl/Cmd+Shift+Z 或 Ctrl+Y">重做</button>
        </div>
        <button type="button" data-gantt-action="add-missing" ${model.canTemplate ? '' : 'disabled'}>加入缺少的工種</button>
        <button type="button" data-gantt-action="client-export-open" data-testid="gantt-client-export" title="匯出不含師傅／成本／內部備註的進度表">匯出客人版</button>
        <button type="button" data-gantt-action="save" data-testid="gantt-save" ${model.canSave ? '' : 'disabled'}>儲存</button>`
            : `<span class="gantt-readonly-badge" data-testid="gantt-readonly-badge">只讀：此模式不可改日期</span>`
        }
        ${warn}
        <span class="gantt-status-msg ${model.statusKind === 'error' ? 'is-error' : ''} ${model.statusKind === 'ok' ? 'is-ok' : ''}" data-testid="gantt-status">${escapeHtml(model.statusText || '')}</span>
      </div>
      <div class="gantt-body">
        <div class="gantt-sidebar">
          <div class="gantt-sidebar-head">
            <span>${sidebarHead}</span>
          </div>
          <div class="gantt-sidebar-pad" aria-hidden="true"></div>
          ${sideRows}
        </div>
        <div class="gantt-main-col">
          <div class="gantt-hscroll" data-testid="gantt-hscroll" hidden>
            <button type="button" class="gantt-hscroll-btn" data-gantt-hscroll="left" aria-label="時間軸向左捲">◀</button>
            <input type="range" class="gantt-hscroll-range" data-gantt-hscroll="range" min="0" max="100" value="0" aria-label="時間軸水平捲動" />
            <button type="button" class="gantt-hscroll-btn" data-gantt-hscroll="right" aria-label="時間軸向右捲">▶</button>
          </div>
          <div class="gantt-main" data-testid="gantt-main">
            <div class="gantt-timeline-header" style="width:${totalW}px">
              <div class="gantt-months">${monthsHtml}</div>
              <div class="gantt-days">${daysHtml}</div>
            </div>
            <div class="gantt-rows" style="width:${totalW}px;position:relative">
              ${barRows}
              ${todayLine}
              ${depSvg}
            </div>
          </div>
        </div>
      </div>
      ${renderMaterialReminderPanel(model.materialReminders || [], viewMode)}
      <div class="gantt-preview-host" data-testid="gantt-preview-host"></div>
      ${renderClientExportOverlay(model.clientExportOpen ? model.clientExport : null)}
    </div>`;

  bindRootActions(root, handlers);
  if (canEditDates) {
    bindStatusCycle(root, handlers);
    bindPredecessorSelects(root, handlers);
  }
  bindHorizontalScroll(root);
  bindVerticalScrollSync(root);
  bindRowAlignmentSync(root);
  scheduleVerticalAlignmentSync(root);
  // 列高對齊後再重算依賴連線 Y
  requestAnimationFrame(() => {
    redrawDependencyLinks(root, model.dependencyEdges || []);
  });

  if (handlers.onAfterRender) handlers.onAfterRender(root);
}

/**
 * 客人版乾淨進度表預覽（列印／存圖／分享；不上傳、不自動發送）。
 * @param {object|null|undefined} payload
 */
function renderClientExportOverlay(payload) {
  if (!payload) return '';
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const body = rows.length
    ? rows
        .map((r) => {
          const range =
            r.plannedStart && r.plannedEnd
              ? `${escapeHtml(r.plannedStart)}～${escapeHtml(r.plannedEnd)}`
              : '（未排）';
          const days = r.calendarDays != null ? String(r.calendarDays) : '—';
          return `<tr data-testid="gantt-client-export-row">
            <td>${escapeHtml(r.phase || '未分類')}</td>
            <td>${escapeHtml(r.trade || '—')}</td>
            <td>${escapeHtml(r.name || '—')}</td>
            <td>${range}</td>
            <td>${escapeHtml(r.status || '未完成')}</td>
            <td>${escapeHtml(days)}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="6">尚無排程可匯出</td></tr>`;

  return `
    <div class="gantt-client-export-overlay" data-testid="gantt-client-export-overlay" role="dialog" aria-modal="true" aria-label="客人版施工進度表">
      <div class="gantt-client-export-panel" data-testid="gantt-client-export-panel">
        <div class="gantt-client-export-head">
          <div>
            <strong data-testid="gantt-client-export-title">${escapeHtml(payload.title || '施工進度表（客人版）')}</strong>
            <p class="gantt-client-export-meta">
              ${
                payload.projectName || payload.projectId
                  ? `案件：${escapeHtml(payload.projectName || '')}${payload.projectId ? `（${escapeHtml(payload.projectId)}）` : ''}　`
                  : ''
              }
              ${payload.exportedAt ? `匯出日：${escapeHtml(payload.exportedAt)}` : ''}
            </p>
            <p class="gantt-client-export-hint">${escapeHtml(payload.notice || '本表不含師傅／工班、成本與內部備註；僅供列印／存圖／分享，不會自動上傳或發送。')}</p>
          </div>
          <button type="button" class="gantt-client-export-close" data-gantt-action="client-export-close" data-testid="gantt-client-export-close" aria-label="關閉">關閉</button>
        </div>
        <div class="gantt-client-export-table-wrap">
          <table class="gantt-client-export-table" data-testid="gantt-client-export-table">
            <thead>
              <tr><th>階段</th><th>工種</th><th>項目</th><th>預排</th><th>狀態</th><th>天數</th></tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        <div class="gantt-client-export-actions" role="group" aria-label="客人版匯出動作">
          <button type="button" data-gantt-action="client-export-print" data-testid="gantt-client-export-print">列印</button>
          <button type="button" data-gantt-action="client-export-image" data-testid="gantt-client-export-image">存圖</button>
          <button type="button" data-gantt-action="client-export-share" data-testid="gantt-client-export-share">分享</button>
        </div>
      </div>
    </div>`;
}

/**
 * 叫料／進場前提醒：唯讀清單＋複製草稿（不發 LINE、不寫入）。
 * @param {object[]} items
 * @param {'project'|'assignee'} viewMode
 */
function renderMaterialReminderPanel(items, viewMode) {
  if (viewMode !== 'project') return '';
  const rows = Array.isArray(items) ? items : [];
  const body = rows.length
    ? `<ul class="gantt-reminder-list" data-testid="gantt-reminder-list">
        ${rows
          .map((it) => {
            const shift = it.shiftedForNonWorkingDay
              ? `<span class="gantt-reminder-shift" title="理想日 ${escapeHtml(it.idealDate)} 適逢假日／週日，已往前調">（已避開假日／週日）</span>`
              : '';
            return `<li class="gantt-reminder-item" data-testid="gantt-reminder-item" data-reminder-id="${escapeHtml(it.id)}">
              <div class="gantt-reminder-main">
                <strong>${escapeHtml(it.remindDate)}</strong>
                <span class="gantt-reminder-kind">${escapeHtml(it.kindLabel)}</span>
                <span class="gantt-reminder-role">提醒${escapeHtml(it.roleLabel)}</span>
                <span class="gantt-reminder-entry">進場 ${escapeHtml(formatMd(it.entryDate))}</span>
                ${shift}
              </div>
              <div class="gantt-reminder-meta">${escapeHtml(it.trade || '')}${it.taskName ? `／${escapeHtml(it.taskName)}` : ''}${it.assignee ? `｜${escapeHtml(it.assignee)}` : ''}</div>
              <button type="button" class="gantt-reminder-copy" data-gantt-action="copy-reminder-draft" data-value="${escapeHtml(it.id)}" data-testid="gantt-reminder-copy">複製草稿</button>
            </li>`;
          })
          .join('')}
      </ul>`
    : `<p class="gantt-reminder-empty" data-testid="gantt-reminder-empty">目前沒有木作叫料／系統櫃／盧師傅組裝的進場日可算提醒。</p>`;

  return `
    <section class="gantt-reminder-panel" data-testid="gantt-reminder-panel" aria-label="叫料與進場前提醒">
      <div class="gantt-reminder-head">
        <div>
          <strong>叫料／進場前提醒</strong>
          <p class="gantt-reminder-hint">依進場日自動計算：設計師前 5 天、工務前 2–3 天（基準 3 天）。適逢週日／國定假日會往前調到工作日（週六算上班）。只讀、不自動發 LINE、不寫入。</p>
        </div>
        <button type="button" data-gantt-action="copy-reminder-draft" data-value="__all__" data-testid="gantt-reminder-copy-all" ${rows.length ? '' : 'disabled'}>複製全部草稿</button>
      </div>
      ${body}
    </section>`;
}

function toLookup(src) {
  if (!src) return new Map();
  if (src instanceof Map) return src;
  return new Map(Object.entries(src));
}

/**
 * @param {HTMLElement} host
 * @param {object|null} preview
 * @param {object} handlers
 * @param {{ cascadeMode?: string, avoidHolidays?: boolean }} [opts]
 */
export function renderPreviewPanel(host, preview, handlers = {}, opts = {}) {
  if (!host) return;
  if (!preview) {
    host.innerHTML = '';
    return;
  }
  const freeMode = (opts.cascadeMode || 'none') === 'none';
  const avoid = !!opts.avoidHolidays;
  const changes = (preview.changes || [])
    .map((c) => {
      const label = c.kind === 'dragged' ? '本次拖拉' : '連動後續';
      return `<li>${label}：${formatShortRange(c.before.plannedStart, c.before.plannedEnd)} → <strong>${formatShortRange(c.after.plannedStart, c.after.plannedEnd)}</strong></li>`;
    })
    .join('');

  host.innerHTML = `
    <div class="gantt-preview-panel" data-testid="gantt-preview">
      <div class="gantt-preview-head">
        <strong>放開後預覽</strong>
        <div class="gantt-nudge" role="group" aria-label="微調天數">
          <button type="button" data-gantt-action="preview-nudge" data-value="-1" data-testid="gantt-nudge-minus">−1天</button>
          <button type="button" data-gantt-action="preview-nudge" data-value="1" data-testid="gantt-nudge-plus">+1天</button>
        </div>
      </div>
      <ul>${changes || '<li>（無變更）</li>'}</ul>
      ${freeMode ? '<p class="gantt-preview-hint">不連動：只改這一條；有設前置連線仍會顯示，但不會自動順延。</p>' : '<p class="gantt-preview-hint">連動後續任務：有設前置的後續會一併順延（算一步復原）。</p>'}
      ${avoid ? '<p class="gantt-preview-hint" data-testid="gantt-avoid-hint">已開避開假日（不強制）：落在假日／週日的起迄會往後推。</p>' : ''}
      <div class="gantt-preview-actions">
        <button type="button" data-gantt-action="preview-apply">套用</button>
        <button type="button" data-gantt-action="preview-cancel">取消</button>
      </div>
    </div>`;
  bindRootActions(host, handlers);
}

function bindRootActions(root, handlers) {
  root.querySelectorAll('[data-gantt-action]').forEach((el) => {
    const action = el.getAttribute('data-gantt-action');
    if (el.tagName === 'SELECT') {
      el.addEventListener('change', () => handlers.onAction?.(action, el.value));
    } else {
      el.addEventListener('click', () => {
        const value = el.getAttribute('data-value');
        handlers.onAction?.(action, value != null ? value : undefined);
      });
    }
  });
}

function bindStatusCycle(root, handlers) {
  root.querySelectorAll('[data-gantt-status-cycle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const row = btn.closest('.gantt-side-row');
      const id = row?.getAttribute('data-row-id');
      if (!id) return;
      const cur = (btn.textContent || '').trim();
      const idx = STATUS_CYCLE.indexOf(cur);
      const next = STATUS_CYCLE[(idx < 0 ? 0 : idx + 1) % STATUS_CYCLE.length];
      handlers.onFieldChange?.(id, 'status', next);
    });
  });
}

function bindPredecessorSelects(root, handlers) {
  root.querySelectorAll('[data-gantt-pred-for]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const rowId = sel.getAttribute('data-gantt-pred-for');
      if (!rowId) return;
      handlers.onFieldChange?.(rowId, 'predecessorId', sel.value || '');
    });
  });
}

/**
 * 初繪：用日期索引估 X；Y 先用列序，之後 redrawDependencyLinks 校正。
 */
function buildDependencySvg(rows, edges, dateIndex, dayW) {
  if (!edges?.length) {
    return `<svg class="gantt-dep-svg" data-testid="gantt-dep-svg" aria-hidden="true"></svg>`;
  }
  const rowIndex = new Map(rows.map((r, i) => [r.id, i]));
  const ROW_H = 56; // 初估；對齊後會重算
  const paths = edges
    .map((e) => {
      const from = rows.find((r) => r.id === e.fromId);
      const to = rows.find((r) => r.id === e.toId);
      if (!from?.plannedEnd || !to?.plannedStart) return '';
      if (!dateIndex.has(from.plannedEnd) || !dateIndex.has(to.plannedStart)) return '';
      const x1 = dateIndex.get(from.plannedEnd) * dayW + dayW;
      const x2 = dateIndex.get(to.plannedStart) * dayW;
      const y1 = (rowIndex.get(e.fromId) ?? 0) * ROW_H + ROW_H / 2;
      const y2 = (rowIndex.get(e.toId) ?? 0) * ROW_H + ROW_H / 2;
      const mid = (x1 + x2) / 2;
      const d = `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
      return `<path class="gantt-dep-path" data-from="${escapeHtml(e.fromId)}" data-to="${escapeHtml(e.toId)}" d="${d}" marker-end="url(#gantt-dep-arrow)" />`;
    })
    .filter(Boolean)
    .join('');

  return `
    <svg class="gantt-dep-svg" data-testid="gantt-dep-svg" aria-hidden="true">
      <defs>
        <marker id="gantt-dep-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#0f766e"></path>
        </marker>
      </defs>
      ${paths}
    </svg>`;
}

function redrawDependencyLinks(root, edges) {
  const svg = root.querySelector('.gantt-dep-svg');
  const rowsEl = root.querySelector('.gantt-rows');
  if (!svg || !rowsEl || !edges?.length) return;
  const rowEls = [...rowsEl.querySelectorAll('.gantt-row')];
  const rowsBox = rowsEl.getBoundingClientRect();
  const esc =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape
      : (s) => String(s).replace(/["\\]/g, '\\$&');
  edges.forEach((e) => {
    const path = svg.querySelector(`path[data-from="${esc(e.fromId)}"][data-to="${esc(e.toId)}"]`);
    const fromBar = rowsEl.querySelector(`.gantt-bar-planned[data-row-id="${esc(e.fromId)}"]`);
    const toBar = rowsEl.querySelector(`.gantt-bar-planned[data-row-id="${esc(e.toId)}"]`);
    const fromRow = rowEls.find((r) => r.getAttribute('data-row-id') === e.fromId);
    const toRow = rowEls.find((r) => r.getAttribute('data-row-id') === e.toId);
    if (!path || !fromBar || !toBar || !fromRow || !toRow) return;
    const fb = fromBar.getBoundingClientRect();
    const tb = toBar.getBoundingClientRect();
    const fr = fromRow.getBoundingClientRect();
    const tr = toRow.getBoundingClientRect();
    const x1 = fb.right - rowsBox.left;
    const x2 = tb.left - rowsBox.left;
    const y1 = fr.top + fr.height / 2 - rowsBox.top + rowsEl.scrollTop;
    const y2 = tr.top + tr.height / 2 - rowsBox.top + rowsEl.scrollTop;
    const mid = (x1 + x2) / 2;
    path.setAttribute('d', `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`);
  });
  svg.setAttribute('width', String(rowsEl.scrollWidth || rowsEl.clientWidth));
  svg.setAttribute('height', String(rowsEl.scrollHeight || rowsEl.clientHeight));
}

/**
 * 左右列垂直對齊（第五輪）：左欄工種列 → 右側色條列高度；墊片對齊表頭；誤差目標 ≤1px。
 * @param {HTMLElement} root
 * @returns {{ ok: boolean, maxTopDiff: number, maxHeightDiff: number, rowCount: number }}
 */
export function syncVerticalAlignment(root) {
  const scope = root?.querySelector?.('.gantt-root') || root;
  if (!scope) {
    return { ok: false, maxTopDiff: Infinity, maxHeightDiff: Infinity, rowCount: 0 };
  }

  const bar = scope.querySelector('[data-testid="gantt-hscroll"]');
  const pad = scope.querySelector('.gantt-sidebar-pad');
  const head = scope.querySelector('.gantt-sidebar-head');
  const timeline = scope.querySelector('.gantt-timeline-header');
  const sides = [...scope.querySelectorAll('.gantt-side-row')];
  const gantts = [...scope.querySelectorAll('.gantt-row')];

  // 1) 粗對齊：滑桿＋時間表頭 vs 左表頭＋墊片
  if (pad && head) {
    const hscrollH = bar && !bar.hidden ? bar.offsetHeight : 0;
    const timelineH = timeline ? timeline.offsetHeight : 0;
    const target = hscrollH + timelineH;
    pad.style.height = `${Math.max(0, Math.round(target - head.offsetHeight))}px`;
  }

  // 2) 每列高度：右側跟左側實際高度（含換行／狀態膠囊撐高；保留次像素）
  sides.forEach((side, i) => {
    const gantt = gantts[i];
    if (!gantt) return;
    const h = Math.max(1, side.getBoundingClientRect().height || side.offsetHeight || 0);
    gantt.style.height = `${h}px`;
    gantt.style.minHeight = `${h}px`;
  });

  // 3) 微調墊片：讓第一列 top 對齊（消掉次像素／捲軸差）
  if (pad && sides[0] && gantts[0]) {
    const st = sides[0].getBoundingClientRect().top;
    const gt = gantts[0].getBoundingClientRect().top;
    const delta = gt - st;
    if (Math.abs(delta) > 0.05) {
      pad.style.height = `${Math.max(0, pad.offsetHeight + delta)}px`;
    }
  }

  let maxTopDiff = 0;
  let maxHeightDiff = 0;
  const n = Math.min(sides.length, gantts.length);
  for (let i = 0; i < n; i++) {
    const sr = sides[i].getBoundingClientRect();
    const gr = gantts[i].getBoundingClientRect();
    maxTopDiff = Math.max(maxTopDiff, Math.abs(sr.top - gr.top));
    maxHeightDiff = Math.max(maxHeightDiff, Math.abs(sr.height - gr.height));
  }

  // 表頭底緣（左：墊片底；右：時間表頭底）也納入
  if (pad && timeline) {
    const headerDiff = Math.abs(pad.getBoundingClientRect().bottom - timeline.getBoundingClientRect().bottom);
    maxTopDiff = Math.max(maxTopDiff, headerDiff);
  }

  return {
    ok: n > 0 && maxTopDiff <= 1 && maxHeightDiff <= 1,
    maxTopDiff,
    maxHeightDiff,
    rowCount: n,
  };
}

export function scheduleVerticalAlignmentSync(root) {
  const scope = root?.querySelector?.('.gantt-root') || root;
  if (!scope) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      syncVerticalAlignment(scope);
    });
  });
}

function bindRowAlignmentSync(root) {
  const scope = root.querySelector('.gantt-root') || root;
  const sidebar = scope.querySelector('.gantt-sidebar');
  if (!sidebar || typeof ResizeObserver === 'undefined') return;
  let scheduled = false;
  let syncing = false;
  const ro = new ResizeObserver(() => {
    if (syncing || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      syncing = true;
      syncVerticalAlignment(scope);
      syncing = false;
    });
  });
  // 只盯工種列本體，避免改墊片高度時自我觸發迴圈
  sidebar.querySelectorAll('.gantt-side-row').forEach((row) => ro.observe(row));
  const head = scope.querySelector('.gantt-sidebar-head');
  const hscroll = scope.querySelector('[data-testid="gantt-hscroll"]');
  const timeline = scope.querySelector('.gantt-timeline-header');
  if (head) ro.observe(head);
  if (hscroll) ro.observe(hscroll);
  if (timeline) ro.observe(timeline);
}

function bindVerticalScrollSync(root) {
  const scope = root.querySelector('.gantt-root') || root;
  const sidebar = scope.querySelector('.gantt-sidebar');
  const main = scope.querySelector('.gantt-main');
  if (!sidebar || !main) return;
  let lock = false;
  main.addEventListener('scroll', () => {
    if (lock) return;
    lock = true;
    if (sidebar.scrollTop !== main.scrollTop) sidebar.scrollTop = main.scrollTop;
    lock = false;
  });
  sidebar.addEventListener('scroll', () => {
    if (lock) return;
    lock = true;
    if (main.scrollTop !== sidebar.scrollTop) main.scrollTop = sidebar.scrollTop;
    lock = false;
  });
}

function bindHorizontalScroll(root) {
  const main = root.querySelector('.gantt-main');
  const bar = root.querySelector('[data-testid="gantt-hscroll"]');
  const range = root.querySelector('[data-gantt-hscroll="range"]');
  const btnLeft = root.querySelector('[data-gantt-hscroll="left"]');
  const btnRight = root.querySelector('[data-gantt-hscroll="right"]');
  if (!main || !bar || !range) return;

  let syncing = false;

  function maxScroll() {
    return Math.max(0, main.scrollWidth - main.clientWidth);
  }

  function refreshBar() {
    const max = maxScroll();
    const show = max > 4;
    bar.hidden = !show;
    syncVerticalAlignment(root);
    if (!show) return;
    range.max = String(max);
    range.step = String(Math.max(1, Math.round(max / 100)));
    if (!syncing) {
      range.value = String(Math.min(max, main.scrollLeft));
    }
  }

  function setScrollFromRange() {
    syncing = true;
    main.scrollLeft = Number(range.value);
    syncing = false;
  }

  main.addEventListener('scroll', () => {
    if (syncing) return;
    // 水平捲時只更新滑桿，垂直對齊交給 bindVerticalScrollSync
    const max = maxScroll();
    const show = max > 4;
    bar.hidden = !show;
    if (show && !syncing) {
      range.max = String(max);
      range.value = String(Math.min(max, main.scrollLeft));
    }
  });

  range.addEventListener('input', setScrollFromRange);

  const stepPx = () => Math.max(40, Math.round(main.clientWidth * 0.35));
  btnLeft?.addEventListener('click', () => {
    main.scrollLeft = Math.max(0, main.scrollLeft - stepPx());
    refreshBar();
  });
  btnRight?.addEventListener('click', () => {
    const max = maxScroll();
    main.scrollLeft = Math.min(max, main.scrollLeft + stepPx());
    refreshBar();
  });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => refreshBar());
    ro.observe(main);
    const rows = main.querySelector('.gantt-rows');
    if (rows) ro.observe(rows);
  }

  requestAnimationFrame(() => refreshBar());
}

export function scrollMainToToday(root) {
  const main = root.querySelector('.gantt-main');
  const line = root.querySelector('.gantt-today-line');
  if (!main || !line) return;
  const left = line.offsetLeft - main.clientWidth / 3;
  main.scrollLeft = Math.max(0, left);
  const range = root.querySelector('[data-gantt-hscroll="range"]');
  const bar = root.querySelector('[data-testid="gantt-hscroll"]');
  if (range && bar && !bar.hidden) {
    range.value = String(main.scrollLeft);
  }
}

/** @param {string|null|undefined} start @param {string|null|undefined} end */
export function formatShortRange(start, end) {
  if (!start || !end) return '—';
  return `${formatMd(start)}–${formatMd(end)}`;
}

/** @param {string|null|undefined} dateStr */
function formatMd(dateStr) {
  if (!dateStr || dateStr.length < 10) return '—';
  return `${Number(dateStr.slice(5, 7))}/${Number(dateStr.slice(8))}`;
}

function formatMonthLabel(ym) {
  if (!ym || ym.length < 7) return ym || '';
  const y = ym.slice(0, 4);
  const m = Number(ym.slice(5, 7));
  return `${y}年${m}月`;
}

function statusBadgeClass(status) {
  if (status === '施工中') return 'is-doing';
  if (status === '已完成') return 'is-done';
  return 'is-todo';
}

function statusBarClass(status) {
  if (status === '施工中') return 'tone-doing';
  if (status === '已完成') return 'tone-done';
  return 'tone-todo';
}

function shortTradeLabel(name) {
  const s = String(name || '').replace(/工程$/, '').trim();
  if (!s) return '';
  return s.length <= 3 ? s : s.slice(0, 2);
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
