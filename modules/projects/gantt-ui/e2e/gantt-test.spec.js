import { test, expect } from '@playwright/test';

/** 右側 resize 把手拖曳（Playwright mouse 需對準 handle，並先捲入視窗） */
async function dragGanttBarResizeRight(page, bar, extendPx = 96) {
  await bar.scrollIntoViewIfNeeded();
  const handle = bar.locator('[data-handle="right"]');
  const hb = await handle.boundingBox();
  const y = hb ? hb.y + hb.height / 2 : null;
  const startX = hb ? hb.x + hb.width / 2 : null;
  if (hb && y != null && startX != null) {
    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(startX + extendPx, y, { steps: 12 });
    await page.mouse.up();
    return;
  }
  const box = await bar.boundingBox();
  expect(box).toBeTruthy();
  const cy = box.y + box.height / 2;
  const sx = box.x + box.width - 4;
  await page.mouse.move(sx, cy);
  await page.mouse.down();
  await page.mouse.move(sx + extendPx, cy, { steps: 12 });
  await page.mouse.up();
}

/**
 * 載入後主區會捲到「今天」；長條中心或右緣常在可視區外，Playwright 依螢幕座標點擊會 miss。
 * 先捲主區再取主區內可見的拖曳起點（對齊 ganttInteraction 邊緣 10px 判 resize）。
 */
async function mouseDragGanttBar(page, bar, { mode = 'move', deltaPx = 96, steps = 8 } = {}) {
  await bar.scrollIntoViewIfNeeded();
  const coords = await bar.evaluate(
    (el, { mode, deltaPx }) => {
      const main = el.closest('.gantt-main');
      if (!main) return null;
      let r = el.getBoundingClientRect();
      const m = main.getBoundingClientRect();
      const centerX = r.left + r.width / 2;
      if (centerX < m.left + 24 || centerX > m.right - 24) {
        const absLeft = r.left - m.left + main.scrollLeft;
        main.scrollLeft = Math.max(0, absLeft - 60);
        r = el.getBoundingClientRect();
      }
      const y = r.top + r.height / 2;
      let startX;
      if (mode === 'resize-right') {
        startX = Math.min(r.right - 3, m.right - 20);
        startX = Math.max(startX, r.left + 12);
      } else if (mode === 'resize-left') {
        startX = Math.max(r.left + 3, m.left + 20);
        startX = Math.min(startX, r.right - 12);
      } else {
        const ideal = r.left + r.width / 2;
        startX = Math.min(Math.max(ideal, m.left + 8), m.right - 8);
        startX = Math.min(Math.max(startX, r.left + 4), Math.max(r.left + 4, r.right - 4));
      }
      const endX = mode === 'resize-left' ? startX - deltaPx : startX + deltaPx;
      return { startX, startY: y, endX, endY: y };
    },
    { mode, deltaPx }
  );
  expect(coords).toBeTruthy();
  await page.mouse.move(coords.startX, coords.startY);
  await page.mouse.down();
  await page.mouse.move(coords.endX, coords.endY, { steps });
  await page.mouse.up();
}

/**
 * 關鍵流程驗收（?ganttTest=1&demo=1）
 * 拖曳改期／前置連動／Undo·Redo／撞期紅框／客人版匯出／讀取失敗擋存
 */
test.describe('關鍵流程補強', () => {
  test('拖曳改期並套用後左欄日期改變', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    // 關閉連動，只驗本列改期
    await page.getByTestId('gantt-dep-cascade-off').click();

    const woodRow = page
      .locator('.gantt-side-row')
      .filter({ has: page.locator('.trade-name', { hasText: '木作工程' }) });
    const before = (await woodRow.getByTestId('gantt-date-range').innerText()).trim();
    expect(before).toBe('11/23–12/12');

    // 木作主體：多天條、既有拖曳測穩定
    const bar = page.getByTestId('gantt-bar').nth(3);
    await mouseDragGanttBar(page, bar);

    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('gantt-preview').getByRole('button', { name: '套用' }).click();
    await expect(page.getByTestId('gantt-preview')).toHaveCount(0);

    const after = (await woodRow.getByTestId('gantt-date-range').innerText()).trim();
    expect(after).not.toBe(before);
  });

  test('前置連動順延：拖前置完成日後續跟著走', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-dep-cascade-on')).toHaveClass(/is-active/);

    const woodId = await page.locator('.gantt-side-row').nth(3).getAttribute('data-row-id');
    await page.locator('.gantt-side-row').nth(5).getByTestId('gantt-pred-select').selectOption(woodId);

    const paintBefore = (
      await page.locator('.gantt-side-row').nth(5).getByTestId('gantt-date-range').innerText()
    ).trim();

    const bar = page.getByTestId('gantt-bar').nth(3);
    await mouseDragGanttBar(page, bar, { mode: 'resize-right', deltaPx: 90, steps: 6 });
    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('gantt-preview')).toContainText(/連動|後續/);
    await page.getByTestId('gantt-preview').getByRole('button', { name: '套用' }).click();

    const paintAfter = (
      await page.locator('.gantt-side-row').nth(5).getByTestId('gantt-date-range').innerText()
    ).trim();
    expect(paintAfter).not.toBe(paintBefore);
  });

  test('Undo／Redo 可來回還原改期', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('gantt-dep-cascade-off').click();

    const woodRow = page
      .locator('.gantt-side-row')
      .filter({ has: page.locator('.trade-name', { hasText: '木作工程' }) });
    const original = (await woodRow.getByTestId('gantt-date-range').innerText()).trim();

    const bar = page.getByTestId('gantt-bar').nth(3);
    await mouseDragGanttBar(page, bar);
    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('gantt-preview').getByRole('button', { name: '套用' }).click();

    const changed = (await woodRow.getByTestId('gantt-date-range').innerText()).trim();
    expect(changed).not.toBe(original);

    await page.getByTestId('gantt-undo').click();
    await expect(page.getByTestId('gantt-status')).toContainText('復原');
    await expect(woodRow.getByTestId('gantt-date-range')).toHaveText(original);

    await page.getByTestId('gantt-redo').click();
    await expect(page.getByTestId('gantt-status')).toContainText('重做');
    await expect(woodRow.getByTestId('gantt-date-range')).toHaveText(changed);
  });

  test('撞期列紅框＋提示寫出他案', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-conflict-row').first()).toBeVisible({ timeout: 10000 });
    const tip = page.getByTestId('gantt-conflict-tip').first();
    await expect(tip).toContainText('demo-other-658');
    const conflictBar = page.locator('.gantt-bar-planned.is-conflict').first();
    await expect(conflictBar).toBeVisible();
    await expect(conflictBar).toHaveAttribute('data-conflict', '1');
    await expect(conflictBar).toHaveCSS('outline-color', 'rgb(220, 38, 38)');
  });

  test('客人版匯出隱藏師傅名／成本／備註', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('gantt-client-export').click();
    const overlay = page.getByTestId('gantt-client-export-overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay).toContainText('施工進度表（客人版）');
    await expect(overlay).toContainText(/不含師傅/);
    await expect(overlay).toContainText(/成本/);
    await expect(overlay).toContainText(/備註/);
    await expect(overlay).not.toContainText('內部備註勿給客人');
    await expect(overlay).not.toContainText('12345');
    await expect(overlay).not.toContainText('盧師傅');
    await expect(overlay).not.toContainText('示範木作');
    // 表頭／內容不應出現成本欄（提示文可提「成本」二字）
    await expect(overlay.locator('th', { hasText: '成本' })).toHaveCount(0);
    await expect(overlay.locator('td', { hasText: '成本' })).toHaveCount(0);
  });

  test('讀取失敗顯示正確文案且擋存檔、不是空排程', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('btn-fail-load').click();
    await expect(page.getByTestId('gantt-load-error')).toBeVisible();
    await expect(page.getByTestId('gantt-load-error')).toContainText('讀取排程失敗，不是沒有排程');
    await expect(page.getByTestId('gantt-empty')).toHaveCount(0);
    await expect(page.getByTestId('gantt-save')).toHaveCount(0);
    await expect(page.getByTestId('gantt-root')).toHaveCount(0);
  });
});

test.describe('甘特獨立測試頁', () => {
  test('示範案件可載入；模擬讀取失敗不顯示尚無排程', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-bar').first()).toBeVisible();

    await page.getByTestId('btn-fail-load').click();
    await expect(page.getByTestId('gantt-load-error')).toBeVisible();
    await expect(page.getByTestId('gantt-load-error')).toContainText('讀取排程失敗，不是沒有排程');
    await expect(page.getByTestId('gantt-empty')).toHaveCount(0);
    await expect(page.getByTestId('gantt-save')).toHaveCount(0);
  });

  test('模擬存檔失敗顯示沒有存成功', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('btn-fail-save').click();
    await expect(page.getByTestId('gantt-status')).toContainText('沒有存成功');
    await expect(page.getByTestId('gantt-status')).not.toContainText('已儲存');
  });

  test('電腦可拖整條並取消（Esc）', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-bar').first()).toBeVisible({ timeout: 15000 });
    const bar = page.getByTestId('gantt-bar').nth(3); // 木作
    await bar.scrollIntoViewIfNeeded();
    // 載入後會捲到「今天」；木作長條幾何中心可能落在主區左側外，改抓主區內可見點
    const point = await bar.evaluate((el) => {
      const main = el.closest('.gantt-main');
      if (!main) return null;
      let r = el.getBoundingClientRect();
      const m = main.getBoundingClientRect();
      const centerX = r.left + r.width / 2;
      if (centerX < m.left + 24 || centerX > m.right - 24) {
        const absLeft = r.left - m.left + main.scrollLeft;
        main.scrollLeft = Math.max(0, absLeft - 60);
        r = el.getBoundingClientRect();
      }
      const x = Math.min(
        Math.max(r.left + 48, m.left + 24),
        Math.min(r.right - 48, m.right - 24)
      );
      return { x, y: r.top + r.height / 2 };
    });
    expect(point).toBeTruthy();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 80, point.y, { steps: 5 });
    await expect(page.getByTestId('gantt-drag-tip')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);
    // 取消後不應留下預覽套用
    await expect(page.getByTestId('gantt-preview')).toHaveCount(0);
  });
});

test.describe('主控台甘特（新版）入口', () => {
  test('緊急關閉 ganttNew=0 時不出現切換列與甘特根節點', async ({ page }) => {
    await page.goto('/modules/projects/managementconsole.html?id=752&ganttNew=0');
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('gantt-test-toolbar')).toHaveCount(0);
    await expect(page.locator('#schedule-container .gantt-root')).toHaveCount(0);
  });

  test('示範測試頁仍可獨立開啟', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-bar').first()).toBeVisible();
  });
});

test.describe('套範本保護與手機長按', () => {
  test('已有排程時加入缺少工種不蓋既有日期', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    const before = await page.locator('.gantt-side-row').count();
    page.once('dialog', async (d) => {
      expect(d.message()).toContain('既有日期不改');
      await d.accept();
    });
    await page.getByRole('button', { name: '加入缺少的工種' }).click();
    await expect(page.locator('.gantt-side-row')).toHaveCount(before + 1);
    // 木作主體日期應仍為示範簡寫 11/23–12/12（撞期 tip 可能讓 trade-name 多 ⚠，故不用整段精確比對）
    const woodDates = page
      .locator('.gantt-side-row')
      .filter({ has: page.locator('.trade-name', { hasText: '木作工程' }) })
      .getByTestId('gantt-date-range');
    await expect(woodDates.first()).toHaveText('11/23–12/12');
  });

  test('觸控短滑不進拖拉；長按後可拖', async ({ browser }) => {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    // 多天無撞期列（水電）；1 天短條 CDP／touch 易移出命中區
    const bar = page.locator('.gantt-bar-planned:not([data-conflict="1"])').nth(3);
    await expect(bar).toBeVisible({ timeout: 15000 });
    await bar.scrollIntoViewIfNeeded();
    const box = await bar.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    // 短觸＝不應進入拖曳
    await page.touchscreen.tap(x, y);
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);

    // 長按：在元素上派發 touch pointer，等待 500ms+
    await bar.evaluate((el, pos) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          clientX: pos.x,
          clientY: pos.y,
          pointerType: 'touch',
          pointerId: 9,
          buttons: 1,
        })
      );
    }, { x, y });
    await page.waitForTimeout(560);
    await page.evaluate((pos) => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: pos.x + 70,
          clientY: pos.y,
          pointerType: 'touch',
          pointerId: 9,
          buttons: 1,
        })
      );
    }, { x, y });
    await expect(page.getByTestId('gantt-drag-tip')).toBeVisible({ timeout: 2000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);
    await context.close();
  });
});

test.describe('手機視口版面與工具列可讀性', () => {
  test('390×844 工具列按鈕有字且字色可辨；左欄不與時間軸交疊', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const toolbar = page.locator('.gantt-toolbar');
    const buttons = toolbar.locator('button:not([disabled])');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(3);

    for (let i = 0; i < count; i++) {
      const btn = buttons.nth(i);
      const text = (await btn.innerText()).trim();
      expect(text.length).toBeGreaterThan(0);
      const colors = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, backgroundColor: s.backgroundColor };
      });
      const same =
        colors.color === colors.backgroundColor ||
        (colors.color === 'rgb(255, 255, 255)' && colors.backgroundColor === 'rgba(0, 0, 0, 0)');
      expect(same).toBe(false);
    }

    const layout = await page.evaluate(() => {
      const side = document.querySelector('.gantt-sidebar');
      const main = document.querySelector('[data-testid="gantt-main"]');
      if (!side || !main) return null;
      const sr = side.getBoundingClientRect();
      const mr = main.getBoundingClientRect();
      const gap = mr.left - sr.right;
      const overlap =
        Math.min(sr.right, mr.right) - Math.max(sr.left, mr.left);
      return {
        sideWidth: sr.width,
        gap,
        overlap,
        gridCols: getComputedStyle(document.querySelector('.gantt-body')).gridTemplateColumns,
      };
    });
    expect(layout).toBeTruthy();
    expect(layout.sideWidth).toBeLessThanOrEqual(140);
    expect(layout.overlap).toBeLessThanOrEqual(1);
    expect(layout.gap).toBeGreaterThanOrEqual(-1);

    await context.close();
  });

  test('手機左欄日期唯讀；狀態膠囊可點循環；無編日期展開', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    await expect(page.locator('input[type="date"]')).toHaveCount(0);
    await expect(page.locator('.gantt-side-expand')).toHaveCount(0);
    await expect(page.getByText('編日期')).toHaveCount(0);

    const firstRow = page.locator('.gantt-side-row').first();
    await expect(firstRow.getByTestId('gantt-date-range')).toBeVisible();
    const badge = firstRow.getByTestId('gantt-status-badge');
    await expect(badge).toBeVisible();
    const before = (await badge.innerText()).trim();
    await badge.click();
    await expect(badge).not.toHaveText(before);
    await context.close();
  });
});

test.describe('手機水平捲與列內容完整', () => {
  test('390×844 水平滑桿可見；拖滑桿或按 ▶ 會改 scrollLeft', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const hscroll = page.getByTestId('gantt-hscroll');
    await expect(hscroll).toBeVisible();

    const before = await page.evaluate(() => {
      const main = document.querySelector('[data-testid="gantt-main"]');
      return main ? main.scrollLeft : 0;
    });

    await page.locator('[data-gantt-hscroll="right"]').tap();
    await page.waitForTimeout(200);

    const afterBtn = await page.evaluate(() => {
      const main = document.querySelector('[data-testid="gantt-main"]');
      return main ? main.scrollLeft : 0;
    });
    expect(afterBtn).toBeGreaterThan(before);

    const changedByRange = await page.evaluate(() => {
      const main = document.querySelector('[data-testid="gantt-main"]');
      const range = document.querySelector('[data-gantt-hscroll="range"]');
      if (!main || !range) return { ok: false, reason: 'missing' };
      const max = Number(range.max) || 0;
      const target = Math.min(max, Math.max(0, Math.round(max * 0.25)));
      const prev = main.scrollLeft;
      range.value = String(target);
      range.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        ok: Math.abs(main.scrollLeft - target) <= 8 || Math.abs(main.scrollLeft - prev) > 1,
        scrollLeft: main.scrollLeft,
        target,
      };
    });
    expect(changedByRange.ok).toBe(true);

    await context.close();
  });

  test('390×844 工種列四項元素不超出列框', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const fits = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.gantt-side-row')];
      return rows.every((row) => {
        const box = row.getBoundingClientRect();
        const selectors = ['.trade-name', '.days-meta', '[data-testid="gantt-date-range"]', '[data-testid="gantt-status-badge"]'];
        return selectors.every((sel) => {
          const el = row.querySelector(sel);
          if (!el || el.offsetParent === null) return false;
          const r = el.getBoundingClientRect();
          const pad = 2;
          return (
            r.top >= box.top - pad &&
            r.bottom <= box.bottom + pad &&
            r.left >= box.left - pad &&
            r.right <= box.right + pad
          );
        });
      });
    });
    expect(fits).toBe(true);

    await context.close();
  });

  test('手機手指水平滑時間軸會改 scrollLeft', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const main = page.locator('[data-testid="gantt-main"]');
    const box = await main.boundingBox();
    expect(box).toBeTruthy();
    const startX = box.x + box.width * 0.65;
    const endX = box.x + box.width * 0.25;
    const y = box.y + 120;

    await main.evaluate((el) => {
      el.scrollLeft = Math.min(el.scrollWidth, 480);
    });
    const before = await main.evaluate((el) => el.scrollLeft);
    expect(before).toBeGreaterThan(40);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(startX), y: Math.round(y) }],
    });
    for (let i = 1; i <= 8; i++) {
      const x = startX + ((endX - startX) * i) / 8;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);

    const after = await main.evaluate((el) => el.scrollLeft);
    expect(Math.abs(after - before)).toBeGreaterThan(8);

    await context.close();
  });

  test('手機長按甘特條出現拖曳高亮；左右把手可進拖拉', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    // 用多天無撞期列（水電）；避開撞期紅框，也避開 1 天短條易移出命中區
    const bar = page.locator('.gantt-bar-planned:not([data-conflict="1"])').nth(3);
    await expect(bar).toBeVisible({ timeout: 15000 });
    await bar.evaluate((el) => {
      const r = el.getBoundingClientRect();
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
          pointerType: 'touch',
          pointerId: 42,
          buttons: 1,
        })
      );
    });
    await expect(bar).toHaveClass(/is-press-pending/, { timeout: 1500 });
    await page.waitForTimeout(560);
    await expect(bar).toHaveClass(/is-dragging/);
    await expect(page.getByTestId('gantt-drag-tip')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);

    const handle = bar.locator('.gantt-handle.right');
    const handleBox = await handle.boundingBox();
    await handle.evaluate(
      (el, pos) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            clientX: pos.x,
            clientY: pos.y,
            pointerType: 'touch',
            pointerId: 43,
            buttons: 1,
          })
        );
      },
      { x: handleBox.x + 6, y: handleBox.y + handleBox.height / 2 }
    );
    await page.waitForTimeout(320);
    await expect(bar).toHaveClass(/is-dragging/);
    await page.keyboard.press('Escape');

    await context.close();
  });
});

test.describe('第三輪手機觸控（CDP）保留', () => {
  test('390×844 未捲頁時水平滑桿 y+height 在視窗內', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const check = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="gantt-hscroll"]');
      if (!el || el.hidden) return { ok: false, reason: 'hscroll-missing' };
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      return {
        ok: r.top >= -1 && r.bottom <= vh + 1,
        top: r.top,
        bottom: r.bottom,
        vh,
      };
    });
    expect(check.ok, JSON.stringify(check)).toBe(true);

    await context.close();
  });

  test('長按甘特條 600ms 右移 90px：主區不捲、有預覽、約 2 天', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    // 多天無撞期（水電）；1 天短條在 CDP touch 無 pointer capture 時移出命中區→delta=0
    const bar = page.locator('.gantt-bar-planned:not([data-conflict="1"])').nth(3);
    await expect(bar).toBeVisible({ timeout: 15000 });
    await bar.scrollIntoViewIfNeeded();
    const box = await bar.boundingBox();
    expect(box).toBeTruthy();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    const main = page.locator('[data-testid="gantt-main"]');
    const scrollBefore = await main.evaluate((el) => el.scrollLeft);
    const leftBefore = await bar.evaluate((el) => {
      const m = el.style.left?.match(/^([\d.]+)px$/);
      return m ? Number(m[1]) : el.offsetLeft;
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
    });
    await page.waitForTimeout(600);
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const nx = x + (90 * i) / steps;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(nx), y: Math.round(y) }],
      });
      await page.waitForTimeout(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);

    const scrollAfter = await main.evaluate((el) => el.scrollLeft);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(3);

    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 3000 });

    const leftAfter = await bar.evaluate((el) => {
      const m = el.style.left?.match(/^([\d.]+)px$/);
      return m ? Number(m[1]) : el.offsetLeft;
    });
    const pxMoved = leftAfter - leftBefore;
    expect(pxMoved).toBeGreaterThanOrEqual(70);
    expect(pxMoved).toBeLessThanOrEqual(100);

    await context.close();
  });

  test('固定列高時每列左欄與時間列 top／height 誤差 ≤1px', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(200);

    const align = await page.evaluate(() => {
      const sides = [...document.querySelectorAll('.gantt-side-row')];
      const gantts = [...document.querySelectorAll('.gantt-row')];
      if (sides.length < 2 || gantts.length < 2) {
        return { ok: false, reason: 'not-enough-rows' };
      }
      let maxTopDiff = 0;
      let maxHeightDiff = 0;
      const rows = sides.map((s, i) => {
        const sr = s.getBoundingClientRect();
        const gr = gantts[i].getBoundingClientRect();
        const topDiff = Math.abs(sr.top - gr.top);
        const heightDiff = Math.abs(sr.height - gr.height);
        maxTopDiff = Math.max(maxTopDiff, topDiff);
        maxHeightDiff = Math.max(maxHeightDiff, heightDiff);
        return { i, topDiff, heightDiff };
      });
      return {
        ok: maxTopDiff <= 1 && maxHeightDiff <= 1,
        maxTopDiff,
        maxHeightDiff,
        rows,
      };
    });
    expect(align.ok, JSON.stringify(align)).toBe(true);

    await context.close();
  });
});

test.describe('第四輪：日期唯讀、自由重疊、手機驗收', () => {
  test('390×844：無 date 輸入、首屏 hscroll、0 console/pageerror', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    await expect(page.locator('input[type="date"]')).toHaveCount(0);
    await expect(page.getByTestId('gantt-hscroll')).toBeVisible();

    const hscrollInView = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="gantt-hscroll"]');
      if (!el || el.hidden) return false;
      const r = el.getBoundingClientRect();
      return r.top >= -1 && r.bottom <= window.innerHeight + 1;
    });
    expect(hscrollInView).toBe(true);

    expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
    expect(pageErrors, pageErrors.join('\n')).toEqual([]);

    await context.close();
  });

  test('不連動可重疊：拖丈量到木作區間可套用且無錯誤', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    // 階段 2：連動預設開 → 先切「不連動」再測重疊拖曳
    await page.getByTestId('gantt-dep-cascade-off').click();
    await expect(page.getByTestId('gantt-dep-cascade-off')).toHaveClass(/is-active/);

    // 丈量列（index 2；前面多了假日錨點）往左拖到木作區間附近
    // 短條常貼在左欄邊緣：不 scrollIntoView 時 boundingBox 仍有值，但點擊會打到左欄
    const bar = page.getByTestId('gantt-bar').nth(2);
    await mouseDragGanttBar(page, bar, { mode: 'move', deltaPx: -96 });

    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('gantt-preview')).toContainText('不連動');
    await expect(page.locator('.overlap-item')).toHaveCount(0);
    await expect(page.locator('input[type="date"]')).toHaveCount(0);
    await expect(page.getByTestId('gantt-nudge-minus')).toBeVisible();
    await expect(page.getByTestId('gantt-nudge-plus')).toBeVisible();

    await page.getByTestId('gantt-preview').getByRole('button', { name: '套用' }).click();
    await expect(page.getByTestId('gantt-preview')).toHaveCount(0);
    const status = page.getByTestId('gantt-status');
    await expect(status).not.toContainText('錯誤');
    await expect(status).not.toContainText('失敗');
  });

  test('長按拖曳無 pointercancel；scrollLeft 不被捲走', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    const bar = page.locator('.gantt-bar-planned:not([data-conflict="1"])').nth(3);
    await expect(bar).toBeVisible({ timeout: 15000 });
    await bar.scrollIntoViewIfNeeded();
    const box = await bar.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    const main = page.locator('[data-testid="gantt-main"]');
    const scrollBefore = await main.evaluate((el) => el.scrollLeft);

    let sawPointerCancel = false;
    await page.evaluate(() => {
      window.__ganttCancelCount = 0;
      document.addEventListener(
        'pointercancel',
        () => {
          window.__ganttCancelCount += 1;
        },
        true
      );
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
    });
    await page.waitForTimeout(600);
    for (let i = 1; i <= 5; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(x + 18 * i), y: Math.round(y) }],
      });
      await page.waitForTimeout(25);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);

    sawPointerCancel = await page.evaluate(() => window.__ganttCancelCount > 0);
    const scrollAfter = await main.evaluate((el) => el.scrollLeft);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(3);
    expect(sawPointerCancel).toBe(false);
    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 3000 });

    await context.close();
  });

  test('連動後續任務預設開；可切到不連動', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-cascade-toggle')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-dep-cascade-on')).toHaveClass(/is-active/);
    await page.getByTestId('gantt-dep-cascade-off').click();
    await expect(page.getByTestId('gantt-dep-cascade-off')).toHaveClass(/is-active/);
    await expect(page.getByTestId('gantt-dep-cascade-on')).not.toHaveClass(/is-active/);
  });
});

test.describe('階段2：前置依賴與 Undo/Redo', () => {
  test('可設前置、顯示連線；循環依賴擋下', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    // 油漆（index 5）設前置＝木作（index 3）
    const paintPred = page.locator('.gantt-side-row').nth(5).getByTestId('gantt-pred-select');
    const woodId = await page.locator('.gantt-side-row').nth(3).getAttribute('data-row-id');
    await paintPred.selectOption(woodId);
    await expect(page.getByTestId('gantt-status')).toContainText('前置');
    await expect(page.getByTestId('gantt-dep-svg').locator('path.gantt-dep-path')).toHaveCount(1);

    // 木作再設前置＝油漆 → 循環
    const woodPred = page.locator('.gantt-side-row').nth(3).getByTestId('gantt-pred-select');
    const paintId = await page.locator('.gantt-side-row').nth(5).getAttribute('data-row-id');
    await woodPred.selectOption(paintId);
    await expect(page.getByTestId('gantt-status')).toContainText('循環');
  });

  test('連動順延後可多步復原／重做；切換案件清歷史', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const woodId = await page.locator('.gantt-side-row').nth(3).getAttribute('data-row-id');
    const paintPred = page.locator('.gantt-side-row').nth(5).getByTestId('gantt-pred-select');
    await paintPred.selectOption(woodId);

    // 清潔在系統櫃之後（index 7；階段4示範排程多了系統櫃）
    const cleanId = await page.locator('.gantt-side-row').nth(7).getAttribute('data-row-id');
    const paintId = await page.locator('.gantt-side-row').nth(5).getAttribute('data-row-id');
    await page.locator('.gantt-side-row').nth(7).getByTestId('gantt-pred-select').selectOption(paintId);

    const paintRangeBefore = await page
      .locator('.gantt-side-row')
      .nth(5)
      .getByTestId('gantt-date-range')
      .innerText();

    // 拖木作右端延長並套用（連動整批算一步）
    const bar = page.getByTestId('gantt-bar').nth(3);
    await mouseDragGanttBar(page, bar, { mode: 'resize-right', deltaPx: 90, steps: 6 });
    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('gantt-preview').getByRole('button', { name: '套用' }).click();

    const paintRangeAfter = await page
      .locator('.gantt-side-row')
      .nth(5)
      .getByTestId('gantt-date-range')
      .innerText();
    expect(paintRangeAfter).not.toBe(paintRangeBefore);

    await expect(page.getByTestId('gantt-undo')).toBeEnabled();
    await page.getByTestId('gantt-undo').click();
    await expect(page.getByTestId('gantt-status')).toContainText('復原');
    // 連動整批復原：可能回到「套用前」或再退一步到「設前置前」；至少油漆日期應回到套用前
    const afterUndo = await page
      .locator('.gantt-side-row')
      .nth(5)
      .getByTestId('gantt-date-range')
      .innerText();
    expect(afterUndo).toBe(paintRangeBefore);

    await expect(page.getByTestId('gantt-redo')).toBeEnabled();
    await page.keyboard.press('Control+Shift+Z');
    await expect(page.getByTestId('gantt-status')).toContainText('重做');

    // 重新載入示範＝清空歷史
    await page.getByTestId('btn-demo').click();
    await expect(page.getByTestId('gantt-root')).toBeVisible();
    await expect(page.getByTestId('gantt-undo')).toBeDisabled();
    await expect(page.getByTestId('gantt-redo')).toBeDisabled();
    expect(cleanId).toBeTruthy();
  });
});

/**
 * 第五輪：左右列垂直精準對齊（桌面＋手機，含換行撐高）
 * 判定：每列 getBoundingClientRect top／height 誤差 ≤1px
 */
async function measureRowAlignment(page) {
  return page.evaluate(() => {
    const sides = [...document.querySelectorAll('.gantt-side-row')];
    const gantts = [...document.querySelectorAll('.gantt-row')];
    const pad = document.querySelector('.gantt-sidebar-pad');
    const timeline = document.querySelector('.gantt-timeline-header');
    if (!sides.length || sides.length !== gantts.length) {
      return { ok: false, reason: 'row-count-mismatch', sideCount: sides.length, ganttCount: gantts.length };
    }
    let maxTopDiff = 0;
    let maxHeightDiff = 0;
    const rows = sides.map((s, i) => {
      const sr = s.getBoundingClientRect();
      const gr = gantts[i].getBoundingClientRect();
      const topDiff = Math.abs(sr.top - gr.top);
      const heightDiff = Math.abs(sr.height - gr.height);
      maxTopDiff = Math.max(maxTopDiff, topDiff);
      maxHeightDiff = Math.max(maxHeightDiff, heightDiff);
      return { i, topDiff, heightDiff, sideH: sr.height, ganttH: gr.height };
    });
    const headerDiff =
      pad && timeline
        ? Math.abs(pad.getBoundingClientRect().bottom - timeline.getBoundingClientRect().bottom)
        : 0;
    maxTopDiff = Math.max(maxTopDiff, headerDiff);
    return {
      ok: maxTopDiff <= 1 && maxHeightDiff <= 1,
      maxTopDiff,
      maxHeightDiff,
      headerDiff,
      rows,
    };
  });
}

test.describe('階段4：叫料／進場前提醒', () => {
  test('示範頁顯示提醒清單；複製草稿只改狀態文案', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-reminder-panel')).toBeVisible();
    await expect(page.getByTestId('gantt-reminder-item').first()).toBeVisible();
    await expect(page.getByTestId('gantt-reminder-panel')).toContainText('木作叫料');
    await expect(page.getByTestId('gantt-reminder-panel')).toContainText('系統櫃');
    await expect(page.getByTestId('gantt-reminder-panel')).toContainText('盧師傅組裝');
    await expect(page.getByTestId('gantt-reminder-panel')).toContainText('不自動發 LINE');

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByTestId('gantt-reminder-copy').first().click();
    await expect(page.getByTestId('gantt-status')).toContainText(/複製|剪貼簿|失敗/);
  });
});

test.describe('階段5：客人版匯出＋手機觸控', () => {
  test('匯出客人版面板隱藏師傅／成本／內部備註；可關閉', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-client-export')).toBeVisible();
    await page.getByTestId('gantt-client-export').click();

    const overlay = page.getByTestId('gantt-client-export-overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay).toContainText('施工進度表（客人版）');
    await expect(overlay).toContainText('不含師傅');
    await expect(overlay).not.toContainText('內部備註勿給客人');
    await expect(overlay).not.toContainText('12345');
    await expect(overlay).not.toContainText('盧師傅');
    await expect(overlay).not.toContainText('示範木作');
    await expect(page.getByTestId('gantt-client-export-print')).toBeVisible();
    await expect(page.getByTestId('gantt-client-export-image')).toBeVisible();
    await expect(page.getByTestId('gantt-client-export-share')).toBeVisible();

    await page.getByTestId('gantt-client-export-close').click();
    await expect(page.getByTestId('gantt-client-export-overlay')).toHaveCount(0);
  });

  test('手機寬度：微調鈕與水平捲動觸控目標夠大', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const hBtn = page.locator('.gantt-hscroll-btn').first();
    await expect(hBtn).toBeVisible();
    const box = await hBtn.boundingBox();
    expect(box).toBeTruthy();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);

    const exportBtn = page.getByTestId('gantt-client-export');
    const exportBox = await exportBtn.boundingBox();
    expect(exportBox).toBeTruthy();
    expect(exportBox.height).toBeGreaterThanOrEqual(40);
  });
});

test.describe('階段3：撞期／假日／依師傅檢視', () => {
  test('示範頁：木作列紅框並寫出撞哪案；週末＋假日；避開假日預設關', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-conflict-row').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('gantt-conflict-tip').first()).toContainText('demo-other-658');
    await expect(page.getByTestId('gantt-conflict-tip').first()).toContainText('示範木作');
    const conflictBar = page.locator('.gantt-bar-planned.is-conflict').first();
    await expect(conflictBar).toBeVisible();
    await expect(conflictBar).toHaveCSS('outline-color', 'rgb(220, 38, 38)');
    // 時間軸可見週末＋國定假日名稱
    const holiday = page.getByTestId('gantt-holiday-day').first();
    await expect(holiday).toBeVisible();
    await expect(holiday.getByTestId('gantt-holiday-name')).toContainText(/中秋|國慶|元旦|春節/);
    await expect(page.getByTestId('gantt-weekend-day').first()).toBeVisible();
    await expect(page.getByTestId('gantt-avoid-holidays-off')).toHaveClass(/is-active/);
    await page.getByTestId('gantt-avoid-holidays-on').click();
    await expect(page.getByTestId('gantt-avoid-holidays-on')).toHaveClass(/is-active/);
    await expect(page.getByTestId('gantt-status')).toContainText(/避開假日/);
  });

  test('依師傅看全部案件：只讀、不可拖日期；可切回本案件', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('gantt-view-assignee').click();
    await expect(page.getByTestId('gantt-root')).toHaveAttribute('data-view-mode', 'assignee');
    await expect(page.getByTestId('gantt-readonly-badge')).toBeVisible();
    await expect(page.getByTestId('gantt-save')).toHaveCount(0);
    await expect(page.getByTestId('gantt-assignee-group').first()).toBeVisible();
    await expect(page.locator('.gantt-handle')).toHaveCount(0);

    const bar = page.getByTestId('gantt-bar').first();
    const box = await bar.boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, { steps: 4 });
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);
    await page.mouse.up();

    await page.getByTestId('gantt-view-project').click();
    await expect(page.getByTestId('gantt-root')).toHaveAttribute('data-view-mode', 'project');
    await expect(page.getByTestId('gantt-save')).toBeVisible();
  });

  test('預設仍本案件編輯；緊急 ganttNew=0 不受影響', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toHaveAttribute('data-view-mode', 'project');
    await page.goto('/modules/projects/managementconsole.html?id=752&ganttNew=0');
    await page.waitForTimeout(1200);
    await expect(page.getByTestId('gantt-test-toolbar')).toHaveCount(0);
  });
});

test.describe('第五輪：左右列垂直對齊 ≤1px', () => {
  test('桌面 1280×800：表頭＋每列 top／height ≤1px；換行撐高後仍對齊', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(300);

    const base = await measureRowAlignment(page);
    expect(base.ok, JSON.stringify(base)).toBe(true);

    // 模擬展開／換行：撐高第一列，ResizeObserver 應再同步
    await page.evaluate(() => {
      const first = document.querySelector('.gantt-side-row .gantt-side-primary');
      if (!first) return;
      const extra = document.createElement('div');
      extra.style.cssText = 'font-size:12px;line-height:1.35;margin-top:4px;color:#78716c';
      extra.textContent = '（測試展開換行）額外說明讓這一列變高，右側色條列須跟著對齊';
      first.appendChild(extra);
    });
    await page.waitForTimeout(250);

    const after = await measureRowAlignment(page);
    expect(after.ok, JSON.stringify(after)).toBe(true);
    expect(after.rows[0].sideH).toBeGreaterThan(base.rows[0].sideH);

    await context.close();
  });

  test('手機 390×844：每列 top／height ≤1px；換行撐高後仍對齊', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(300);

    const base = await measureRowAlignment(page);
    expect(base.ok, JSON.stringify(base)).toBe(true);

    await page.evaluate(() => {
      const first = document.querySelector('.gantt-side-row .gantt-side-primary');
      if (!first) return;
      const extra = document.createElement('div');
      extra.style.cssText = 'font-size:11px;line-height:1.3;margin-top:4px;color:#78716c';
      extra.textContent = '（測試展開）手機列變高仍須左右對齊';
      first.appendChild(extra);
    });
    await page.waitForTimeout(250);

    const after = await measureRowAlignment(page);
    expect(after.ok, JSON.stringify(after)).toBe(true);
    expect(after.rows[0].sideH).toBeGreaterThan(base.rows[0].sideH);

    await context.close();
  });
});
