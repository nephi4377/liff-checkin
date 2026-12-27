// @ts-check
import { test, expect } from '@playwright/test';

const DRAFT_KEY = 'cq_curtain_draft_v1';
const PAGE_PATH = '/tools/CurtainQuote.html';

function minimalBlindWindow() {
  return {
    curtainTypeId: 'blind_venetian',
    roomLabel: '浴室',
    openingWidthCm: 124,
    openingHeightCm: 128,
    fabricPricePerCai: 180,
    includeTrack: true,
    includeInstall: true,
    includeSewing: true,
  };
}

function draftPayload(overrides = {}) {
  return {
    savedAt: new Date().toISOString(),
    quoteTitle: 'Dot3 e2e',
    customerName: '',
    windows: [minimalBlindWindow()],
    ...overrides,
  };
}

test.describe('CurtainQuote draft installFeeMode', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE_PATH);
    await page.evaluate((key) => localStorage.removeItem(key), DRAFT_KEY);
  });

  test('全新開頁（無草稿）預設 proposal 且顯式計價', async ({ page }) => {
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('proposal');
    await page.locator('[data-field="openingWidthCm"]').first().fill('124');
    await page.locator('[data-field="openingHeightCm"]').first().fill('128');
    await page.locator('[data-field="fabricPricePerCai"]').first().fill('180');
    await expect(page.locator('#cqGrandTotal')).not.toHaveText('—');
    await page.locator('#cqGenerateBtn').click();
    await expect(page.locator('.cq-quote-install-mode')).toContainText('GB-89');
    await expect(page.locator('.cq-quote-install-mode')).toContainText(
      'install-v2-proposal-pending',
    );
  });

  test('缺欄舊草稿載入為 legacy 且估價單顯示版本標示', async ({ page }) => {
    const draft = draftPayload();
    delete draft.installFeeMode;
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('legacy');
    await expect(page.locator('#cqGrandTotal')).not.toHaveText('—');
    await page.locator('#cqGenerateBtn').click();
    await expect(page.locator('.cq-quote-install-mode')).toContainText('legacy');
    await expect(page.locator('.cq-quote-install-mode')).toContainText(
      'install-v1-legacy-baseline',
    );
  });

  test('invalid 草稿：警示、不計價、autosave 不覆寫 localStorage', async ({ page }) => {
    const draft = draftPayload({ installFeeMode: 'bogus-mode' });
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();
    await expect(page.locator('#cqQuoteModeError')).toBeVisible();
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('');
    await expect(page.locator('#cqGrandTotal')).toHaveText('—');
    await page.waitForTimeout(600);
    const stored = await page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY);
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored);
    expect(parsed.installFeeMode).toBe('bogus-mode');
    await page.locator('#cqInstallFeeMode').selectOption('legacy');
    await expect(page.locator('#cqQuoteModeError')).toBeHidden();
    await expect(page.locator('#cqGrandTotal')).not.toHaveText('—');
  });

  test('顯式 proposal 載入、保存與重開維持 proposal', async ({ page }) => {
    const draft = draftPayload({ installFeeMode: 'proposal' });
    await page.evaluate(
      ({ key, body }) => localStorage.setItem(key, JSON.stringify(body)),
      { key: DRAFT_KEY, body: draft },
    );
    await page.reload();
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('proposal');
    await page.waitForTimeout(600);
    const afterAutosave = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), DRAFT_KEY);
    expect(afterAutosave.installFeeMode).toBe('proposal');
    await page.reload();
    await expect(page.locator('#cqInstallFeeMode')).toHaveValue('proposal');
    await page.locator('#cqGenerateBtn').click();
    await expect(page.locator('.cq-quote-install-mode')).toContainText('proposal');
    await expect(page.locator('.cq-quote-install-mode')).toContainText(
      'install-v2-proposal-pending',
    );
  });
});