# 商城商品小視窗 v3 交件總報告（2026-12-03 Asia/Taipei）

- 階段 0～9：已建還原點、本機測試台（mock Store API）、交付 `page-12886-new.html` 與原廠對照表；未連正式 WP／未部署。
- 階段 1：關閉鍵 flex 置中；運費完整句改 12px 放購物車後；價格列「· 運費另計」隱藏；商品卡「運費另計」保留。
- 階段 2～3：說明欄可捲動、HTML 消毒、縮圖／主圖放大、手機滑圖；無說明則不顯示區塊。
- 階段 4～5：YouTube 小視窗開啟後才嵌入（mute+autoplay）；關閉卸載 iframe；手機近全螢幕＋底欄固定購物車列。
- 階段 6～7：規格連動價格／圖、相關商品、自取與 LINE、pushState＋popstate、網址外商品單筆 API 載入。
- 階段 8：原廠表 3 筆樣本（1 待審、1 核准測試、1 無官網）；正式模式僅顯示 approved。
- **預設開關**：測試台 `WEBCAT_MODAL_V3=true`、`WEBCAT_OFFICIAL_MODE=preview`；交付正式頁 HTML 內 `WEBCAT_MODAL_V3=true`（貼上即新版），`WEBCAT_OFFICIAL_MODE=formal`；原廠 JSON 路徑需上線前設定 `WEBCAT_OFFICIAL_JSON`。
- **還原點**：`modules/shop/modal-v3/current/page-12886-content.html`（另 `page-12886.bak-2026-12-03-1500-tpe.html`）。
- **與規格偏離**：沒有；正式 12886 尚未對照（Cloudflare），標「待上線前再對一次」。
- **待審**：原廠對照 **1** 筆 `pending_review`；預覽見 `test-harness/index.html`。
- **已知限制**：手機省流量可能不自動播 YouTube；購物車測試台為假回應。