const { expect } = require('@playwright/test');

const PREVIEW_SPLIT_FIXTURE =
  '/LP_LayoutPlanner?lpPreview=1&lpFixture=e2e/fixtures/lp-split-drag-open.json';

const V17_FIXTURE_KEYS = [
  'quoteExtras',
  'roomHeightCm',
  'wallFinish',
  'counterFinish',
  'lightingMood',
  'snapEnabled',
];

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

/**
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} cab
 */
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
  const box = await cab.boundingBox();
  expect(box).toBeTruthy();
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

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ timestampMs?: boolean, prettyTime?: boolean }} exportOptions
 */
async function exportRoundTripStudioFields(page, exportOptions) {
  return page.evaluate(
    ({ exportOptions: opts, keys }) => {
      const hooks = window.__LP_TEST_HOOKS__;
      if (!hooks?.buildLayoutForExport || !hooks?.applyImportedLayout) {
        throw new Error('preview export hooks missing');
      }
      const before = hooks.getLayoutStudioExtras();
      const exported = hooks.buildLayoutForExport(opts);
      for (const key of keys) {
        if (before[key] === undefined) continue;
        if (JSON.stringify(exported[key]) !== JSON.stringify(before[key])) {
          throw new Error(`export missing or changed studio key: ${key}`);
        }
      }
      if (before.backgroundOpacity !== undefined) {
        const op = exported.background?.opacity;
        if (op !== before.backgroundOpacity) {
          throw new Error(`export background.opacity expected ${before.backgroundOpacity} got ${op}`);
        }
      }
      hooks.applyImportedLayout(structuredClone(exported));
      const after = hooks.getLayoutStudioExtras();
      for (const key of keys) {
        if (before[key] === undefined) continue;
        if (JSON.stringify(after[key]) !== JSON.stringify(before[key])) {
          throw new Error(`re-import changed studio key: ${key}`);
        }
      }
      if (before.backgroundOpacity !== undefined && after.backgroundOpacity !== before.backgroundOpacity) {
        throw new Error('re-import changed backgroundOpacity');
      }
      return { ok: true, path: opts };
    },
    { exportOptions, keys: V17_FIXTURE_KEYS },
  );
}

module.exports = {
  PREVIEW_SPLIT_FIXTURE,
  V17_FIXTURE_KEYS,
  readCabLogicalPos,
  readViewScale,
  setZoomPercent,
  panCanvasWrapper,
  dragCabinetByScreenDelta,
  exportRoundTripStudioFields,
};