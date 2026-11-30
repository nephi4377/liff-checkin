import { describe, it, expect } from 'vitest';
import { buildHolidaySet } from '../src/holidays.js';
import {
  DESIGNER_DAYS_BEFORE,
  SITE_DAYS_BEFORE,
  REMINDER_KIND,
  REMINDER_ROLE,
  previousWorkingDayOnOrBefore,
  reminderDateBeforeEntry,
  classifyReminderKinds,
  buildMaterialReminders,
  formatReminderDraft,
  formatReminderListDraft,
} from '../src/materialReminders.js';

describe('materialReminders：跳過假日／週末規則', () => {
  // 國慶 2026-10-10（六）在假日表；週日一律非工作；週六非假日則算上班
  const holidays = buildHolidaySet(['2026-10-10', '2026-01-01']);

  it('工作日當天不動；週日往前到週六；國慶假日往前到前一工作日', () => {
    expect(previousWorkingDayOnOrBefore('2026-11-27', holidays)).toBe('2026-11-27'); // 五
    expect(previousWorkingDayOnOrBefore('2026-11-28', holidays)).toBe('2026-11-28'); // 六＝上班
    expect(previousWorkingDayOnOrBefore('2026-11-29', holidays)).toBe('2026-11-28'); // 日→六
    // 10/10 國慶（六）非工作；10/09 為國慶補假 → 再往前到 10/08（四）
    expect(previousWorkingDayOnOrBefore('2026-10-10', holidays)).toBe('2026-10-08');
  });

  it('設計師＝進場前 5 日曆天；工務＝前 3 日曆天（2–3 天取 3）', () => {
    expect(DESIGNER_DAYS_BEFORE).toBe(5);
    expect(SITE_DAYS_BEFORE).toBe(3);

    // 進場 2026-12-16（三）→ 理想設計師 12/11（五）、工務 12/13（日）
    const designer = reminderDateBeforeEntry('2026-12-16', 5, holidays);
    expect(designer.idealDate).toBe('2026-12-11');
    expect(designer.remindDate).toBe('2026-12-11');
    expect(designer.shifted).toBe(false);

    const site = reminderDateBeforeEntry('2026-12-16', 3, holidays);
    expect(site.idealDate).toBe('2026-12-13'); // 日
    expect(site.remindDate).toBe('2026-12-12'); // 往前到六（上班）
    expect(site.shifted).toBe(true);
  });

  it('理想日落在國慶假日時往前推（不能往後拖）', () => {
    // 進場 2026-10-13（二）→ 工務前 3 日＝10/10 國慶；10/09 補假 → 10/08（四）
    const site = reminderDateBeforeEntry('2026-10-13', 3, holidays);
    expect(site.idealDate).toBe('2026-10-10');
    expect(site.remindDate).toBe('2026-10-08');
    expect(site.shifted).toBe(true);

    // 設計師前 5 日＝10/08（四）工作日
    const designer = reminderDateBeforeEntry('2026-10-13', 5, holidays);
    expect(designer.idealDate).toBe('2026-10-08');
    expect(designer.remindDate).toBe('2026-10-08');
    expect(designer.shifted).toBe(false);
  });

  it('缺進場日回傳 null', () => {
    expect(reminderDateBeforeEntry('', 5, holidays)).toEqual({
      idealDate: null,
      remindDate: null,
      shifted: false,
    });
  });
});

describe('materialReminders：工種分類與清單', () => {
  const holidays = buildHolidaySet(['2026-10-10']);

  it('木作／系統櫃／盧師傅可分類；一般工種不進清單', () => {
    expect(
      classifyReminderKinds({ trade: '木作工程', name: '木作主體', assignee: '示範木作' })
    ).toEqual([REMINDER_KIND.WOOD_ORDER]);
    expect(
      classifyReminderKinds({ trade: '系統櫃', name: '系統櫃安裝', assignee: '示範' })
    ).toEqual([REMINDER_KIND.SYSTEM_CABINET]);
    expect(
      classifyReminderKinds({ trade: '系統櫃', name: '系統櫃安裝', assignee: '盧師傅' })
    ).toEqual([REMINDER_KIND.SYSTEM_CABINET, REMINDER_KIND.LU_ASSEMBLY]);
    expect(classifyReminderKinds({ trade: '油漆工程', name: '油漆', assignee: '示範' })).toEqual(
      []
    );
  });

  it('依進場日產出設計師＋工務兩節點，並依提醒日排序', () => {
    const rows = [
      {
        id: 'r-wood',
        projectId: 'demo',
        trade: '木作工程',
        name: '木作主體',
        assignee: '示範木作',
        plannedStart: '2026-11-23',
        plannedEnd: '2026-12-12',
      },
      {
        id: 'r-sys',
        projectId: 'demo',
        trade: '系統櫃',
        name: '系統櫃安裝',
        assignee: '盧師傅',
        plannedStart: '2026-12-16',
        plannedEnd: '2026-12-20',
      },
    ];
    const list = buildMaterialReminders(rows, holidays);
    // 木作 2 + 系統櫃 2 + 盧師傅 2 = 6
    expect(list).toHaveLength(6);
    expect(list.every((x) => x.remindDate && x.entryDate)).toBe(true);
    expect(list.filter((x) => x.kind === REMINDER_KIND.WOOD_ORDER)).toHaveLength(2);
    expect(list.filter((x) => x.kind === REMINDER_KIND.SYSTEM_CABINET)).toHaveLength(2);
    expect(list.filter((x) => x.kind === REMINDER_KIND.LU_ASSEMBLY)).toHaveLength(2);

    // 排序：提醒日升冪
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1].remindDate <= list[i].remindDate).toBe(true);
    }

    const woodDesigner = list.find(
      (x) => x.rowId === 'r-wood' && x.role === REMINDER_ROLE.DESIGNER
    );
    expect(woodDesigner.remindDate).toBe('2026-11-18'); // 11/23 前 5 天＝11/18（三）
    expect(woodDesigner.daysBefore).toBe(5);

    const sysSite = list.find(
      (x) =>
        x.rowId === 'r-sys' &&
        x.kind === REMINDER_KIND.SYSTEM_CABINET &&
        x.role === REMINDER_ROLE.SITE
    );
    expect(sysSite.idealDate).toBe('2026-12-13');
    expect(sysSite.remindDate).toBe('2026-12-12'); // 日→六
    expect(sysSite.shiftedForNonWorkingDay).toBe(true);
  });

  it('草稿文字含提醒對象與不自動 LINE 聲明', () => {
    const [item] = buildMaterialReminders(
      [
        {
          id: 'r1',
          projectId: '658',
          trade: '木作工程',
          name: '木作主體',
          assignee: '示範木作',
          plannedStart: '2026-11-23',
          plannedEnd: '2026-12-01',
        },
      ],
      holidays
    );
    const draft = formatReminderDraft(item, { projectName: '示範案' });
    expect(draft).toContain('木作叫料');
    expect(draft).toContain('設計師');
    expect(draft).toContain('不會自動發 LINE');
    expect(draft).toContain('示範案');

    const all = formatReminderListDraft([], {});
    expect(all).toContain('目前沒有');
  });
});
