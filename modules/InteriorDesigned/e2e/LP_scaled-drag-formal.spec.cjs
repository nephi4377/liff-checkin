const fs = require('fs');
const { test, expect } = require('@playwright/test');
const JSZip = require('jszip');
const {
  gotoTwoPaneSplitPreview,
  readCabLogicalPos,
  readViewScale,
  setZoomPercent,
  panCanvasWrapper,
  dragCabinetByScreenDelta,
  assertV17FieldsOnLayout,
  readStudioExtrasFromPage,
  reimportLayoutViaUpload,
  assertReimportedStudioExtras,
  dismissZipEmailModalIfOpen,
  AUTO_SAVE_LS_KEY,
} = require('./lp-drag-precision.helpers.cjs');

const ZOOM_CASES = [
  { label: '100%', percent: 100, pan: { left: 0, top: 0 } },
  { label: '160%', percent: 160, pan: { left: 280, top: 200 } },
  { label: '200%', percent: 200, pan: { left: 360, top: 240 } },
];

const DX_SCREEN = 48;
const DY_SCREEN = 32;
const LOGICAL_TOLERANCE_PX = 3;

test.describe('合成雙視窗 2D 拖曳（lpSplitPane）', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTwoPaneSplitPreview(page);
    await page.locator('#drag-probe-cab').scrollIntoViewIfNeeded();
  });

  for (const zoomCase of ZOOM_CASES) {
    test(`縮放 ${zoomCase.label}＋平移後位移誤差 ≤${LOGICAL_TOLERANCE_PX}px（邏輯座標）`, async ({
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

      expect(Math.abs(dx - expectedDx), `dx 應接近 ${expectedDx.toFixed(2)}`).toBeLessThanOrEqual(
        LOGICAL_TOLERANCE_PX,
      );
      expect(Math.abs(dy - expectedDy), `dy 應接近 ${expectedDy.toFixed(2)}`).toBeLessThanOrEqual(
        LOGICAL_TOLERANCE_PX,
      );
    });
  }

  test('碰撞時僅警示、不推開錨點櫃', async ({ page }) => {
    test.setTimeout(120_000);
    await setZoomPercent(page, 160);
    await panCanvasWrapper(page, 220, 160);

    const anchorBefore = await readCabLogicalPos(page, 'collision-anchor-cab');
    const probe = page.locator('#drag-probe-cab');

    await dragCabinetByScreenDelta(page, probe, 110, 0, { release: false });
    const colliding = await page.evaluate(
      () => window.__LP_TEST_HOOKS__.isCabinetColliding('drag-probe-cab'),
    );
    expect(colliding).toBe(true);
    await expect(probe).toHaveClass(/collision-warning/);
    const anchorDuring = await readCabLogicalPos(page, 'collision-anchor-cab');
    expect(Math.abs(anchorDuring.x - anchorBefore.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(anchorDuring.y - anchorBefore.y)).toBeLessThanOrEqual(1);

    await page.mouse.up();
    await page.keyboard.up('Shift');
    const anchorAfter = await readCabLogicalPos(page, 'collision-anchor-cab');
    expect(Math.abs(anchorAfter.x - anchorBefore.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(anchorAfter.y - anchorBefore.y)).toBeLessThanOrEqual(1);
  });
});

test.describe('v17 工作室欄位：三條正式匯出路徑', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTwoPaneSplitPreview(page);
    await page.locator('#tab-btn-settings').click();
  });

  test('saveLayout 下載 JSON → 載入佈局還原', async ({ page }) => {
    const expected = await readStudioExtrasFromPage(page);
    const saveBtn = page.locator('#save-layout-btn');
    await saveBtn.scrollIntoViewIfNeeded();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      saveBtn.click(),
    ]);
    const jsonPath = await download.path();
    const layout = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    assertV17FieldsOnLayout(layout, expected);
    await reimportLayoutViaUpload(page, layout);
    await assertReimportedStudioExtras(page, expected);
  });

  test('ZIP 下載內佈局 JSON → 載入佈局還原', async ({ page }) => {
    test.setTimeout(180_000);
    const expected = await readStudioExtrasFromPage(page);
    const zipBtn = page.locator('#download-design-files-btn');
    await zipBtn.scrollIntoViewIfNeeded();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 120_000 }),
      zipBtn.click(),
    ]);
    const zipPath = await download.path();
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const jsonName = Object.keys(zip.files).find((n) => /佈局資料_.*\.json$/i.test(n));
    expect(jsonName, 'ZIP 應含佈局 JSON').toBeTruthy();
    const layout = JSON.parse(await zip.file(jsonName).async('string'));
    assertV17FieldsOnLayout(layout, expected);
    await dismissZipEmailModalIfOpen(page);
    await reimportLayoutViaUpload(page, layout);
    await assertReimportedStudioExtras(page, expected);
  });

  test('autoSave 寫入 localStorage → 載入佈局還原', async ({ page }) => {
    const expected = await readStudioExtrasFromPage(page);
    await page.evaluate(() => window.__LP_TEST_HOOKS__.runAutoSaveBackup());
    const raw = await page.evaluate((key) => localStorage.getItem(key), AUTO_SAVE_LS_KEY);
    expect(raw).toBeTruthy();
    const layout = JSON.parse(raw);
    assertV17FieldsOnLayout(layout, expected);
    await reimportLayoutViaUpload(page, layout);
    await assertReimportedStudioExtras(page, expected);
  });
});