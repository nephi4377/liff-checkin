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
    await expect(firstRow.locator('.gantt-side-expand')).toBeVisible();
    await expect(firstRow.locator('.gantt-side-expand')).toHaveText('收合');
    await firstRow.locator('.gantt-side-expand').click();
    await expect(firstRow).not.toHaveClass(/is-expanded/);
    await expect(firstRow.locator('.gantt-side-expand')).toHaveText('編日期');
    await context.close();
  });
});

test.describe('手機水平捲與列內容完整', () => {
  test('390×844 水平滑桿可見；拖滑桿或按 ▶ 會改 scrollLeft', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const hscroll = page.getByTestId('gantt-hscroll');
    await expect(hscroll).toBeVisible();

    const before = await page.evaluate(() => {
      const main = document.querySelector('[data-testid="gantt-main"]');
      return main ? main.scrollLeft : 0;
    });

    await page.locator('[data-gantt-hscroll="right"]').tap();
    await page.waitForTimeout(200);

    const afterBtn = await page.evaluate(() => {
      const main = document.querySelector('[data-testid="gantt-main"]');
      return main ? main.scrollLeft : 0;
    });
    expect(afterBtn).toBeGreaterThan(before);

    const changedByRange = await page.evaluate(() => {
      const main = document.querySelector('[data-testid="gantt-main"]');
      const range = document.querySelector('[data-gantt-hscroll="range"]');
      if (!main || !range) return { ok: false, reason: 'missing' };
      const max = Number(range.max) || 0;
      const target = Math.min(max, Math.max(0, Math.round(max * 0.25)));
      const prev = main.scrollLeft;
      range.value = String(target);
      range.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        ok: Math.abs(main.scrollLeft - target) <= 8 || Math.abs(main.scrollLeft - prev) > 1,
        scrollLeft: main.scrollLeft,
        target,
      };
    });
    expect(changedByRange.ok).toBe(true);

    await context.close();
  });

  test('390×844 工種列四項元素不超出列框', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const fits = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.gantt-side-row:not(.is-expanded)')];
      return rows.every((row) => {
        const box = row.getBoundingClientRect();
        const selectors = ['.trade-name', '.days-meta', '.gantt-status-badge', '.gantt-side-expand'];
        return selectors.every((sel) => {
          const el = row.querySelector(sel);
          if (!el || el.offsetParent === null) return sel === '.gantt-status-badge' || sel === '.gantt-side-expand';
          const r = el.getBoundingClientRect();
          const pad = 1;
          return (
            r.top >= box.top - pad &&
            r.bottom <= box.bottom + pad &&
            r.left >= box.left - pad &&
            r.right <= box.right + pad
          );
        });
      });
    });
    expect(fits).toBe(true);

    await context.close();
  });

  test('手機手指水平滑時間軸會改 scrollLeft', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const main = page.locator('[data-testid="gantt-main"]');
    const box = await main.boundingBox();
    expect(box).toBeTruthy();
    const startX = box.x + box.width * 0.65;
    const endX = box.x + box.width * 0.25;
    const y = box.y + 120;

    await main.evaluate((el) => {
      el.scrollLeft = Math.min(el.scrollWidth, 480);
    });
    const before = await main.evaluate((el) => el.scrollLeft);
    expect(before).toBeGreaterThan(40);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(startX), y: Math.round(y) }],
    });
    for (let i = 1; i <= 8; i++) {
      const x = startX + ((endX - startX) * i) / 8;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);

    const after = await main.evaluate((el) => el.scrollLeft);
    expect(Math.abs(after - before)).toBeGreaterThan(8);

    await context.close();
  });

  test('手機長按甘特條出現拖曳高亮；左右把手可進拖拉', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    const bar = page.getByTestId('gantt-bar').nth(2);
    await expect(bar).toBeVisible({ timeout: 15000 });
    const box = await bar.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.evaluate(
      ({ x: cx, y: cy }) => {
        const el = document.elementFromPoint(cx, cy)?.closest?.('.gantt-bar-planned');
        if (!el) return;
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            pointerType: 'touch',
            pointerId: 42,
            buttons: 1,
          })
        );
      },
      { x, y }
    );
    await expect(bar).toHaveClass(/is-press-pending/, { timeout: 500 });
    await page.waitForTimeout(560);
    await expect(bar).toHaveClass(/is-dragging/);
    await expect(page.getByTestId('gantt-drag-tip')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gantt-drag-tip')).toHaveCount(0);

    const handle = bar.locator('.gantt-handle.right');
    const handleBox = await handle.boundingBox();
    await handle.evaluate(
      (el, pos) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            clientX: pos.x,
            clientY: pos.y,
            pointerType: 'touch',
            pointerId: 43,
            buttons: 1,
          })
        );
      },
      { x: handleBox.x + 6, y: handleBox.y + handleBox.height / 2 }
    );
    await page.waitForTimeout(320);
    await expect(bar).toHaveClass(/is-dragging/);
    await page.keyboard.press('Escape');

    await context.close();
  });

  test('展開另一列時先前按鈕文字回到編日期', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const rows = page.locator('.gantt-side-row');
    const first = rows.nth(0);
    const second = rows.nth(1);
    await first.locator('.gantt-side-expand').click();
    await expect(first.locator('.gantt-side-expand')).toBeVisible();
    await expect(first.locator('.gantt-side-expand')).toHaveText('收合');
    await second.locator('.gantt-side-expand').click();
    await expect(first.locator('.gantt-side-expand')).toHaveText('編日期');
    await expect(second.locator('.gantt-side-expand')).toHaveText('收合');

    await context.close();
  });
});

test.describe('第三輪手機觸控（CDP）', () => {
  test('390×844 未捲頁時水平滑桿 y+height 在視窗內', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const check = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="gantt-hscroll"]');
      if (!el || el.hidden) return { ok: false, reason: 'hscroll-missing' };
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      return {
        ok: r.top >= -1 && r.bottom <= vh + 1,
        top: r.top,
        bottom: r.bottom,
        vh,
      };
    });
    expect(check.ok, JSON.stringify(check)).toBe(true);

    await context.close();
  });

  test('長按甘特條 600ms 右移 90px：主區不捲、有預覽、約 2 天', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?ganttTest=1&demo=1');
    const bar = page.getByTestId('gantt-bar').nth(2);
    await expect(bar).toBeVisible({ timeout: 15000 });
    const box = await bar.boundingBox();
    expect(box).toBeTruthy();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    const main = page.locator('[data-testid="gantt-main"]');
    const scrollBefore = await main.evaluate((el) => el.scrollLeft);
    const leftBefore = await bar.evaluate((el) => {
      const m = el.style.left?.match(/^([\d.]+)px$/);
      return m ? Number(m[1]) : el.offsetLeft;
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
    });
    await page.waitForTimeout(600);
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const nx = x + (90 * i) / steps;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(nx), y: Math.round(y) }],
      });
      await page.waitForTimeout(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);

    const scrollAfter = await main.evaluate((el) => el.scrollLeft);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(3);

    await expect(page.getByTestId('gantt-preview')).toBeVisible({ timeout: 3000 });

    const leftAfter = await bar.evaluate((el) => {
      const m = el.style.left?.match(/^([\d.]+)px$/);
      return m ? Number(m[1]) : el.offsetLeft;
    });
    const pxMoved = leftAfter - leftBefore;
    expect(pxMoved).toBeGreaterThanOrEqual(70);
    expect(pxMoved).toBeLessThanOrEqual(100);

    await context.close();
  });

  test('展開第一列後第二列左欄與時間列 top 誤差 ≤2px', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/modules/projects/gantt-test.html?demo=1');
    await expect(page.getByTestId('gantt-root')).toBeVisible({ timeout: 15000 });

    const firstRow = page.locator('.gantt-side-row').first();
    await firstRow.locator('.gantt-side-expand').click();
    await page.waitForTimeout(250);

    const align = await page.evaluate(() => {
      const sides = [...document.querySelectorAll('.gantt-side-row')];
      const gantts = [...document.querySelectorAll('.gantt-row')];
      if (sides.length < 2 || gantts.length < 2) {
        return { ok: false, reason: 'not-enough-rows' };
      }
      const sideTop = sides[1].getBoundingClientRect().top;
      const ganttTop = gantts[1].getBoundingClientRect().top;
      const diff = Math.abs(sideTop - ganttTop);
      return { ok: diff <= 2, diff, sideTop, ganttTop };
    });
    expect(align.ok, JSON.stringify(align)).toBe(true);

    await context.close();
  });
});
