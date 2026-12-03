# 商城商品小視窗 v3 交件總報告（2026-12-03 Asia/Taipei）

- 階段 0～9：還原點、測試台、交付 `page-12886-new.html` 完成；未連正式 WP、未部署。
- Codex 修補：YouTube iframe 以 hostname 白名單判斷並移除 `srcdoc`；`WEBCAT_MODAL_V3=false` 時舊版 `#gallery` 與加購可見；手機自取只隱藏桌面版 `.pickup-note.modal-v3-desktop-cta`；`addToCart` 同步 disable 桌面／手機按鈕並防連點。
- **原廠對照（630 件）**：已程式化查櫻花官網 `Product/Content` 單品頁（sitemap 96 頁＋`<p class="model">` 精確比對）；找到 **62** 筆 `pending_review`；其餘 `no_official_page`（含 **14009/P0532**：官網無該型號單品頁，非櫻花首頁／非商城）。K&B、一太、Z、Panasonic、其他：本次官網未找到合格單品頁（0）。
- CSV（僅有網址者）：`deliverables/official-pages-found.csv`（62 列＋表頭）。
- 測試台原廠：`test-harness/fixtures/official-pages.fixture.json`（與正式表分離）。
- **預設開關**：測試台 v3 開、`WEBCAT_OFFICIAL_MODE=preview`；交付 HTML v3 開、`formal`（僅 `approved` 顯示原廠連結）。
- **還原點**：`current/page-12886-content.html`（`page-12886.bak-2026-12-03-1500-tpe.html`）。
- **與規格偏離**：沒有；正式 12886 未對照 live（待上線前再對一次）。
- **待審**：原廠 **62** 筆 `pending_review`；其餘 568 筆無官網單品頁紀錄。
- **已知限制**：櫻花 SPA 未收錄於 sitemap 的型號無法自動比對；手機省流量可能不 autoplay YouTube。