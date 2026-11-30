import { describe, it, expect } from 'vitest';
import {
  normalizeAssignee,
  datesOverlap,
  overlapDates,
  formatConflictDateRanges,
  buildConflictTooltip,
  detectAssigneeConflicts,
} from '../src/assigneeConflict.js';
import { buildAssigneeViewRows, assigneeGroupHeaders } from '../src/assigneeView.js';

describe('跨案師傅撞期', () => {
  it('normalizeAssignee 忽略空白大小寫', () => {
    expect(normalizeAssignee('  王師傅 ')).toBe('王師傅');
    expect(normalizeAssignee('A  B')).toBe('a b');
  });

  it('日期重疊與區間', () => {
    expect(datesOverlap('2026-11-20', '2026-11-25', '2026-11-24', '2026-11-28')).toBe(true);
    expect(datesOverlap('2026-11-20', '2026-11-22', '2026-11-23', '2026-11-28')).toBe(false);
    expect(overlapDates('2026-11-20', '2026-11-25', '2026-11-24', '2026-11-28')).toEqual([
      '2026-11-24',
      '2026-11-25',
    ]);
  });

  it('白話日期區間與 tooltip', () => {
    expect(formatConflictDateRanges(['2026-11-24', '2026-11-25', '2026-11-27'])).toBe(
      '11/24～11/25、11/27'
    );
    const tip = buildConflictTooltip('示範木作', [
      { projectId: '658', projectName: '測試案', dates: ['2026-11-24', '2026-11-25'], assignee: '示範木作' },
    ]);
    expect(tip).toContain('示範木作');
    expect(tip).toContain('案 658');
    expect(tip).toContain('11/24～11/25');
  });

  it('偵測本案列與他案撞期；同案略過', () => {
    const rows = [
      {
        id: 'r1',
        assignee: '示範木作',
        plannedStart: '2026-11-23',
        plannedEnd: '2026-12-12',
      },
      {
        id: 'r2',
        assignee: '示範水電',
        plannedStart: '2026-11-26',
        plannedEnd: '2026-12-02',
      },
    ];
    const other = [
      {
        案號: '658',
        案場名稱: '他案A',
        '負責人/工班': '示範木作',
        預計開始日: '2026-11-28',
        預計完成日: '2026-12-01',
      },
      {
        案號: 'demo-gantt',
        '負責人/工班': '示範木作',
        預計開始日: '2026-11-23',
        預計完成日: '2026-12-12',
      },
    ];
    const map = detectAssigneeConflicts(rows, other, { currentProjectId: 'demo-gantt' });
    expect(map.get('r1').hasConflict).toBe(true);
    expect(map.get('r1').tooltip).toContain('案 658');
    expect(map.get('r1').hits[0].projectName).toBe('他案A');
    expect(map.get('r2').hasConflict).toBe(false);
  });
});

describe('依師傅看全部案件', () => {
  it('按師傅分組排序，並標 readOnly', () => {
    const rows = buildAssigneeViewRows([
      {
        projectId: '658',
        projectName: '案658',
        schedule: [
          {
            '負責人/工班': '乙班',
            工種: '油漆',
            任務項目: '油漆',
            預計開始日: '2026-12-01',
            預計完成日: '2026-12-03',
          },
        ],
      },
      {
        projectId: '752',
        projectName: '案752',
        schedule: [
          {
            '負責人/工班': '甲班',
            工種: '木作',
            任務項目: '木作',
            預計開始日: '2026-11-20',
            預計完成日: '2026-11-25',
          },
          {
            '負責人/工班': '乙班',
            工種: '水電',
            任務項目: '水電',
            預計開始日: '2026-11-26',
            預計完成日: '2026-11-28',
          },
        ],
      },
    ]);
    expect(rows.every((r) => r.readOnly)).toBe(true);
    expect(rows.map((r) => r.assignee)).toEqual(['乙班', '乙班', '甲班']);
    expect(rows[0].projectId).toBe('752'); // 乙班較早那筆
    const headers = assigneeGroupHeaders(rows);
    expect(headers.get(rows[0].id)).toBe('乙班');
    expect(headers.has(rows[1].id)).toBe(false);
    expect(headers.get(rows[2].id)).toBe('甲班');
  });

  it('略過沒師傅或沒日期的列', () => {
    const rows = buildAssigneeViewRows([
      {
        projectId: '1',
        schedule: [
          { '負責人/工班': '', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' },
          { '負責人/工班': '有人', 預計開始日: '', 預計完成日: '2026-01-02' },
        ],
      },
    ]);
    expect(rows).toEqual([]);
  });
});
