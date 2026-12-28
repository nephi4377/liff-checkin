# 2026-12-21 — 商店訂單同時帶通行票

## Diff／目的
主控台商店訂單讀不到員工。登入票過期後，後端要用通行票向會計查員工；頁面改為有通行票就帶上，不要只在登入票空白時才帶。

## 技術
- `shared/js/shop_api.js`
- 合併時版號改跟同日未收款修正：`26.12.22.1-unpaid-processing`
- 合併：[#455](https://github.com/nephi4377/liff-checkin/pull/455) → `bc5bba36`（2026-12-22 10:05 台北）
- 正式畫面以隨後合併的 [#458](https://github.com/nephi4377/liff-checkin/pull/458) `86c11b27` 為準；通行票與未收款規則都留著

## 驗證
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] 正式站 `shop_api.js` 有通行票就帶上
- [ ] 上線後請用已登入主控台開官網商店訂單，確認不再出現讀不到員工資料
