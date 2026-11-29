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
  isNonWorkingDay,
} from '../gantt-engine/src/index.js';

/**
 * @param {HTMLElement} root
 * @param {{
 *   rows: import('../gantt-engine/src/scheduleModel.js').GanttRow[],
 *   range: { start: string, end: string },
 *   holidays: Set<string>,
 *   zoom: 'day'|'week'|'month',
 *   statusText?: string,
 *   statusKind?: 'ok'|'error'|'',
 *   loadFailed?: boolean,
 *   empty?: boolean,
 *   canSave?: boolean,
 *   canTemplate?: boolean,
 *   canUndo?: boolean,
 *   projectEndWarning?: string|null,
 * }} model
 * @param {object} handlers
 */
export function renderGanttView(root, model, handlers = {}) {
  const dayW = dayWidthForZoom(model.zoom || 'day');
  root.style.setProperty('--gantt-day-w', `${dayW}px`);

  if (model.loadFailed) {
    root.innerHTML = `
      <div class="gantt-load-error" data-testid="gantt-load-error">
        <p><strong>讀取失敗，不是沒有排程</strong></p>
        <p>請檢查網路或稍後再試。此時不能存檔、也不能套範本，以免蓋掉原排程。</p>
        <button type="button" data-gantt-action="retry">重試</button>
      </div>`;
    bindRootActions(root, handlers);
    return;
  }

  if (model.empty) {
    root.innerHTML = `
      <div class="gantt-empty" data-testid="gantt-empty">
        <p>這一案還沒有排程</p>
        <button type="button" data-gantt-action="template-new" ${model.canTemplate ? '' : 'disabled'}>套用新屋案範本</button>
        <button type="button" data-gantt-action="template-old" ${model.canTemplate ? '' : 'disabled'}>套用舊屋案範本</button>
      </div>`;
    bindRootActions(root, handlers);
    return;
  }

  const dates = eachDateInclusive(model.range.start, model.range.end);
  const today = todayStr();
  const todayIdx = dates.indexOf(today);

  let monthsHtml = '';
  let daysHtml = '';
  let curMonth = '';
  let monthCount = 0;
  dates.forEach((d, i) => {
    const m = d.slice(0, 7);
    if (m !== curMonth) {
      if (monthCount) {
        monthsHtml += `<div class="gantt-month" style="width:${monthCount * dayW}px">${curMonth}</div>`;
      }
      curMonth = m;
      monthCount = 0;
    }
    monthCount += 1;
    const weekend = dayOfWeek(d) === 0 || dayOfWeek(d) === 6;
    const holiday = isNonWorkingDay(d, model.holidays) && dayOfWeek(d) !== 0;
    const cls = [
      weekend ? 'is-weekend' : '',
      model.holidays.has(d) ? 'is-holiday' : '',
      holiday && !weekend ? 'is-holiday' : '',
    ]
      .filter(Boolean)
      .join(' ');
    daysHtml += `<div class="gantt-day ${cls}" style="width:${dayW}px">${Number(d.slice(8))}</div>`;
    if (i === dates.length - 1 && monthCount) {
      monthsHtml += `<div class="gantt-month" style="width:${monthCount * dayW}px">${curMonth}</div>`;
    }
  });

  const totalW = dates.length * dayW;
  const dateIndex = new Map(dates.map((d, i) => [d, i]));

  const sideRows = model.rows
    .map((row) => {
      const info = rowDurationInfo(row, model.holidays);
      const status = row.status || '未完成';
      const badgeClass =
        status === '施工中' ? 'is-doing' : status === '已完成' ? 'is-done' : '';
      return `
      <div class="gantt-side-row" data-row-id="${row.id}">
        <div class="gantt-side-primary">
          <div class="trade-name">${escapeHtml(row.trade || row.name || '（未命名）')}</div>
          <div class="days-meta">${info.calendarDays ?? '—'} 天／工作天 ${info.workDays ?? '—'}</div>
          <div class="gantt-side-actions">
            <span class="gantt-status-badge ${badgeClass}" data-status-badge>${escapeHtml(status)}</span>
            <button type="button" class="gantt-side-expand" data-gantt-side-expand aria-expanded="false">編日期</button>
          </div>
        </div>
        <div class="gantt-side-fields">
          <div class="gantt-side-dates-planned">
            <input type="date" data-field="plannedStart" value="${row.plannedStart || ''}" aria-label="預排開始" />
            <input type="date" data-field="plannedEnd" value="${row.plannedEnd || ''}" aria-label="預排結束" />
          </div>
          <div class="gantt-side-dates-actual">
            <input type="date" data-field="actualStart" value="${row.actualStart || ''}" aria-label="實排開始" />
            <input type="date" data-field="actualEnd" value="${row.actualEnd || ''}" aria-label="實排結束" />
          </div>
          <div class="gantt-side-status-field">
            <select data-field="status" aria-label="狀態">
              ${['未完成', '施工中', '已完成']
                .map((s) => `<option value="${s}" ${row.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
        </div>
      </div>`;
    })
    .join('');

  const barRows = model.rows
    .map((row) => {
      const bg = dates
        .map((d) => {
          const weekend = dayOfWeek(d) === 0 || dayOfWeek(d) === 6;
          const hol = model.holidays.has(d);
          return `<span class="${weekend ? 'is-weekend' : ''} ${hol ? 'is-holiday' : ''}"></span>`;
        })
        .join('');

      let planned = '';
      if (row.plannedStart && row.plannedEnd && dateIndex.has(row.plannedStart)) {
        const i0 = dateIndex.get(row.plannedStart);
        const len = calendarDaysInclusive(row.plannedStart, row.plannedEnd) || 1;
        const left = i0 * dayW;
        const width = Math.max(dayW, len * dayW - 2);
        planned = `
          <div class="gantt-bar-planned" data-row-id="${row.id}" data-testid="gantt-bar"
               style="left:${left}px;width:${width}px"
               title="${escapeHtml(row.name)} ${row.plannedStart}～${row.plannedEnd}">
            <span class="gantt-handle left" data-handle="left"></span>
            <span class="gantt-handle right" data-handle="right"></span>
          </div>`;
      } else if (row.plannedStart && row.plannedEnd) {
        // 超出目前軸：仍畫，用 clamp 到可見範圍外擴張由 controller 處理
        const i0 = Math.max(0, dates.findIndex((d) => d >= row.plannedStart));
        const len = calendarDaysInclusive(row.plannedStart, row.plannedEnd) || 1;
        planned = `
          <div class="gantt-bar-planned" data-row-id="${row.id}" data-testid="gantt-bar"
               style="left:${i0 * dayW}px;width:${Math.max(dayW, len * dayW - 2)}px">
            <span class="gantt-handle left" data-handle="left"></span>
            <span class="gantt-handle right" data-handle="right"></span>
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

      return `<div class="gantt-row" data-row-id="${row.id}">
        <div class="gantt-row-bg">${bg}</div>
        ${planned}${actual}
      </div>`;
    })
    .join('');

  const todayLine =
    todayIdx >= 0
      ? `<div class="gantt-today-line" style="left:${todayIdx * dayW + dayW / 2}px"></div>`
      : '';

  const warn = model.projectEndWarning
    ? `<span class="gantt-status-msg is-error">${escapeHtml(model.projectEndWarning)}</span>`
    : '';

  root.innerHTML = `
    <div class="gantt-root" data-testid="gantt-root">
      <div class="gantt-toolbar">
        <button type="button" data-gantt-action="zoom-day">日</button>
        <button type="button" data-gantt-action="zoom-week">週</button>
        <button type="button" data-gantt-action="zoom-month">月</button>
        <button type="button" data-gantt-action="scroll-today">今天</button>
        <select data-gantt-action="cascade-mode" aria-label="連動模式">
          <option value="cascade">連動後續</option>
          <option value="none">只動這一條</option>
          <option value="same-trade">只連動同工種</option>
        </select>
        <button type="button" data-gantt-action="add-missing" ${model.canTemplate ? '' : 'disabled'}>加入缺少的工種</button>
        <button type="button" data-gantt-action="undo" ${model.canUndo ? '' : 'disabled'}>回復上一版</button>
        <button type="button" data-gantt-action="save" data-testid="gantt-save" ${model.canSave ? '' : 'disabled'}>儲存</button>
        ${warn}
        <span class="gantt-status-msg ${model.statusKind === 'error' ? 'is-error' : ''} ${model.statusKind === 'ok' ? 'is-ok' : ''}" data-testid="gantt-status">${escapeHtml(model.statusText || '')}</span>
      </div>
      <div class="gantt-body">
        <div class="gantt-sidebar">
          <div class="gantt-sidebar-head">
            <span>工種／天數</span><span>預排起迄</span><span>實排</span><span>狀態</span>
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
            </div>
          </div>
        </div>
      </div>
      <div class="gantt-preview-host" data-testid="gantt-preview-host"></div>
    </div>`;

  const cascadeSelect = root.querySelector('[data-gantt-action="cascade-mode"]');
  if (cascadeSelect && model.cascadeMode) cascadeSelect.value = model.cascadeMode;

  bindRootActions(root, handlers);
  bindSideInputs(root, handlers);
  bindSideExpand(root);
  bindExpandedRowHeightSync(root);
  bindHorizontalScroll(root);

  if (handlers.onAfterRender) handlers.onAfterRender(root);
}

export function renderPreviewPanel(host, preview, handlers = {}) {
  if (!host) return;
  if (!preview) {
    host.innerHTML = '';
    return;
  }
  const changes = (preview.changes || [])
    .filter((c) => c.kind !== 'dragged' || true)
    .map((c) => {
      const label = c.kind === 'dragged' ? '本次拖拉' : '連動';
      return `<li>${label}：${c.before.plannedStart}～${c.before.plannedEnd} → <strong>${c.after.plannedStart}～${c.after.plannedEnd}</strong></li>`;
    })
    .join('');
  const overlaps = (preview.overlapCandidates || [])
    .map(
      (o) => `
      <li class="overlap-item">
        <label>
          <input type="checkbox" data-overlap-id="${o.id}" ${o.selected ? 'checked' : ''}/>
          與本條重疊、預設未連動：${escapeHtml(o.trade || o.name)}（${o.before.plannedStart}～${o.before.plannedEnd}）
        </label>
      </li>`
    )
    .join('');

  host.innerHTML = `
    <div class="gantt-preview-panel" data-testid="gantt-preview">
      <strong>放開後預覽</strong>
      <ul>${changes || '<li>（無變更）</li>'}</ul>
      ${overlaps ? `<p>重疊項（可勾選一起動）：</p><ul>${overlaps}</ul>` : ''}
      <div style="display:flex;gap:0.5rem;margin-top:0.5rem">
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
      el.addEventListener('click', () => handlers.onAction?.(action));
    }
  });
}

function bindSideInputs(root, handlers) {
  root.querySelectorAll('.gantt-side-row').forEach((rowEl) => {
    const id = rowEl.getAttribute('data-row-id');
    rowEl.querySelectorAll('[data-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const field = input.getAttribute('data-field');
        handlers.onFieldChange?.(id, field, input.value);
        if (field === 'status') {
          const badge = rowEl.querySelector('[data-status-badge]');
          if (badge) {
            badge.textContent = input.value;
            badge.classList.toggle('is-doing', input.value === '施工中');
            badge.classList.toggle('is-done', input.value === '已完成');
          }
        }
      });
    });
  });
}

function bindSideExpand(root) {
  root.querySelectorAll('[data-gantt-side-expand]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const row = btn.closest('.gantt-side-row');
      if (!row) return;
      const open = !row.classList.contains('is-expanded');
      root.querySelectorAll('.gantt-side-row.is-expanded').forEach((r) => {
        if (r !== row) {
          r.classList.remove('is-expanded');
          const prevBtn = r.querySelector('[data-gantt-side-expand]');
          if (prevBtn) {
            prevBtn.setAttribute('aria-expanded', 'false');
            prevBtn.textContent = '編日期';
          }
        }
      });
      row.classList.toggle('is-expanded', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '收合' : '編日期';
      scheduleExpandedRowHeightSync(root);
    });
  });
}

function clearGanttRowInlineHeights(root) {
  root.querySelectorAll('.gantt-row').forEach((row) => {
    row.style.height = '';
    row.style.minHeight = '';
  });
}

export function syncExpandedRowHeights(root) {
  const scope = root.querySelector?.('.gantt-root') || root;
  clearGanttRowInlineHeights(scope);
  const expanded = scope.querySelector('.gantt-side-row.is-expanded');
  if (!expanded) return;
  const id = expanded.getAttribute('data-row-id');
  if (!id) return;
  const ganttRow = scope.querySelector(`.gantt-row[data-row-id="${CSS.escape(id)}"]`);
  if (!ganttRow) return;
  const h = expanded.offsetHeight;
  if (h <= 0) return;
  ganttRow.style.height = `${h}px`;
  ganttRow.style.minHeight = `${h}px`;
}

function scheduleExpandedRowHeightSync(root) {
  const scope = root.querySelector?.('.gantt-root') || root;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => syncExpandedRowHeights(scope));
  });
}

function bindExpandedRowHeightSync(root) {
  const scope = root.querySelector('.gantt-root') || root;
  const sidebar = scope.querySelector('.gantt-sidebar');
  if (!sidebar || typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(() => {
    if (scope.querySelector('.gantt-side-row.is-expanded')) {
      syncExpandedRowHeights(scope);
    }
  });
  ro.observe(sidebar);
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

  function syncSidebarPad() {
    const pad = root.querySelector('.gantt-sidebar-pad');
    const head = root.querySelector('.gantt-sidebar-head');
    const timeline = root.querySelector('.gantt-timeline-header');
    if (!pad || !head) return;
    const hscrollH = bar.hidden ? 0 : bar.offsetHeight;
    const timelineH = timeline ? timeline.offsetHeight : 0;
    const target = hscrollH + timelineH;
    const headH = head.offsetHeight;
    pad.style.height = `${Math.max(0, Math.round(target - headH))}px`;
  }

  function refreshBar() {
    const max = maxScroll();
    const show = max > 4;
    bar.hidden = !show;
    syncSidebarPad();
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
    refreshBar();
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

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
