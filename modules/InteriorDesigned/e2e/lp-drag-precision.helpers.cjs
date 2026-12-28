const fs = require('fs');
const { expect } = require('@playwright/test');
const JSZip = require('jszip');

/** 合成雙視窗進入點（repo 內頁面 → lpSplitPane=1） */
const TWO_PANE_PREVIEW_ENTRY = '/e2e/LP_two_pane_drag_preview.html';

const AUTO_SAVE_LS_KEY = 'layoutPlanner_autosave_v1';

const V17_FIXTURE_KEYS = [
  'quoteExtras',
  'roomHeightCm',
  'wallFinish',
  'counterFinish',
  'lightingMood',
  'snapEnabled',
];

/** @param {import('@playwright/test').Page} page */
async function gotoTwoPaneSplitPreview(page) {
  await page.goto(TWO_PANE_PREVIEW_ENTRY, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForURL(/lpSplitPane=1/, { timeout: 30_000 });
  await expect(page.locator('body')).toHaveClass(/lp-e2e-two-pane/);
  await expect(page.locator('#lp-e2e-secondary-pane')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#drag-probe-cab')).toBeVisible({ timeout: 30_000 });
}

/** @param {import('@playwright/test').Page} page */
async function readCabLogicalPos(page, id) {
  return page.evaluate((cabId) => {
    const hook = window.__LP_TEST_HOOKS__?.getCabinetLogicalPos;
    if (typeof hook === 'function') return hook(cabId);
    const el = document.getElementById(cabId);
    if (!el) return null;
    return {
      x: parseFloat(el.style.left),
      y: parseFloat(el.style.top),
    };
  }, id);
}

/** @param {import('@playwright/test').Page} page */
async function setZoomPercent(page, targetPercent) {
  await page.locator('#zoom-reset-btn').click();
  await page.waitForTimeout(120);
  const steps = Math.max(0, Math.round(targetPercent / 10 - 10));
  const zoomIn = page.locator('#zoom-in-btn');
  for (let i = 0; i < steps; i += 1) {
    await zoomIn.click();
  }
  await expect(page.locator('#zoom-level-display')).toContainText(String(targetPercent));
  await page.waitForTimeout(200);
}

/** @param {import('@playwright/test').Page} page */
async function panCanvasWrapper(page, scrollLeft, scrollTop) {
  await page.evaluate(
    ({ left, top }) => {
      const wrapper = document.getElementById('canvas-wrapper');
      if (!wrapper) return;
      wrapper.scrollLeft = left;
      wrapper.scrollTop = top;
    },
    { left: scrollLeft, top: scrollTop },
  );
  await page.waitForTimeout(150);
}

/** @param {import('@playwright/test').Page} page */
async function readViewScale(page) {
  return page.evaluate(() => {
    const hook = window.__LP_TEST_HOOKS__?.getViewScale;
    if (typeof hook === 'function') return hook();
    const text = document.getElementById('zoom-level-display')?.innerText || '100%';
    return parseInt(text, 10) / 100;
  });
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} cab
 * @param {{ release?: boolean }} [opts]
 */
async function dragCabinetByScreenDelta(page, cab, dxScreen, dyScreen, opts = {}) {
  const release = opts.release !== false;
  await cab.hover();
  const boxAfterHover = await cab.boundingBox();
  expect(boxAfterHover).toBeTruthy();
  const cx = boxAfterHover.x + boxAfterHover.width / 2;
  const cy = boxAfterHover.y + boxAfterHover.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(cx + dxScreen, cy + dyScreen, { steps: 14 });
  if (release) {
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.waitForTimeout(250);
  }
}

/** @param {object} expected */
function assertV17FieldsOnLayout(layout, expected) {
  for (const key of V17_FIXTURE_KEYS) {
    if (expected[key] === undefined) continue;
    expect(layout[key]).toEqual(expected[key]);
  }
  if (expected.backgroundOpacity !== undefined) {
    expect(layout.background?.opacity).toBe(expected.backgroundOpacity);
  }
}

/** @param {import('@playwright/test').Page} page */
async function readStudioExtrasFromPage(page) {
  return page.evaluate(() => window.__LP_TEST_HOOKS__.getLayoutStudioExtras());
}

/** @param {import('@playwright/test').Page} page */
async function reimportLayoutViaUpload(page, layoutData) {
  await page.locator('#layout-upload').setInputFiles({
    name: 'roundtrip-layout.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(layoutData), 'utf8'),
  });
  await expect(page.locator('#drag-probe-cab')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(300);
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {object} expectedExtras
 */
async function assertReimportedStudioExtras(page, expectedExtras) {
  const after = await readStudioExtrasFromPage(page);
  for (const key of V17_FIXTURE_KEYS) {
    if (expectedExtras[key] === undefined) continue;
    expect(after[key]).toEqual(expectedExtras[key]);
  }
  if (expectedExtras.backgroundOpacity !== undefined) {
    expect(after.backgroundOpacity).toBe(expectedExtras.backgroundOpacity);
  }
}

/** @param {import('@playwright/test').Page} page */
async function dismissZipEmailModalIfOpen(page) {
  const close = page.locator('#email-close-btn');
  if (await close.isVisible().catch(() => false)) {
    await close.click();
    await page.waitForTimeout(200);
  }
}

module.exports = {
  TWO_PANE_PREVIEW_ENTRY,
  AUTO_SAVE_LS_KEY,
  V17_FIXTURE_KEYS,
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
};