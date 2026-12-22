# 2026-12-21 — 商店訂單同時帶通行票

## Diff／目的
主控台商店訂單讀不到員工。登入票過期後，後端要用通行票向會計查員工；頁面改為有通行票就帶上，不要只在登入票空白時才帶。

## 技術
- `shared/js/shop_api.js`
- build `26.12.21.3-staff-roster`
- 沒有部署

## 驗證
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [ ] 上線後：主控台開官網商店訂單應列出訂單（需先合併並部署會計、商店後端、前端）
