const path = require('path');
const { test, expect } = require('@playwright/test');

const V17_BASE = process.env.GB91_V17_URL || 'http://127.0.0.1:8777';
const FIXTURE = path.join(__dirname, 'fixtures', 'lp-split-drag-open.json');

test.describe('v17 studio split 2D drag', () => {
  test('雙視窗縮放下拖曳量與滑鼠位移一致（無 MTV 彈飛）', async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });
    const page = await context.newPage();

    await page.goto(`${V17_BASE}/LP_LayoutPlanner.html?lpPreview=1&v=gb91-split-e2e`, {
      waitUntil: 'domcontentloaded',
      timeout: 120000,
    });
    await page.waitForFunction(() => window.__LP_STUDIO__, { timeout: 120000 });

    await page.locator('#layout-upload').setInputFiles(FIXTURE);
    await page.waitForFunction(
      () => window.__LP_STUDIO__.getSnapshot().placedCabinets.some((c) => c.id === 'drag-probe-cab'),
      { timeout: 30000 },
    );

    await page.click('#ux-view-switch [data-view="split"]');
    await page.waitForFunction(() => document.body.classList.contains('lp-split-mode'), {
      timeout: 30000,
    });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__LP_STUDIO__.setSnapEnabled(false));

    const cab = page.locator('#drag-probe-cab');
    await cab.scrollIntoViewIfNeeded();
    await expect(cab).toBeVisible({ timeout: 15000 });

    const before = await page.evaluate(() => {
      const cab = window.__LP_STUDIO__.getSnapshot().placedCabinets.find((c) => c.id === 'drag-probe-cab');
      return { x: cab.x, y: cab.y };
    });
    const box = await cab.boundingBox();
    expect(box).toBeTruthy();

    const dxScreen = 55;
    const dyScreen = 35;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dxScreen, cy + dyScreen, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(300);

    const after = await page.evaluate(() => {
      const cab = window.__LP_STUDIO__.getSnapshot().placedCabinets.find((c) => c.id === 'drag-probe-cab');
      return { x: cab.x, y: cab.y };
    });

    const dx = after.x - before.x;
    const dy = after.y - before.y;

    // GB-91 回歸：舊版在縮放下 ~55×35px 螢幕拖曳會跳到 ~280×440 邏輯公分
    expect(dx, '拖曳不應彈飛到數百公分').toBeLessThan(200);
    expect(dy, '拖曳不應彈飛到數百公分').toBeLessThan(200);
    expect(dx, '應隨滑鼠向右移動').toBeGreaterThan(8);
    expect(dy, '應隨滑鼠向下移動').toBeGreaterThan(5);
    expect(Math.hypot(dx, dy), '總位移應介於滑鼠小拖曳合理範圍').toBeLessThan(160);

    await context.close();
  });
});