import { test, expect } from '@playwright/test';

test.describe('甘特獨立測試頁', () => {
  test('示範案件可載入；模擬讀取失敗不顯示尚無排程', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('gantt-bar').first()).toBeVisible();

    await page.getByTestId('btn-fail-load').click();
    await expect(page.getByTestId('gantt-load-error')).toBeVisible();
    await expect(page.getByTestId('gantt-load-error')).toContainText('讀取失敗，不是沒有排程');
    await expect(page.getByTestId('gantt-empty')).toHaveCount(0);
  });

  test('模擬存檔失敗顯示沒有存成功', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('btn-fail-save').click();
    await expect(page.getByTestId('gantt-status')).toContainText('沒有存成功');
    await expect(page.getByTestId('gantt-status')).not.toContainText('已儲存');
  });

  test('電腦可拖整條並取消（Esc）', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-bar').first()).toBeVisible({ timeout: 15000 });
    const bar = page.getByTestId('gantt-bar').nth(2); // 木作
    const box = await bar.boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 5 });
    await expect(page.getByTestId('gantt-drag-tip')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);
    // 取消後不應留下預覽套用
    await expect(page.getByTestId('gantt-preview')).toHaveCount(0);
  });
});

test.describe('主控台開關預設關閉', () => {
  test('無 ganttTest 參數時不出現測試工具列', async ({ page }) => {
    await page.goto('/modules/projects/managementconsole.html?id=752');
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('gantt-test-toolbar')).toHaveCount(0);
    await expect(page.locator('#schedule-container .gantt-root')).toHaveCount(0);
  });
});

test.describe('套範本保護與手機長按', () => {
  test('已有排程時加入缺少工種不蓋既有日期', async ({ page }) => {
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });
    const before = await page.locator('.gantt-side-row').count();
    page.once('dialog', async (d) => {
      expect(d.message()).toContain('既有日期不改');
      await d.accept();
    });
    await page.getByRole('button', { name: '加入缺少的工種' }).click();
    await expect(page.locator('.gantt-side-row')).toHaveCount(before + 1);
    // 木作主體日期應仍為示範的 11/23
    const woodDates = page.locator('.gantt-side-row').filter({ hasText: '木作工程' }).locator('input[data-field="plannedStart"]');
    await expect(woodDates.first()).toHaveValue('2026-11-23');
  });

  test('觸控短滑不進拖拉；長按後可拖', async ({ browser }) => {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    const bar = page.getByTestId('gantt-bar').nth(2);
    await expect(bar).toBeVisible({ timeout: 15000 });
    const box = await bar.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    // 短觸＝不應進入拖曳
    await page.touchscreen.tap(x, y);
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);

    // 長按：在元素上派發 touch pointer，等待 500ms+
    await bar.evaluate((el, pos) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          clientX: pos.x,
          clientY: pos.y,
          pointerType: 'touch',
          pointerId: 9,
          buttons: 1,
        })
      );
    }, { x, y });
    await page.waitForTimeout(560);
    await page.evaluate((pos) => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: pos.x + 70,
          clientY: pos.y,
          pointerType: 'touch',
          pointerId: 9,
          buttons: 1,
        })
      );
    }, { x, y });
    await expect(page.getByTestId('gantt-drag-tip')).toBeVisible({ timeout: 2000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);
    await context.close();
  });
});

test.describe('手機視口版面與工具列可讀性', () => {
  test('390×844 工具列按鈕有字且字色可辨；左欄不與時間軸交疊', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const toolbar = page.locator('.gantt-toolbar');
    const buttons = toolbar.locator('button:not([disabled])');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(3);

    for (let i = 0; i < count; i++) {
      const btn = buttons.nth(i);
      const text = (await btn.innerText()).trim();
      expect(text.length).toBeGreaterThan(0);
      const colors = await btn.evaluate((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, backgroundColor: s.backgroundColor };
      });
      const same =
        colors.color === colors.backgroundColor ||
        (colors.color === 'rgb(255, 255, 255)' && colors.backgroundColor === 'rgba(0, 0, 0, 0)');
      expect(same).toBe(false);
    }

    const layout = await page.evaluate(() => {
      const side = document.querySelector('.gantt-sidebar');
      const main = document.querySelector('[data-testid="gantt-main"]');
      if (!side || !main) return null;
      const sr = side.getBoundingClientRect();
      const mr = main.getBoundingClientRect();
      const gap = mr.left - sr.right;
      const overlap =
        Math.min(sr.right, mr.right) - Math.max(sr.left, mr.left);
      return {
        sideWidth: sr.width,
        gap,
        overlap,
        gridCols: getComputedStyle(document.querySelector('.gantt-body')).gridTemplateColumns,
      };
    });
    expect(layout).toBeTruthy();
    expect(layout.sideWidth).toBeLessThanOrEqual(130);
    expect(layout.overlap).toBeLessThanOrEqual(1);
    expect(layout.gap).toBeGreaterThanOrEqual(-1);

    await context.close();
  });

  test('手機左欄預設精簡；展開才見日期欄', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const firstRow = page.locator('.gantt-side-row').first();
    await expect(firstRow.locator('.gantt-side-fields')).toBeHidden();
    await expect(firstRow.locator('.gantt-side-expand')).toBeVisible();
    await firstRow.locator('.gantt-side-expand').click();
    await expect(firstRow).toHaveClass(/is-expanded/);
    await expect(firstRow.locator('input[data-field="plannedStart"]')).toBeVisible();
    await context.close();
  });
});
