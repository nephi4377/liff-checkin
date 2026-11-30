import { describe, it, expect } from 'vitest';
import { fromLegacySchedule } from '../src/scheduleModel.js';
import {
  toClientProgressRow,
  toClientProgressRows,
  buildClientProgressExport,
  clientPayloadForbiddenToken,
  formatClientProgressText,
  isClientForbiddenKey,
} from '../src/clientExport.js';

describe('客人版進度匯出淨化', () => {
  const dirtyLegacy = [
    {
      案號: '752',
      階段: '木作',
      工種: '木作工程',
      任務項目: '木作主體',
      任務說明: '現場施作',
      '負責人/工班': '王師傅',
      預計開始日: '2026-12-01',
      預計完成日: '2026-12-10',
      狀態: '施工中',
      備註: '內部：先跟廠商對帳',
      成本: 88000,
      cost: 88000,
      cost_total: 88000,
      unit_price: 1200,
    },
    {
      案號: '752',
      階段: '水電',
      工種: '水電工程',
      任務項目: '水電配線',
      '負責人/工班': '李師傅',
      預計開始日: '2026-12-05',
      預計完成日: '2026-12-08',
      狀態: '未完成',
      備註: '別給客人看',
      成本單價: 500,
    },
  ];

  it('識別禁止鍵：師傅／備註／成本相關', () => {
    expect(isClientForbiddenKey('assignee')).toBe(true);
    expect(isClientForbiddenKey('負責人/工班')).toBe(true);
    expect(isClientForbiddenKey('備註')).toBe(true);
    expect(isClientForbiddenKey('成本')).toBe(true);
    expect(isClientForbiddenKey('cost_total')).toBe(true);
    expect(isClientForbiddenKey('trade')).toBe(false);
    expect(isClientForbiddenKey('plannedStart')).toBe(false);
  });

  it('客人版列不含師傅名、成本、備註', () => {
    const rows = fromLegacySchedule(dirtyLegacy);
    // 刻意再塞成本欄（legacy 正規化不會帶，模擬污染）
    rows[0] = {
      ...rows[0],
      cost: 88000,
      cost_total: 88000,
      成本: 88000,
      note: '內部：先跟廠商對帳',
    };

    const client = toClientProgressRows(rows);
    expect(client).toHaveLength(2);
    expect(client[0].trade).toBe('木作工程');
    expect(client[0].name).toBe('木作主體');
    expect(client[0].plannedStart).toBe('2026-12-01');
    expect(client[0].calendarDays).toBe(10);

    for (const row of client) {
      expect(row).not.toHaveProperty('assignee');
      expect(row).not.toHaveProperty('note');
      expect(row).not.toHaveProperty('cost');
      expect(row).not.toHaveProperty('成本');
      expect(row).not.toHaveProperty('負責人/工班');
      expect(row).not.toHaveProperty('備註');
    }

    const payload = buildClientProgressExport(rows, {
      projectId: '752',
      projectName: '測試案',
      exportedAt: '2026-12-01',
    });
    expect(clientPayloadForbiddenToken(payload)).toBe('');

    const text = formatClientProgressText(payload);
    expect(text).toContain('木作工程');
    expect(text).toContain('水電工程');
    expect(text).not.toContain('王師傅');
    expect(text).not.toContain('李師傅');
    expect(text).not.toContain('88000');
    expect(text).not.toContain('內部：先跟廠商對帳');
    expect(text).not.toContain('別給客人看');
    expect(text).toContain('不含師傅');
  });

  it('單列轉換只保留對客欄位', () => {
    const row = toClientProgressRow({
      id: 'r1',
      trade: '油漆',
      name: '油漆面漆',
      assignee: '陳師傅',
      note: '秘密',
      cost: 1,
      plannedStart: '2026-12-20',
      plannedEnd: '2026-12-22',
      status: '未完成',
    });
    expect(Object.keys(row).sort()).toEqual(
      [
        'actualEnd',
        'actualStart',
        'calendarDays',
        'id',
        'name',
        'phase',
        'plannedEnd',
        'plannedStart',
        'status',
        'trade',
      ].sort()
    );
    expect(row.calendarDays).toBe(3);
  });
});
