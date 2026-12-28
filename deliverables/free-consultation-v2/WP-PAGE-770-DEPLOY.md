# WordPress page-id-770 上線步驟（`/free-consultation/`）

本輪**不直接改正式站**；上線時由有 WP 權限者依序操作。

## 1. 備份

1. 在 WP 後台匯出 **page-id-770** 修訂版或整頁 HTML 備份（Elementor／內容區）。
2. 記錄目前 **Easy Appointments** 短碼與設定（外掛本身保留，僅前台不再使用）。
3. 備份 WPCode snippet：`tanxin consult-copy-to-line` 全文至私密筆記或 repo 外備份。

## 2. 上傳靜態資源

將 `deliverables/free-consultation-v2/` 內檔案放到可 HTTPS 存取的路徑，例如：

- 媒體庫 ZIP 上傳後取得 `consult-form.css` / `consult-form.js` URL，或
- 子目錄如 `wp-content/uploads/tanxin-consult-v2/`

## 3. 嵌入新表單（取代 EA 前台）

在 page-770 **主要內容區**（或 Elementor HTML 小工具）貼上：

```html
<link rel="stylesheet" href="https://tanxin.space/wp-content/uploads/tanxin-consult-v2/consult-form.css">
<script>
  window.TANXIN_CONSULT_CONFIG = {
    apiBaseUrl: 'https://YOUR-WORKER.workers.dev',
    turnstileSiteKey: 'YOUR_TURNSTILE_SITE_KEY',
    lineUrl: 'https://lin.ee/2HMnY5u'
  };
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<!-- 表單骨架：可直接貼 deliverables/free-consultation-v2/index.html 的 body 內 #tx-consult-root 區塊，或改用 iframe/embed -->
<script src="https://tanxin.space/wp-content/uploads/tanxin-consult-v2/consult-form.js" defer></script>
```

> 實務上可將 `index.html` 中 `<div class="tx-consult-wrap">…</div>` 整段貼入頁面，並以媒體庫 URL 載入 CSS/JS。

刪除或註解原本 **Easy Appointments** 短碼／內嵌腳本區，避免雙表單。

## 4. 停用舊 WPCode（諮詢複製到 LINE）

在 WPCode 找到 **tanxin consult-copy-to-line**：

1. **停用**綁定 Easy Appointments 預約成功事件的兩段邏輯（勿刪除程式，僅關閉）。
2. 確認頁面不再注入舊 EA 事件監聽。

新管線改由 **Worker + TX03 輪詢** 推播內部群組。

## 5. GA4

確認頁面已載入官網 gtag；送出成功應觸發 `design_consultation_submit`，點官方 LINE 連結應觸發 `design_consultation_line`（由 `consult-form.js` 觸發）。

## 6. 上線後驗證

- 手機寬度 375px：必填欄、收合區、Turnstile、送出成功訊息。
- Worker 回傳 `consultation_id`（TXC-…）。
- TX03 輪詇收到 `webconsult:<id>` 推播（見 `deliverables/tx03/README.md`）。
- **勿**在測試環境對正式內部 LINE 群組發送真實訊息（使用 staging token／測試群組）。

## 7. 還原

保留 EA 外掛與舊 HTML 備份；若需還原，恢復 page-770 內容並重新啟用 WPCode 兩段邏輯即可。