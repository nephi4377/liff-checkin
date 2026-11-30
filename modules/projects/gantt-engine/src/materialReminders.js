/**
 * 叫料／進場前提醒（純計算）。
 * 只產出提醒清單與草稿文字；絕不發 LINE、不寫後端。
 *
 * ## 規則（白話，須與單元測試一致）
 *
 * 1. **進場日**＝該工種列的預排開始日（`plannedStart`）。
 * 2. **設計師**提醒＝進場前 **5 個日曆天**。
 * 3. **工務**提醒＝進場前 **3 個日曆天**（規格「前 2–3 天」取 3；若遇非工作日往前挪，可能落在前 2 天窗口內）。
 * 4. **跳過假日／週末**：
 *    - 與全甘特相同：週六算上班；**週日**與**國定假日**算非工作日。
 *    - 若算出的提醒日落在非工作日，**往前**推到最近一個工作日（含當天若已是工作日則不動）。
 *    - 往前推（不是往後）：提醒必須早於或等於理想日，避免拖到進場後才提醒。
 * 5. **觸發工種**（依列文字比對，可一列對多類）：
 *    - 木作叫料：工種／任務名含「木作」
 *    - 系統櫃：工種／任務名含「系統櫃」
 *    - 盧師傅組裝：負責人／工班含「盧」，或工種／任務名含「盧師傅」「盧炳弦」
 */

import { addCalendarDays, parseDate } from './dateUtils.js';
import { isWorkingDay } from './workdays.js';

/** 設計師：進場前幾個日曆天 */
export const DESIGNER_DAYS_BEFORE = 5;

/** 工務：進場前幾個日曆天（2–3 天窗口取 3） */
export const SITE_DAYS_BEFORE = 3;

export const REMINDER_KIND = {
  WOOD_ORDER: 'wood_order',
  SYSTEM_CABINET: 'system_cabinet',
  LU_ASSEMBLY: 'lu_assembly',
};

export const REMINDER_KIND_LABEL = {
  [REMINDER_KIND.WOOD_ORDER]: '木作叫料',
  [REMINDER_KIND.SYSTEM_CABINET]: '系統櫃',
  [REMINDER_KIND.LU_ASSEMBLY]: '盧師傅組裝',
};

export const REMINDER_ROLE = {
  DESIGNER: 'designer',
  SITE: 'site',
};

export const REMINDER_ROLE_LABEL = {
  [REMINDER_ROLE.DESIGNER]: '設計師',
  [REMINDER_ROLE.SITE]: '工務',
};

/**
 * 若當天非工作日，往前推到最近工作日；已是工作日則回傳原日。
 * @param {string} dateStr
 * @param {Set<string>|Iterable<string>|null} [holidays]
 * @returns {string|null}
 */
export function previousWorkingDayOnOrBefore(dateStr, holidays = null) {
  if (!parseDate(dateStr)) return null;
  let cur = dateStr;
  // 安全上限：避免異常假日資料造成無限迴圈
  for (let i = 0; i < 366; i++) {
    if (isWorkingDay(cur, holidays)) return cur;
    const prev = addCalendarDays(cur, -1);
    if (!prev) return null;
    cur = prev;
  }
  return null;
}

/**
 * 進場日前 N 個日曆天，再依規則跳到工作日。
 * @param {string} entryDate
 * @param {number} calendarDaysBefore
 * @param {Set<string>|Iterable<string>|null} [holidays]
 * @returns {{ idealDate: string|null, remindDate: string|null, shifted: boolean }}
 */
export function reminderDateBeforeEntry(entryDate, calendarDaysBefore, holidays = null) {
  if (!parseDate(entryDate)) {
    return { idealDate: null, remindDate: null, shifted: false };
  }
  const n = Number(calendarDaysBefore);
  if (!Number.isFinite(n) || n < 0) {
    return { idealDate: null, remindDate: null, shifted: false };
  }
  const idealDate = addCalendarDays(entryDate, -n);
  const remindDate = previousWorkingDayOnOrBefore(idealDate, holidays);
  return {
    idealDate,
    remindDate,
    shifted: !!(idealDate && remindDate && idealDate !== remindDate),
  };
}

/**
 * @param {import('./scheduleModel.js').GanttRow} row
 * @returns {string[]} REMINDER_KIND values
 */
export function classifyReminderKinds(row) {
  if (!row) return [];
  const trade = String(row.trade || '');
  const name = String(row.name || '');
  const assignee = String(row.assignee || '');
  const blob = `${trade} ${name}`;
  const kinds = [];
  if (/木作/.test(blob)) kinds.push(REMINDER_KIND.WOOD_ORDER);
  if (/系統櫃/.test(blob)) kinds.push(REMINDER_KIND.SYSTEM_CABINET);
  if (/盧師傅|盧炳弦/.test(blob) || /盧/.test(assignee)) {
    kinds.push(REMINDER_KIND.LU_ASSEMBLY);
  }
  return kinds;
}

/**
 * @typedef {object} MaterialReminder
 * @property {string} id
 * @property {string} rowId
 * @property {string} kind
 * @property {string} kindLabel
 * @property {string} role
 * @property {string} roleLabel
 * @property {number} daysBefore
 * @property {string} entryDate
 * @property {string} idealDate
 * @property {string} remindDate
 * @property {boolean} shiftedForNonWorkingDay
 * @property {string} trade
 * @property {string} taskName
 * @property {string} assignee
 * @property {string} projectId
 */

/**
 * 依本案列算出全部提醒節點（只讀）。
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {Set<string>|Iterable<string>|null} [holidays]
 * @returns {MaterialReminder[]}
 */
export function buildMaterialReminders(rows, holidays = null) {
  const list = [];
  const roleSpecs = [
    {
      role: REMINDER_ROLE.DESIGNER,
      daysBefore: DESIGNER_DAYS_BEFORE,
    },
    {
      role: REMINDER_ROLE.SITE,
      daysBefore: SITE_DAYS_BEFORE,
    },
  ];

  for (const row of rows || []) {
    if (!row?.plannedStart || !parseDate(row.plannedStart)) continue;
    const kinds = classifyReminderKinds(row);
    if (!kinds.length) continue;

    for (const kind of kinds) {
      for (const spec of roleSpecs) {
        const { idealDate, remindDate, shifted } = reminderDateBeforeEntry(
          row.plannedStart,
          spec.daysBefore,
          holidays
        );
        if (!remindDate || !idealDate) continue;
        list.push({
          id: `${row.id}::${kind}::${spec.role}`,
          rowId: row.id,
          kind,
          kindLabel: REMINDER_KIND_LABEL[kind] || kind,
          role: spec.role,
          roleLabel: REMINDER_ROLE_LABEL[spec.role] || spec.role,
          daysBefore: spec.daysBefore,
          entryDate: row.plannedStart,
          idealDate,
          remindDate,
          shiftedForNonWorkingDay: shifted,
          trade: row.trade || '',
          taskName: row.name || '',
          assignee: row.assignee || '',
          projectId: row.projectId || '',
        });
      }
    }
  }

  list.sort((a, b) => {
    if (a.remindDate !== b.remindDate) return a.remindDate < b.remindDate ? -1 : 1;
    if (a.entryDate !== b.entryDate) return a.entryDate < b.entryDate ? -1 : 1;
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    return a.role < b.role ? -1 : 1;
  });
  return list;
}

/**
 * 單筆提醒的可複製草稿（純文字）。
 * @param {MaterialReminder} item
 * @param {{ projectName?: string }} [opts]
 */
export function formatReminderDraft(item, opts = {}) {
  if (!item) return '';
  const project =
    opts.projectName ||
    (item.projectId ? `案 ${item.projectId}` : '本案');
  const shiftNote = item.shiftedForNonWorkingDay
    ? `（理想日 ${item.idealDate} 適逢假日／週日，已往前調到工作日）`
    : '';
  const windowHint =
    item.role === REMINDER_ROLE.SITE
      ? `進場前約 2–3 天（以 ${item.daysBefore} 日曆天為基準）`
      : `進場前 ${item.daysBefore} 天`;
  return [
    `【${item.kindLabel}｜提醒${item.roleLabel}】`,
    `案件：${project}`,
    `工種：${item.trade || '（未填）'}${item.taskName ? `／${item.taskName}` : ''}`,
    item.assignee ? `負責人／工班：${item.assignee}` : null,
    `進場日：${item.entryDate}`,
    `建議提醒日：${item.remindDate}${shiftNote}`,
    `說明：請於 ${windowHint} 確認叫料／進場準備。`,
    `（此為甘特圖草稿，不會自動發 LINE）`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 整份清單草稿。
 * @param {MaterialReminder[]} items
 * @param {{ projectName?: string }} [opts]
 */
export function formatReminderListDraft(items, opts = {}) {
  if (!items?.length) {
    return '目前沒有木作叫料／系統櫃／盧師傅組裝的進場前提醒。';
  }
  const head = [
    '叫料／進場前提醒（只讀草稿）',
    opts.projectName ? `案件：${opts.projectName}` : null,
    '不會自動發 LINE、不會寫入任何資料。',
    '---',
  ]
    .filter(Boolean)
    .join('\n');
  return `${head}\n\n${items.map((it) => formatReminderDraft(it, opts)).join('\n\n')}`;
}
