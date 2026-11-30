import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createGanttController } from '../ganttController.js';
import { getDemoSchedule, getDemoOverview, getDemoHolidays } from '../demoData.js';
import {
  buildClientProgressExport,
  clientPayloadForbiddenToken,
  formatClientProgressText,
} from '../../gantt-engine/src/index.js';
import {
  prepareClientExport,
  buildPrintHtml,
  printClientProgress,
} from '../clientExportActions.js';

describe('階段5 UI：客人版匯出', () => {
  let mount;

  beforeEach(() => {
    document.body.innerHTML = '<div id="m"></div>';
    mount = document.getElementById('m');
  });

  it('開啟客人版面板：不含師傅名／成本／內部備註', () => {
    const dirty = getDemoSchedule().map((row, i) =>
      i === 0
        ? { ...row }
        : {
            ...row,
            '負責人/工班': '王師傅密名',
            備註: '內部備註機密ABC',
            成本: 99999,
          }
    );

    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: dirty,
      holidays: getDemoHolidays(),
    });

    expect(mount.querySelector('[data-testid="gantt-client-export"]')).toBeTruthy();
    c.openClientExportForTest();

    const overlay = mount.querySelector('[data-testid="gantt-client-export-overlay"]');
    expect(overlay).toBeTruthy();
    const panelText = overlay.textContent || '';
    expect(panelText).toContain('施工進度表（客人版）');
    expect(panelText).toContain('木作');
    expect(panelText).not.toContain('王師傅密名');
    expect(panelText).not.toContain('內部備註機密ABC');
    expect(panelText).not.toContain('99999');
    expect(panelText).not.toContain('內部備註勿給客人');
    expect(panelText).not.toContain('12345');
    expect(panelText).toMatch(/不含師傅|不會自動上傳/);

    const payload = c.getClientExportPayloadForTest();
    expect(clientPayloadForbiddenToken(payload)).toBe('');
    const text = formatClientProgressText(payload);
    expect(text).not.toContain('王師傅密名');
    expect(text).not.toContain('內部備註機密ABC');
  });

  it('分享失敗時改走剪貼簿；不發 LINE、保留預覽（Codex P2）', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });

    c.simulateBackgroundCrossLoadPaintForTest({ withFakePreview: true });
    expect(mount.querySelector('[data-testid="gantt-preview"]')).toBeTruthy();

    c.openClientExportForTest();
    await c.runClientExportShareForTest();

    expect(writeText).toHaveBeenCalled();
    const pasted = writeText.mock.calls[0][0];
    expect(pasted).toContain('施工進度表（客人版）');
    expect(pasted).not.toContain('內部備註勿給客人');
    expect(pasted).not.toContain('12345');
    expect(mount.querySelector('[data-testid="gantt-preview"]')).toBeTruthy();
    expect(mount.querySelector('[data-testid="gantt-status"]')?.textContent).toMatch(
      /剪貼簿|分享/
    );
  });

  it('列印 HTML 與 payload 同樣淨化', () => {
    const rows = [
      {
        id: '1',
        trade: '油漆',
        name: '面漆',
        assignee: '陳師傅',
        note: '秘密備註',
        cost: 50,
        plannedStart: '2026-12-01',
        plannedEnd: '2026-12-02',
        status: '未完成',
        phase: '表面',
      },
    ];
    const { payload, text } = prepareClientExport(rows, {
      projectId: '1',
      projectName: '案A',
    });
    expect(clientPayloadForbiddenToken(payload)).toBe('');
    expect(text).not.toContain('陳師傅');
    expect(text).not.toContain('秘密備註');
    expect(text).not.toContain('50');

    const html = buildPrintHtml(payload);
    expect(html).toContain('油漆');
    expect(html).not.toContain('陳師傅');
    expect(html).not.toContain('秘密備註');
    expect(html).not.toMatch(/>\s*50\s*</);
    expect(html).not.toContain('"cost"');
  });

  it('列印保留 window handle：不傳 noopener、清 opener 後再寫入／print（Codex P2）', () => {
    const { payload } = prepareClientExport(
      [
        {
          id: '1',
          trade: '油漆',
          name: '面漆',
          plannedStart: '2026-12-01',
          plannedEnd: '2026-12-02',
          status: '未完成',
          phase: '表面',
        },
      ],
      { projectId: '1', projectName: '案A' }
    );

    const fakeWin = {
      opener: { marker: 'parent' },
      document: {
        open: vi.fn(),
        write: vi.fn(),
        close: vi.fn(),
      },
      focus: vi.fn(),
      print: vi.fn(),
    };
    const openFn = vi.fn(() => fakeWin);

    const res = printClientProgress(payload, { openFn });
    expect(res).toEqual({ ok: true });
    expect(openFn).toHaveBeenCalledTimes(1);
    expect(openFn.mock.calls[0][0]).toBe('');
    expect(openFn.mock.calls[0][1]).toBe('_blank');
    // 第三參數不可含 noopener（會讓瀏覽器回傳 null）
    expect(openFn.mock.calls[0][2]).toBeUndefined();
    expect(fakeWin.opener).toBeNull();
    expect(fakeWin.document.write).toHaveBeenCalled();
    const written = fakeWin.document.write.mock.calls[0][0];
    expect(written).toContain('施工進度表（客人版）');
    expect(written).toContain('油漆');
    expect(fakeWin.print).toHaveBeenCalled();

    const blocked = printClientProgress(payload, { openFn: () => null });
    expect(blocked).toEqual({ ok: false, reason: 'popup-blocked' });
  });

  it('buildClientProgressExport 對示範資料不含禁止鍵', () => {
    const payload = buildClientProgressExport(
      // 直接塞污染列
      [
        {
          id: 'x',
          phase: 'a',
          trade: '木作',
          name: '主體',
          assignee: '示範木作',
          note: '內部',
          cost: 1,
          plannedStart: '2026-11-20',
          plannedEnd: '2026-11-22',
          status: '施工中',
        },
      ],
      { projectId: 'demo', exportedAt: '2026-12-01' }
    );
    expect(clientPayloadForbiddenToken(payload)).toBe('');
    expect(payload.rows[0]).not.toHaveProperty('assignee');
  });
});
