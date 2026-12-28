// @ts-check
import { test, expect } from '@playwright/test';

const DRAFT_KEY = 'cq_curtain_draft_v1';
const ARCHIVE_KEY = 'cq_curtain_draft_v1_archived';
const PAGE_PATH = '/tools/CurtainQuote.html';

function legacyV1Draft() {
  return {
    savedAt: new Date().toISOString(),
    quoteTitle: 'Dot R1 舊草稿',
    customerName: '',
    windows: [
      {
        curtainTypeId: 'blind_venetian',
        roomLabel: '浴室',
        openingWidthCm: 124,
        openingHeightCm: 128,
        fabricPricePerCai: 180,
        includeTrack: true,
        includeInstall: true,
        includeSewing: true,
      },
    ],
  };
}

async function fillBlindFields(page) {
  await page.locator('[data-field="openingWidthCm"]').first().fill('124');
  await page.locator('[data-field="openingHeightCm"]').first().fill('128');
  await page.locator('[data-field="fabricPricePerCai"]').first().fill('180');
}

test.describe('CurtainQuote 定價基線 v1 草稿 → v2 新報價', () => {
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

  test('舊草稿 v1 金額不變 → 新入口建 v2 → reload 維持 v2', async ({ page }) => {
    const draft = legacyV1Draft();
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v1/);
    await expect(page.locator('#cqStartNewV2Btn')).toBeVisible();
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('legacy');
    await fillBlindFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText('2,360');

    page.once('dialog', (d) => d.accept());
    await page.locator('#cqStartNewV2Btn').click();

    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await expect(page.locator('#cqStartNewV2Btn')).toBeHidden();
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('proposal');
    await page.locator('[data-field="curtainTypeId"]').first().selectOption('blind_venetian');
    await fillBlindFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText('2,860');

    const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), DRAFT_KEY);
    expect(stored.pricingBaseline).toBe('v2-gb89-decision');

    const archived = await page.evaluate((key) => localStorage.getItem(key), ARCHIVE_KEY);
    expect(archived).toBeTruthy();

    await page.reload();
    await expect(page.locator('#cqPricingBanner')).toHaveClass(/cq-pricing-v2/);
    await page.locator('[data-field="curtainTypeId"]').first().selectOption('blind_venetian');
    await fillBlindFields(page);
    await expect(page.locator('#cqGrandTotal')).toContainText('2,860');

    await page.locator('#cqGenerateBtn').click();
    await expect(page.locator('.cq-quote-install-mode')).toContainText('pricing-v2-gb89-decision');
  });
});