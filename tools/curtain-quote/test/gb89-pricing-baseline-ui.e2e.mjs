// @ts-check
import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const DRAFT_KEY = 'cq_curtain_draft_v1';
const ARCHIVE_KEY = 'cq_curtain_draft_v1_archived';
const ARCHIVES_LIST_KEY = 'cq_curtain_draft_archives_v1';
const PAGE_PATH = '/tools/CurtainQuote.html';

const V1_GRAND_TOTAL = '5,707';
const V2_GRAND_TOTAL = '5,742';
const V1_FABRIC = '860';
const V2_MARKER_FABRIC = '888';

function legacyV1DrapeDraft(overrides = {}) {
  return {
    savedAt: new Date().toISOString(),
    quoteTitle: 'Dot R1 舊草稿布簾',
    customerName: '',
    windows: [
      {
        curtainTypeId: 'fabric_drape',
        roomLabel: '客廳',
        openingWidthCm: 210,
        openingHeightCm: 229,
        fabricPricePerCai: 860,
        includeTrack: true,
        includeInstall: true,
        includeSewing: true,
      },
    ],
    ...overrides,
  };
}

async function clearStorage(page) {
  await page.evaluate(
    ({ draftKey, archiveKey, archivesKey }) => {
      localStorage.removeItem(draftKey);
      localStorage.removeItem(archiveKey);
      localStorage.removeItem(archivesKey);
    },
    { draftKey: DRAFT_KEY, archiveKey: ARCHIVE_KEY, archivesKey: ARCHIVES_LIST_KEY },
  );
}

async function fillDrapeFields(page, fabricPrice = V1_FABRIC) {
  await page.locator('[data-field="openingWidthCm"]').first().fill('210');
  await page.locator('[data-field="openingHeightCm"]').first().fill('229');
  await page.locator('[data-field="fabricPricePerCai"]').first().fill(fabricPrice);
}

async function assertV1RestoredOnScreen(page) {
  await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
  await expect(page.locator('[data-field="fabricPricePerCai"]').first()).toHaveValue(V1_FABRIC);
  await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
}

async function assertTrackUnitPriceInQuote(page, unitPrice) {
  await page.locator('#cqGenerateBtn').click();
  const trackRow = page.locator('.cq-quote-table tbody tr', { hasText: '軌道' });
  await expect(trackRow).toBeVisible();
  await expect(trackRow).toContainText(`NT$ ${unitPrice}`);
}

async function readArchives(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  }, ARCHIVES_LIST_KEY);
}

function fabricPriceInArchive(archives, price) {
  return archives.some((a) => String(a?.draft?.windows?.[0]?.fabricPricePerCai) === String(price));
}

async function selectArchiveWithFabric(page, price) {
  const id = await page.evaluate(
    ({ archivesKey, price }) => {
      const raw = localStorage.getItem(archivesKey);
      const archives = raw ? JSON.parse(raw) : [];
      const hit = archives.find(
        (a) => String(a?.draft?.windows?.[0]?.fabricPricePerCai) === String(price),
      );
      return hit ? hit.id : null;
    },
    { archivesKey: ARCHIVES_LIST_KEY, price },
  );
  expect(id).toBeTruthy();
  await page.locator('#cqArchiveSelect').selectOption(id);
}

test.describe('CurtainQuote 定價基線 v1 草稿 → v2 新報價（布簾 210×229）', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE_PATH);
    await clearStorage(page);
    await page.waitForTimeout(450);
    await clearStorage(page);
  });

  test('v1 5707／軌道40 → v2 5742；還原不重填仍 860／v1；備份留 v2 888', async ({ page }) => {
    const draft = legacyV1DrapeDraft();
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await expect(page.locator('#cqStartNewV2Btn')).toBeVisible();
    await page.locator('details.cq-panel > summary').filter({ hasText: '怎麼量？計價說明' }).click();
    await expect(page.locator('#cqHelpTrackPricePerShaku')).toHaveText('40');
    await expect(page.locator('#cqHelpOldDraftPricing')).toContainText('目前這份是舊草稿');
    await expect(page.locator('#cqHelpOldDraftPricing')).toContainText('建立新報價（GB-89 八項定案 v2）');
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
    await assertTrackUnitPriceInQuote(page, 40);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await expect(page.locator('#cqHelpTrackPricePerShaku')).toHaveText('45');
    await expect(page.locator('#cqHelpOldDraftPricing')).toContainText('舊草稿仍沿用舊價');
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V2_GRAND_TOTAL);
    await page.locator('[data-field="fabricPricePerCai"]').first().fill(V2_MARKER_FABRIC);
    await expect(page.locator('[data-field="fabricPricePerCai"]').first()).toHaveValue(V2_MARKER_FABRIC);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqRestoreArchiveBtn').click();

    await assertV1RestoredOnScreen(page);

    let archives = await readArchives(page);
    expect(archives.length).toBeGreaterThanOrEqual(2);
    expect(fabricPriceInArchive(archives, V2_MARKER_FABRIC)).toBe(true);
    expect(fabricPriceInArchive(archives, V1_FABRIC)).toBe(true);

    await selectArchiveWithFabric(page, V2_MARKER_FABRIC);
    page.once('dialog', (d) => d.accept());
    await page.locator('#cqRestoreArchiveBtn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await expect(page.locator('[data-field="fabricPricePerCai"]').first()).toHaveValue(V2_MARKER_FABRIC);

    await selectArchiveWithFabric(page, V2_MARKER_FABRIC);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#cqExportArchiveBtn').click(),
    ]);
    const exportPath = await download.path();
    const exportedV2 = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    expect(String(exportedV2.draft.windows[0].fabricPricePerCai)).toBe(V2_MARKER_FABRIC);

    await page.reload();
    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await expect(page.locator('[data-field="fabricPricePerCai"]').first()).toHaveValue(V2_MARKER_FABRIC);
  });

  test('匯出 JSON 對齊還原來源（v2 畫面下載備份含舊草稿 860）', async ({ page }) => {
    const draft = legacyV1DrapeDraft();
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();
    await fillDrapeFields(page);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await fillDrapeFields(page, V2_MARKER_FABRIC);
    await expect(page.locator('[data-field="fabricPricePerCai"]').first()).toHaveValue(V2_MARKER_FABRIC);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#cqExportArchiveBtn').click(),
    ]);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exported = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));
    expect(exported.draft.quoteTitle).toBe('Dot R1 舊草稿布簾');
    expect(String(exported.draft.windows[0].fabricPricePerCai)).toBe(V1_FABRIC);
    expect(exported.draft.pricingBaseline).toBeFalsy();
  });

  test('400ms 內未存編輯：立即建立 v2 仍完整備份且不覆寫先前獨立備份', async ({ page }) => {
    const draft = legacyV1DrapeDraft();
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    const priorArchive = {
      id: 'arch-prior-marker',
      archivedAt: '2020-01-01T00:00:00.000Z',
      draft: legacyV1DrapeDraft({
        quoteTitle: '先前獨立備份',
        windows: [{ ...legacyV1DrapeDraft().windows[0], fabricPricePerCai: 777 }],
      }),
    };
    await page.evaluate(
      ({ archivesKey, entry }) => {
        localStorage.setItem(archivesKey, JSON.stringify([entry]));
      },
      { archivesKey: ARCHIVES_LIST_KEY, entry: priorArchive },
    );
    await page.reload();

    await fillDrapeFields(page, '999');
    await expect(page.locator('[data-field="fabricPricePerCai"]').first()).toHaveValue('999');

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    const archives = await readArchives(page);
    expect(archives.length).toBe(2);
    expect(archives[0].id).toBe('arch-prior-marker');
    expect(archives[0].draft.windows[0].fabricPricePerCai).toBe(777);
    expect(archives[1].draft.windows[0].fabricPricePerCai).toBe('999');
    expect(archives[1].draft.quoteTitle).toBe('Dot R1 舊草稿布簾');
  });

  test('備份失敗防呆：QuotaExceeded 時保留 v1 畫面並顯示原因', async ({ page }) => {
    await page.addInitScript(
      ({ archivesKey }) => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === archivesKey) {
            const err = new DOMException('quota', 'QuotaExceededError');
            throw err;
          }
          return orig.call(this, key, value);
        };
      },
      { archivesKey: ARCHIVES_LIST_KEY },
    );

    const draft = legacyV1DrapeDraft();
    await page.goto(PAGE_PATH);
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();

    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await expect(page.locator('#cqDraftStatus')).toHaveClass(/cq-draft-error/);
    await expect(page.locator('#cqDraftStatus')).toContainText(/儲存空間|備份/);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
    await expect(page.locator('#cqStartNewV2Btn')).toBeVisible();

    const archives = await readArchives(page);
    expect(archives.length).toBe(0);
  });

  test('備份清單損壞時建立 v2 中止且 raw 不變', async ({ page }) => {
    const corrupt = '{bad-json';
    await page.evaluate(
      ({ key, raw }) => localStorage.setItem(key, raw),
      { key: ARCHIVES_LIST_KEY, raw: corrupt },
    );
    const draft = legacyV1DrapeDraft();
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();
    await fillDrapeFields(page);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await expect(page.locator('#cqDraftStatus')).toHaveClass(/cq-draft-error/);
    await expect(page.locator('#cqDraftStatus')).toContainText(/損壞|非陣列|備份清單/);
    const rawAfter = await page.evaluate((key) => localStorage.getItem(key), ARCHIVES_LIST_KEY);
    expect(rawAfter).toBe(corrupt);
  });

  test('v2 備份成功但 active draft 寫入失敗時顯示錯誤', async ({ page }) => {
    const draft = legacyV1DrapeDraft();
    await page.addInitScript(
      ({ draftKey, body }) => {
        const orig = Storage.prototype.setItem;
        orig.call(localStorage, draftKey, JSON.stringify(body));
        Storage.prototype.setItem = function (key, value) {
          if (key === draftKey) {
            throw new DOMException('quota', 'QuotaExceededError');
          }
          return orig.call(this, key, value);
        };
      },
      { draftKey: DRAFT_KEY, body: draft },
    );

    await page.goto(PAGE_PATH);
    await fillDrapeFields(page);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await expect(page.locator('#cqDraftStatus')).toHaveClass(/cq-draft-error/);
    await expect(page.locator('#cqDraftStatus')).toContainText(/無法寫入|active draft|草稿/);
    const archives = await readArchives(page);
    expect(archives.length).toBe(1);
  });
});