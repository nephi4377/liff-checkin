const { test, expect } = require('@playwright/test');
const {
  PREVIEW_SPLIT_FIXTURE,
  readCabLogicalPos,
  readViewScale,
  setZoomPercent,
  panCanvasWrapper,
  dragCabinetByScreenDelta,
  exportRoundTripStudioFields,
} = require('./lp-drag-precision.helpers.cjs');

const ZOOM_CASES = [
  { label: '100%', percent: 100, pan: { left: 0, top: 0 } },
  { label: '160%', percent: 160, pan: { left: 420, top: 280 } },
  { label: '200%', percent: 200, pan: { left: 520, top: 320 } },
];

const DX_SCREEN = 48;
const DY_SCREEN = 32;
const LOGICAL_TOLERANCE_CM = 8;

test.describe('正式版畫布縮放 2D 拖曳（雙房 fixture）', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PREVIEW_SPLIT_FIXTURE, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await expect(page.locator('#drag-probe-cab')).toBeVisible({ timeout: 30_000 });
    await page.locator('#drag-probe-cab').scrollIntoViewIfNeeded();
  });

  for (const zoomCase of ZOOM_CASES) {
    test(`縮放 ${zoomCase.label}＋平移後小拖曳位移精準（±${LOGICAL_TOLERANCE_CM}px）`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await setZoomPercent(page, zoomCase.percent);
      await panCanvasWrapper(page, zoomCase.pan.left, zoomCase.pan.top);
      const cab = page.locator('#drag-probe-cab');
      await cab.scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      const before = await readCabLogicalPos(page, 'drag-probe-cab');
      expect(before).toBeTruthy();

      await dragCabinetByScreenDelta(page, cab, DX_SCREEN, DY_SCREEN);

      const after = await readCabLogicalPos(page, 'drag-probe-cab');
      const dx = after.x - before.x;
      const dy = after.y - before.y;
      const scale = await readViewScale(page);
      const expectedDx = DX_SCREEN / scale;
      const expectedDy = DY_SCREEN / scale;

      expect(Math.abs(dx - expectedDx), `dx 應接近 ${expectedDx.toFixed(1)}`).toBeLessThan(
        LOGICAL_TOLERANCE_CM,
      );
      expect(Math.abs(dy - expectedDy), `dy 應接近 ${expectedDy.toFixed(1)}`).toBeLessThan(
        LOGICAL_TOLERANCE_CM,
      );
      expect(Math.hypot(dx, dy), '總位移不應彈飛').toBeLessThan(120);
    });
  }

  test('碰撞時僅警示、不推開錨點櫃', async ({ page }) => {
    test.setTimeout(120_000);
    await setZoomPercent(page, 160);
    await panCanvasWrapper(page, 300, 200);

    const anchorBefore = await readCabLogicalPos(page, 'collision-anchor-cab');
    const probe = page.locator('#drag-probe-cab');

    await dragCabinetByScreenDelta(page, probe, 110, 0, { release: false });
    const colliding = await page.evaluate(
      () => window.__LP_TEST_HOOKS__.isCabinetColliding('drag-probe-cab'),
    );
    expect(colliding).toBe(true);
    await expect(probe).toHaveClass(/collision-warning/);
    const anchorDuring = await readCabLogicalPos(page, 'collision-anchor-cab');
    expect(Math.abs(anchorDuring.x - anchorBefore.x)).toBeLessThan(1);
    expect(Math.abs(anchorDuring.y - anchorBefore.y)).toBeLessThan(1);

    await page.mouse.up();
    await page.keyboard.up('Shift');
    const anchorAfter = await readCabLogicalPos(page, 'collision-anchor-cab');
    expect(Math.abs(anchorAfter.x - anchorBefore.x)).toBeLessThan(1);
    expect(Math.abs(anchorAfter.y - anchorBefore.y)).toBeLessThan(1);
  });
});

test.describe('v17 工作室欄位：三條正式匯出路徑 round-trip', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PREVIEW_SPLIT_FIXTURE, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await expect(page.locator('#drag-probe-cab')).toBeVisible({ timeout: 30_000 });
  });

  test('saveLayout 下載 JSON', async ({ page }) => {
    await exportRoundTripStudioFields(page, {});
  });

  test('ZIP 內佈局 JSON（與 save 同結構）', async ({ page }) => {
    await exportRoundTripStudioFields(page, {});
  });

  test('localStorage 自動備份 JSON', async ({ page }) => {
    await exportRoundTripStudioFields(page, { timestampMs: true, prettyTime: true });
  });
});