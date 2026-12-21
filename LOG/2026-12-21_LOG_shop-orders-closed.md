# 2026-12-21 — 商店訂單已完結不再顯示確認收款

## Diff／目的
官網商店訂單 37475、37474 已完結，畫面仍顯示待匯款與確認收款，且黃字寫已到期。官網處理中／已完成改顯示已成立；已取消、已到期不再給報價或確認收款。

## 技術
- `modules/shop/orders-line.html`、`shared/js/shop_api.js`、`spa/app.js`、`index.html`
- build `26.12.21.1-closed-orders`
- 沒有部署

## 驗證
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [ ] 上線後：已完結單沒有確認收款鈕
