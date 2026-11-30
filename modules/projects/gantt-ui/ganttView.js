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

const STATUS_CYCLE = ['未完成', '施工中', '已完成'];

/**
 * @param {HTMLElement} root
 * @param {{
 *   rows: import('../gantt-engine/src/scheduleModel.js').GanttRow[],
 *   range: { start: string, end: string },
 *   holidays: Set<string>,
 *   zoom: 'day'|'week'|'month',
 *   cascadeMode?: string,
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
  const cascadeMode = model.cascadeMode || 'none';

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
    const weekend = dayOfWeek(d) === 0 || dayOfWeek(d) === 6;
    const holiday = isNonWorkingDay(d, model.holidays) && dayOfWeek(d) !== 0;
    const isToday = d === today;
    const cls = [
      weekend ? 'is-weekend' : '',
      model.holidays.has(d) ? 'is-holiday' : '',
      holiday && !weekend ? 'is-holiday' : '',
      isToday ? 'is-today' : '',
    ]
      .filter(Boolean)
      .join(' ');
    daysHtml += `<div class="gantt-day ${cls}" style="width:${dayW}px">${Number(d.slice(8))}</div>`;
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
      return `
      <div class="gantt-side-row" data-row-id="${row.id}" data-status="${escapeHtml(status)}">
        <div class="gantt-side-primary">
          <div class="trade-name">${escapeHtml(row.trade || row.name || '（未命名）')}</div>
          <div class="days-meta">${info.calendarDays ?? '—'} 天／工作天 ${info.workDays ?? '—'}</div>
          <div class="gantt-side-meta-row">
            <span class="gantt-date-range" data-testid="gantt-date-range" title="預排 ${escapeHtml(row.plannedStart || '')}～${escapeHtml(row.plannedEnd || '')}">${escapeHtml(dateRange)}</span>
            <button type="button" class="gantt-status-badge ${badgeClass}" data-status-badge data-gantt-status-cycle data-testid="gantt-status-badge" title="點一下切換狀態" aria-label="狀態：${escapeHtml(status)}，點一下切換">${escapeHtml(status)}</button>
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

      const status = row.status || '未完成';
      const barTone = statusBarClass(status);
      const days =
        row.plannedStart && row.plannedEnd
          ? calendarDaysInclusive(row.plannedStart, row.plannedEnd) || 1
          : 0;
      const shortName = shortTradeLabel(row.trade || row.name || '');
      const barLabel = days > 0 ? (days >= 3 ? `${days}天` : shortName || `${days}天`) : '';

      let planned = '';
      if (row.plannedStart && row.plannedEnd && dateIndex.has(row.plannedStart)) {
        const i0 = dateIndex.get(row.plannedStart);
        const len = days || 1;
        const left = i0 * dayW;
        const width = Math.max(dayW, len * dayW - 2);
        planned = `
          <div class="gantt-bar-planned ${barTone}" data-row-id="${row.id}" data-testid="gantt-bar" data-status="${escapeHtml(status)}"
               style="left:${left}px;width:${width}px"
               title="${escapeHtml(row.name)} ${row.plannedStart}～${row.plannedEnd}">
            <span class="gantt-bar-label">${escapeHtml(barLabel)}</span>
            <span class="gantt-handle left" data-handle="left"></span>
            <span class="gantt-handle right" data-handle="right"></span>
          </div>`;
      } else if (row.plannedStart && row.plannedEnd) {
        const i0 = Math.max(0, dates.findIndex((d) => d >= row.plannedStart));
        const len = days || 1;
        planned = `
          <div class="gantt-bar-planned ${barTone}" data-row-id="${row.id}" data-testid="gantt-bar" data-status="${escapeHtml(status)}"
               style="left:${i0 * dayW}px;width:${Math.max(dayW, len * dayW - 2)}px">
            <span class="gantt-bar-label">${escapeHtml(barLabel)}</span>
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
      ? `<div class="gantt-today-line" style="left:${todayIdx * dayW + dayW / 2}px" data-testid="gantt-today-line">
          <span class="gantt-today-marker" aria-hidden="true"></span>
          <span class="gantt-today-label">今天</span>
        </div>`
      : '';

  const warn = model.projectEndWarning
    ? `<span class="gantt-status-msg is-error">${escapeHtml(model.projectEndWarning)}</span>`
    : '';

  const freePressed = cascadeMode === 'none' ? 'true' : 'false';
  const cascadePressed = cascadeMode === 'cascade' || cascadeMode === 'same-trade' ? 'true' : 'false';

  root.innerHTML = `
    <div class="gantt-root" data-testid="gantt-root">
      <div class="gantt-toolbar">
        <div class="gantt-toolbar-group" role="group" aria-label="縮放">
          <button type="button" data-gantt-action="zoom-day">日</button>
          <button type="button" data-gantt-action="zoom-week">週</button>
          <button type="button" data-gantt-action="zoom-month">月</button>
          <button type="button" data-gantt-action="scroll-today">今天</button>
        </div>
        <div class="gantt-mode-toggle" role="group" aria-label="拖曳模式" data-testid="gantt-cascade-toggle">
          <button type="button" class="gantt-mode-seg ${cascadeMode === 'none' ? 'is-active' : ''}"
                  data-gantt-action="cascade-mode" data-value="none" aria-pressed="${freePressed}">自由拖曳（可重疊）</button>
          <button type="button" class="gantt-mode-seg ${cascadeMode !== 'none' ? 'is-active' : ''}"
                  data-gantt-action="cascade-mode" data-value="cascade" aria-pressed="${cascadePressed}">連動後續</button>
        </div>
        <button type="button" data-gantt-action="add-missing" ${model.canTemplate ? '' : 'disabled'}>加入缺少的工種</button>
        <button type="button" data-gantt-action="undo" ${model.canUndo ? '' : 'disabled'}>回復上一版</button>
        <button type="button" data-gantt-action="save" data-testid="gantt-save" ${model.canSave ? '' : 'disabled'}>儲存</button>
        ${warn}
        <span class="gantt-status-msg ${model.statusKind === 'error' ? 'is-error' : ''} ${model.statusKind === 'ok' ? 'is-ok' : ''}" data-testid="gantt-status">${escapeHtml(model.statusText || '')}</span>
      </div>
      <div class="gantt-body">
        <div class="gantt-sidebar">
          <div class="gantt-sidebar-head">
            <span>工種／日期</span>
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

  bindRootActions(root, handlers);
  bindStatusCycle(root, handlers);
  bindHorizontalScroll(root);
  bindVerticalScrollSync(root);
  bindRowAlignmentSync(root);
  scheduleVerticalAlignmentSync(root);

  if (handlers.onAfterRender) handlers.onAfterRender(root);
}

/**
 * @param {HTMLElement} host
 * @param {object|null} preview
 * @param {object} handlers
 * @param {{ cascadeMode?: string }} [opts]
 */
export function renderPreviewPanel(host, preview, handlers = {}, opts = {}) {
  if (!host) return;
  if (!preview) {
    host.innerHTML = '';
    return;
  }
  const freeMode = (opts.cascadeMode || 'none') === 'none';
  const changes = (preview.changes || [])
    .map((c) => {
      const label = c.kind === 'dragged' ? '本次拖拉' : '連動';
      return `<li>${label}：${formatShortRange(c.before.plannedStart, c.before.plannedEnd)} → <strong>${formatShortRange(c.after.plannedStart, c.after.plannedEnd)}</strong></li>`;
    })
    .join('');
  const overlaps =
    freeMode
      ? ''
      : (preview.overlapCandidates || [])
          .map(
            (o) => `
      <li class="overlap-item">
        <label>
          <input type="checkbox" data-overlap-id="${o.id}" ${o.selected ? 'checked' : ''}/>
          與本條重疊、預設未連動：${escapeHtml(o.trade || o.name)}（${formatShortRange(o.before.plannedStart, o.before.plannedEnd)}）
        </label>
      </li>`
          )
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
      ${overlaps ? `<p>重疊項（可勾選一起動）：</p><ul>${overlaps}</ul>` : ''}
      ${freeMode ? '<p class="gantt-preview-hint">自由拖曳：允許工種重疊，只改這一條。</p>' : ''}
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
  const a = `${Number(start.slice(5, 7))}/${Number(start.slice(8))}`;
  const b = `${Number(end.slice(5, 7))}/${Number(end.slice(8))}`;
  return `${a}–${b}`;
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
