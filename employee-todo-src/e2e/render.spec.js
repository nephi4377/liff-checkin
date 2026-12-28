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

async function stubDispatchLogin(page, { loggedIn, delayMs = 0, tasks = [] }) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = Buffer.from(JSON.stringify({ exp, sub: 'U-test' })).toString('base64url');
  const token = `e30.${payload}.sig`;
  await page.addInitScript(
    ({ loggedIn: on, token: idToken }) => {
      window.liff = {
        init: async () => {},
        isLoggedIn: () => on,
        getIDToken: () => (on ? idToken : ''),
        isInClient: () => false,
        login: () => {},
        getProfile: async () => ({ displayName: '測試', userId: 'U-test' }),
      };
    },
    { loggedIn, token },
  );
  await page.route('https://static.line-scdn.net/liff/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '/* liff stubbed by test */',
    });
  });
  await page.route('https://script.google.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST,OPTIONS',
        },
      });
      return;
    }
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        success: true,
        tasks,
        officeTasks: [],
        workers: [
          { id: 'ops-ende', name: '恩德' },
          { id: 'ops-ayong', name: '阿勇' },
        ],
        assigners: ['雯姐'],
        deletedIds: [],
        updatedAt: Date.now(),
      }),
    });
  });
  await page.route('https://script.googleusercontent.com/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ success: true, tasks, officeTasks: [], workers: [], assigners: [], deletedIds: [], updatedAt: Date.now() }),
    });
  });
}

const LOADING_TASK = {
  id: 'mock-live-1',
  caseNo: '799',
  title: '高雄店 換軌道燈',
  assigneeId: 'ops-ayong',
  category: 'todo',
  urgency: 'normal',
  order: 0,
  completed: false,
  assigner: '雯姐',
  createdAt: Date.now() - 60000,
};

test('logged-in loading does not say 尚未登入 or ask to log in again', async ({ page }) => {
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
  await stubDispatchLogin(page, { loggedIn: true, delayMs: 3500, tasks: [LOADING_TASK] });
  await page.goto('index.html?role=paigong');
  await expect(page.getByText('派工', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('讀取中').first()).toBeVisible();
  await expect(page.getByText('尚未登入')).toHaveCount(0);
  await page.getByRole('button', { name: '＋ 給阿勇加工作' }).click();
  await expect(page.getByText('請先用 LINE 登入')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toHaveCount(0);
  await expect(page.getByText('高雄店 換軌道燈')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('已同步').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toHaveCount(0);
  await expect(page.getByText('尚未登入')).toHaveCount(0);
});

test('logged-in start enters the list before the sheet finishes loading', async ({ page }) => {
  await stubDispatchLogin(page, { loggedIn: true, delayMs: 3500, tasks: [LOADING_TASK] });
  await page.goto('index.html?role=paigong');
  await expect(page.getByRole('button', { name: '開始' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '開始' }).click();
  await expect(page.getByText('請先用 LINE 登入')).toHaveCount(0);
  await expect(page.getByText('派工', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('高雄店 換軌道燈')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toHaveCount(0);
});

test('failed list load keeps the retry button after add-work is tapped', async ({ page }) => {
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
  await stubDispatchLogin(page, { loggedIn: true, delayMs: 0, tasks: [] });
  await page.unroute('https://script.google.com/**');
  await page.route('https://script.google.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST,OPTIONS',
        },
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ success: false, message: 'LIFF 驗證失敗' }),
    });
  });
  await page.goto('index.html?role=paigong');
  await expect(page.getByText('清單未載入').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toBeVisible();
  await expect(page.getByText('LIFF 驗證失敗，請再按綠鈕重試')).toBeVisible();
  await page.getByRole('button', { name: '＋ 給阿勇加工作' }).click();
  await expect(page.getByText('清單還在讀取，請稍等')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toBeVisible();
  await expect(page.getByText('LIFF 驗證失敗，請再按綠鈕重試')).toBeVisible();
});

test('login button goes away after the logged-in list loads', async ({ page }) => {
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
  await stubDispatchLogin(page, { loggedIn: true, delayMs: 2500, tasks: [LOADING_TASK] });
  await page.goto('index.html?role=paigong');
  await page.evaluate(() => {
    const panel = document.createElement('div');
    panel.id = 'et-sheet-login-retry-panel';
    const btn = document.createElement('button');
    btn.textContent = '用 LINE 登入同步試算表';
    panel.appendChild(btn);
    document.body.appendChild(panel);
  });
  await expect(page.getByText('派工', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toBeVisible();
  await expect(page.getByText('高雄店 換軌道燈')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: '用 LINE 登入同步試算表' })).toHaveCount(0);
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
