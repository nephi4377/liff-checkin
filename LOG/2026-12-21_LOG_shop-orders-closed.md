# 2026-12-21 — 商店訂單已完結不再顯示確認收款

## Diff／目的
官網商店訂單 37475、37474 已完結，畫面仍顯示待匯款與確認收款，且黃字寫已到期。官網處理中／已完成改顯示已成立；已取消、已到期不再給報價或確認收款。

補充：同兩筆「連到這位客人的 LINE」灰掉。判定是訂單沒記下客人 LINE（官網結帳通常不會自動帶），不是已完結擋下、也不是按鈕壞掉。文案與示意單改成對齊這個事實。

## 技術
- `modules/shop/orders-line.html`、`shared/js/shop_api.js`、`spa/app.js`、`index.html`
- build `26.12.21.2-line-missing`
- 沒有部署

## 驗證
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [x] 上線後：Pages 綠；build 26.12.21.2；示意自測通過（見截圖 after-deploy-）

## 部署
- 合併：liff-checkin #453 → `cb7fcf54`（2026-12-21 15:29 Asia/Taipei）
- Pages：run 50751665656 成功
- 正式站 build：`26.12.21.2-line-missing`（info.tanxin.space 已讀到）
- 自測：示意頁 37475 已成立、無確認收款、LINE 灰；到期單無確認收款；待匯款單仍有確認收款
- 截圖：`/cursor/stores/bc-d19b3ef0-82b4-446e-8016-9d87e5589e85/media/shop-orders/after-deploy-*.png`
