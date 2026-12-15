import { test, expect } from "@playwright/test";

async function openProduct(page, id, cat = "jingshui") {
  await page.goto(`/#cat=${cat}&product=${id}`, { waitUntil: "networkidle" });
  await page.waitForSelector("#modal-backdrop.visible", { timeout: 20000 });
}

test.describe("商城小視窗 v3", () => {
  test("關閉鍵置中、運費句只出現一次", async ({ page }) => {
    await openProduct(page, 14009);
    const close = page.locator("#detail-close");
    const box = await close.boundingBox();
    expect(box).toBeTruthy();
    const text = await page.locator("#modal").innerText();
    const count = (text.match(/運費另計/g) || []).length;
    expect(count).toBe(1);
    expect(text).toContain("下單後將以 LINE 告知運費、付款與寄送方式。");
    expect(text).not.toMatch(/·\s*運費另計/);
    const ctaBox = await page.locator("#add-cart").boundingBox();
    const noteBox = await page.locator("#modal .line-note").first().boundingBox();
    expect(noteBox.y).toBeGreaterThanOrEqual(ctaBox.y - 2);
  });

  test("有說明欄、惡意 script 不會執行", async ({ page }) => {
    let alerted = false;
    page.on("dialog", async (d) => { alerted = true; await d.dismiss(); });
    await openProduct(page, 14009);
    await expect(page.locator("#detail-desc-scroll")).toContainText("主機");
    await expect(page.locator("#detail-desc-scroll table")).toBeVisible();
    await openProduct(page, 88801);
    expect(alerted).toBeFalsy();
    await expect(page.locator("#detail-desc-scroll script")).toHaveCount(0);
  });

  test("無說明商品不顯示說明欄", async ({ page }) => {
    await openProduct(page, 14010);
    await expect(page.locator("#detail-desc-wrap")).toBeHidden();
  });

  test("縮圖切換與放大層", async ({ page }) => {
    await openProduct(page, 14009);
    const main = page.locator("#gallery-main img");
    const before = await main.getAttribute("src");
    await page.locator("#gallery-thumbs button").nth(1).click();
    const after = await main.getAttribute("src");
    expect(after).not.toBe(before);
    await main.click();
    await expect(page.locator("#gallery-lightbox.open")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#gallery-lightbox.open")).toHaveCount(0);
    await expect(page.locator("#modal-backdrop.visible")).toBeVisible();
  });

  test("YouTube 靜音自動播放、關閉後卸載", async ({ page }) => {
    await expect(page.locator("iframe[src*='youtube']")).toHaveCount(0);
    await openProduct(page, 14009);
    const iframe = page.locator("#detail-yt-slot iframe");
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("src", /mute=1/);
    await expect(iframe).toHaveAttribute("src", /autoplay=1/);
    await page.locator("#detail-close").click();
    await expect(page.locator("#modal-backdrop.visible iframe[src*='youtube']")).toHaveCount(0);
  });

  test("LINE、自取、深連結", async ({ page }) => {
    await openProduct(page, 14011);
    const line = page.locator("#modal .line-inquire").first();
    await expect(line).toHaveAttribute("href", "https://line.me/R/ti/p/@uis9604v");
    await expect(page.locator("#modal .pickup-note").first()).toHaveText("台南店、高雄店可自取");
    await page.goto("/#product=99001", { waitUntil: "networkidle" });
    await page.waitForSelector("#modal-backdrop.visible", { timeout: 20000 });
    await expect(page.locator("#detail-title")).toContainText("分頁外深連結");
  });

  test("規格切換改價", async ({ page }) => {
    await openProduct(page, 14011);
    const price = page.locator("#detail-price");
    const p1 = await price.textContent();
    await page.selectOption("#spec", { index: 1 });
    const p2 = await price.textContent();
    expect(p1).not.toBe(p2);
  });

  test("手機底欄固定與自取", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openProduct(page, 14009);
    await expect(page.locator("#modal-mobile-bar")).toBeVisible();
    await expect(page.locator("#modal-mobile-bar #add-cart-mobile")).toBeVisible();
    await expect(page.locator("#modal-mobile-bar .pickup-note")).toHaveText("台南店、高雄店可自取");
  });

  test("iframe srcdoc 會被拿掉", async ({ page }) => {
    let alerted = false;
    page.on("dialog", async (d) => { alerted = true; await d.dismiss(); });
    await openProduct(page, 14009);
    const iframe = page.locator("#detail-desc-scroll iframe").first();
    await expect(iframe).toHaveAttribute("src", /youtube-nocookie/);
    await expect(iframe).not.toHaveAttribute("srcdoc", /.+/);
    expect(alerted).toBeFalsy();
  });

  test("WEBCAT_MODAL_V3 關閉時舊版圖庫與加購可見", async ({ page }) => {
    await page.addInitScript(() => { window.WEBCAT_MODAL_V3 = false; });
    await page.goto("/?legacy=1#cat=jingshui&product=14010", { waitUntil: "networkidle" });
    await page.waitForSelector("#modal-backdrop.visible", { timeout: 20000 });
    await expect(page.locator("#gallery .ph")).toBeVisible();
    await expect(page.locator("#gallery-main")).toBeHidden();
    await expect(page.locator("#add-cart")).toBeVisible();
    await expect(page.locator("#detail-desc-wrap")).toBeHidden();
  });

  test("手機加購防連點", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openProduct(page, 14010);
    const mobile = page.locator("#add-cart-mobile");
  await mobile.click();
    await expect(mobile).toBeDisabled();
    await mobile.click({ force: true, timeout: 500 }).catch(() => {});
    const toast = page.locator("#cart-toast.visible");
    await expect(toast).toHaveCount(1);
  });

  test("加入購物車後提示帶「前往購物車」連結且停留夠久", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openProduct(page, 14010);
    await page.locator("#add-cart-mobile").click();
    const link = page.locator("#cart-toast.visible a");
    await expect(link).toHaveText("前往購物車");
    await expect(link).toHaveAttribute("href", /\/cart\/?$/);
    await page.waitForTimeout(3500);
    await expect(page.locator("#cart-toast.visible")).toHaveCount(1);
  });

  test("同站加購不帶 Cart-Token（讓 /cart/ 吃得到 cookie 購物車）", async ({ page }) => {
    await page.addInitScript(() => { window.WEBCAT_CART_COOKIE_MODE = true; });
    await openProduct(page, 14010);
    await page.locator("#add-cart").click();
    await expect(page.locator("#cart-toast.visible a")).toBeVisible();
    const calls = await page.evaluate(() => window.__cartCalls);
    const add = calls.find((c) => c.url.includes("add-item"));
    expect(add.headers["Cart-Token"]).toBeUndefined();
    expect(add.headers["Nonce"]).toBe("nonce-test");
  });

  test("加入後購物車仍是空的要明確顯示錯誤", async ({ page }) => {
    await page.addInitScript(() => { window.__cartAddEmpty = true; });
    await openProduct(page, 14010);
    await page.locator("#add-cart").click();
    await expect(page.locator("#cart-toast.visible")).toContainText("無法加入購物車");
  });
});
