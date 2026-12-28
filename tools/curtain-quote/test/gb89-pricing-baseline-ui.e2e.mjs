// @ts-check
import { test, expect } from '@playwright/test';

const DRAFT_KEY = 'cq_curtain_draft_v1';
const ARCHIVE_KEY = 'cq_curtain_draft_v1_archived';
const PAGE_PATH = '/tools/CurtainQuote.html';

const V1_GRAND_TOTAL = '5,707';
const V2_GRAND_TOTAL = '5,742';

function legacyV1DrapeDraft() {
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
  };
}

async function fillDrapeFields(page) {
  await page.locator('[data-field="openingWidthCm"]').first().fill('210');
  await page.locator('[data-field="openingHeightCm"]').first().fill('229');
  await page.locator('[data-field="fabricPricePerCai"]').first().fill('860');
}

async function assertTrackUnitPriceInQuote(page, unitPrice) {
  await page.locator('#cqGenerateBtn').click();
  const trackRow = page.locator('.cq-quote-table tbody tr', { hasText: '軌道' });
  await expect(trackRow).toBeVisible();
  await expect(trackRow).toContainText(`NT$ ${unitPrice}`);
}

test.describe('CurtainQuote 定價基線 v1 草稿 → v2 新報價（布簾 210×229）', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE_PATH);
    await page.evaluate(
      ({ draftKey, archiveKey }) => {
        localStorage.removeItem(draftKey);
        localStorage.removeItem(archiveKey);
      },
      { draftKey: DRAFT_KEY, archiveKey: ARCHIVE_KEY },
    );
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
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V2_GRAND_TOTAL);
    await assertTrackUnitPriceInQuote(page, 45);

    const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), DRAFT_KEY);
    expect(stored.pricingBaseline).toBe('v2-gb89-decision');

    const archived = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), ARCHIVE_KEY);
    expect(archived?.draft?.windows?.[0]?.curtainTypeId).toBe('fabric_drape');
    expect(archived.draft.pricingBaseline).toBeFalsy();

    await page.reload();
    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V2_GRAND_TOTAL);

    await page.evaluate(
      ({ draftKey, archiveKey }) => {
        const arch = JSON.parse(localStorage.getItem(archiveKey));
        localStorage.setItem(draftKey, JSON.stringify(arch.draft));
      },
      { draftKey: DRAFT_KEY, archiveKey: ARCHIVE_KEY },
    );
    await page.reload();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await fillDrapeFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText(V1_GRAND_TOTAL);
    await assertTrackUnitPriceInQuote(page, 40);
  });
});