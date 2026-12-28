# 2026-12-23 — 員工訂單頁可取消尚未成立的單

## Diff／目的
試單停在待報價時，紅泡泡不會消。員工頁加上「取消訂單」，先確認再取消。取消後列表與主控台紅泡泡重算。

## 技術
- `modules/shop/orders-line.html`、`shared/js/shop_api.js`、`spa/app.js`、`index.html`
- build `26.12.23.3-staff-cancel`，主控台 `26.12.23.4`
- 已成立、已取消不顯示取消
- 沒有部署

## 驗證
- [x] `node modules/shop/tools/test-orders-line-cancel.js`
- [x] `node modules/shop/tools/test-new-order-badge.js`
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] 示意頁：待報價可取消，取消後泡泡減少；待匯款也可取消；已成立沒有取消鈕
