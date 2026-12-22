import { expect, test } from '@playwright/test';

/**
 * e2e 對正式產物 `modules/projects/employee-todo/`（Mantle bundle + sheet-bridge）。
 * preview=1：bridge 示範資料，不打 GAS。
 */
test('hub renders Mantle entry', async ({ page }) => {
  await page.goto('index.html?preview=1');
  await expect(page.getByText('員工待辦', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /派工/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /恩德/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /阿勇/ })).toBeVisible();
});

test('paigong view shows mist sections', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'employee-todo-profile-v1',
      JSON.stringify({
        displayName: '羊',
        role: 'assistant',
        fieldPin: '2468',
        linkedAt: Date.now(),
      }),
    );
  });
  await page.goto('index.html?preview=1&role=paigong');
  await expect(page.getByText('派工', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('優先').first()).toBeVisible();
  await expect(page.getByText('提醒').first()).toBeVisible();
  await expect(page.getByText('待處理').first()).toBeVisible();
});

test('ende view renders worker board', async ({ page }) => {
  await page.goto('index.html?preview=1&role=ende');
  await expect(page.getByText(/恩德/).first()).toBeVisible();
  await expect(page.getByText('優先').first()).toBeVisible();
});

test('nologin hides Mantle seed tasks on ende and paigong', async ({ page }) => {
  await page.goto('index.html?role=ende');
  await expect(page.getByText(/恩德/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('751')).toHaveCount(0);
  await expect(page.getByText('補土')).toHaveCount(0);
  await expect(page.getByText('帶 PP 板')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toBeVisible();
  await expect(page.getByText('尚未登入').first()).toBeVisible();
  await expect(page.getByText('已同步')).toHaveCount(0);
  await page.getByRole('button', { name: '＋ 新增工作' }).click();
  await expect(page.getByText('不該存進去的測試')).toHaveCount(0);
  await expect(page.getByText('請先用 LINE 登入，才能改試算表上的真單')).toBeVisible();

  await page.addInitScript(() => {
    localStorage.setItem(
      'employee-todo-profile-v1',
      JSON.stringify({
        displayName: '羊',
        role: 'assistant',
        fieldPin: '2468',
        linkedAt: Date.now(),
      }),
    );
  });
  await page.goto('index.html?role=paigong');
  const start = page.getByRole('button', { name: '開始' });
  if (await start.isVisible().catch(() => false)) await start.click({ force: true });
  await expect(page.getByText('派工', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('751')).toHaveCount(0);
  await expect(page.getByText('補土')).toHaveCount(0);
  await expect(page.getByText('尚未登入').first()).toBeVisible();
  await expect(page.getByText('已同步')).toHaveCount(0);
});

test('Chinese 恩德 role still opens Ende board', async ({ page }) => {
  await page.goto('index.html?preview=1&role=恩德');
  await expect(page.getByText(/恩德的任務/).first()).toBeVisible();
  await expect(page.getByText('雪婷 施作保護工程')).toBeVisible();
});

test('dispatch edit can change 工務自建 after focusing the title', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'employee-todo-profile-v1',
      JSON.stringify({
        displayName: '羊',
        role: 'assistant',
        fieldPin: '2468',
        linkedAt: Date.now(),
      }),
    );
  });
  await page.goto('index.html?mockSheet=1&role=paigong');
  await expect(page.getByText('派工', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByText('恩德', { exact: true }).first().click();
  const card = page.locator('.task-card').filter({ hasText: '跟786約時間送床底' }).first();
  await expect(card).toBeVisible();
  await card.getByText('編輯').click();
  await expect(page.locator('.task-card.is-editing')).toBeVisible();
  await page.getByLabel('編輯標題').click();
  await page.locator('.task-card.is-editing select').selectOption('豪哥');
  await page.waitForTimeout(400);
  await expect(page.locator('.task-card.is-editing')).toBeVisible();
  await expect(page.locator('.task-card.is-editing select')).toHaveValue('豪哥');
  await page.getByLabel('派工說明').click();
  await page.waitForTimeout(400);
  await expect(page.locator('.task-card.is-editing')).toBeVisible();
  await page.locator('body').click({ position: { x: 8, y: 8 } });
  await expect(page.getByText('派自 豪哥').first()).toBeVisible();
});

test('mock login shows real tasks and complete moves to done', async ({ page }) => {
  await page.goto('index.html?mockSheet=1&role=ende');
  await expect(page.getByText('模擬真單：廚具收尾')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('已同步').first()).toBeVisible();
  await expect(page.getByText('751')).toHaveCount(0);
  const card = page.locator('li, article, .task-card, label').filter({ hasText: '模擬真單：廚具收尾' }).first();
  const box = page.getByRole('checkbox').first();
  if (await box.count()) {
    await box.check({ force: true });
  } else {
    await card.click();
  }
  await expect(page.getByText('已完成').first()).toBeVisible();
  await expect(page.getByText('模擬真單：廚具收尾')).toBeVisible();
});
