const { test, expect } = require('@playwright/test');

const PREVIEW =
  '/LP_LayoutPlanner?lpPreview=1&lpFixture=e2e/fixtures/lp-split-drag-open.json';

async function readCabLogicalPos(page, id) {
  return page.evaluate((cabId) => {
    const el = document.getElementById(cabId);
    if (!el) return null;
    return {
      x: parseFloat(el.style.left),
      y: parseFloat(el.style.top),
    };
  }, id);
}

test.describe('正式版畫布縮放 2D 拖曳', () => {
  test('縮放下小拖曳不應彈飛（GB-91 座標／MTV 回歸）', async ({ page }) => {
    test.setTimeout(120_000);

    await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const cab = page.locator('#drag-probe-cab');
    await expect(cab).toBeVisible({ timeout: 30_000 });
    await cab.scrollIntoViewIfNeeded();

    const zoomIn = page.locator('#zoom-in-btn');
    for (let i = 0; i < 6; i += 1) {
      await zoomIn.click();
    }
    await expect(page.locator('#zoom-level-display')).toContainText('160');
    await page.waitForTimeout(400);

    const before = await readCabLogicalPos(page, 'drag-probe-cab');
    expect(before).toBeTruthy();

    const box = await cab.boundingBox();
    expect(box).toBeTruthy();

    const dxScreen = 55;
    const dyScreen = 35;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(cx + dxScreen, cy + dyScreen, { steps: 12 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);

    const after = await readCabLogicalPos(page, 'drag-probe-cab');
    const dx = after.x - before.x;
    const dy = after.y - before.y;

    expect(dx, '拖曳不應彈飛到數百公分').toBeLessThan(200);
    expect(dy, '拖曳不應彈飛到數百公分').toBeLessThan(200);
    expect(dx, '應隨滑鼠向右移動').toBeGreaterThan(8);
    expect(dy, '應隨滑鼠向下移動').toBeGreaterThan(5);
    expect(Math.hypot(dx, dy), '總位移應介於小拖曳合理範圍').toBeLessThan(160);
  });
});