# 商城商品小視窗 v3（離線開發包）

僅供開發與交付，**不要**直接覆蓋正式 `/shop/` 頁。

## 路徑

- 還原點：`current/page-12886-content.html`
- 交付貼上：`deliverables/page-12886-new.html`
- 原廠對照：`deliverables/official-pages.json`
- 規格：`SPEC.md`
- 總報告：`REPORT.md`

## 本機

```bash
cd modules/shop/modal-v3
npm install
npm run build      # 產生 deliverable + test-harness/index.html
npm test           # 禁詞掃描 + Playwright
npm run serve      # http://127.0.0.1:9323
```