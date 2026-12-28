// @ts-check
import { test, expect } from '@playwright/test';

const DRAFT_KEY = 'cq_curtain_draft_v1';
const ARCHIVE_KEY = 'cq_curtain_draft_v1_archived';
const ARCHIVES_LIST_KEY = 'cq_curtain_draft_archives_v1';
const PAGE_PATH = '/tools/CurtainQuote.html';

const V1_GRAND_TOTAL = '5,707';
const V2_GRAND_TOTAL = '5,742';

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

async function fillDrapeFields(page, fabricPrice = '860') {
  await page.locator('[data-field="openingWidthCm"]').first().fill('210');
  await page.locator('[data-field="openingHeightCm"]').first().fill('229');
  await page.locator('[data-field="fabricPricePerCai"]').first().fill(fabricPrice);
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

test.describe('CurtainQuote 定價基線 v1 草稿 → v2 新報價（布簾 210×229）', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE_PATH);
    await clearStorage(page);
  });

  test('v1 5707／軌道40 → v2 5742／軌道45 → reload v2；還原備份仍 v1', async ({ page }) => {
    const draft = legacyV1DrapeDraft();
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await expect(page.locator('#cqStartNewV2Btn')).toBeVisible();
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
    await assertTrackUnitPriceInQuote(page, 40);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await expect(page.locator('#cqStartNewV2Btn')).toBeHidden();
    await expect(page.locator('#cqRestoreArchiveBtn')).toBeVisible();
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V2_GRAND_TOTAL);
    await assertTrackUnitPriceInQuote(page, 45);

    const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), DRAFT_KEY);
    expect(stored.pricingBaseline).toBe('v2-gb89-decision');

    const archives = await readArchives(page);
    expect(archives.length).toBeGreaterThanOrEqual(1);
    const v1Archive = archives[archives.length - 1];
    expect(v1Archive?.draft?.windows?.[0]?.curtainTypeId).toBe('fabric_drape');
    expect(v1Archive.draft.pricingBaseline).toBeFalsy();

    await page.reload();
    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V2_GRAND_TOTAL);

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqRestoreArchiveBtn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
    await assertTrackUnitPriceInQuote(page, 40);

    await page.reload();
    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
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
      draft: legacyV1DrapeDraft({ quoteTitle: '先前獨立備份', windows: [{ ...legacyV1DrapeDraft().windows[0], fabricPricePerCai: 777 }] }),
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
});