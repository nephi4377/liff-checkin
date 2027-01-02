# 2027-01-02 — 客人可查自己的單並取消尚未成立的單

## Diff／目的
客人自行取消後端原本沒接上。這次讓「我的訂單」帶 LINE 登入，只能取消自己、還沒成立也還沒出貨的單。不退款。

## 技術
- `modules/shop/customer-orders.html`、`shared/js/shop_api.js`
- 客人商店 LIFF 編號仍是空的；沒設定時頁面不會匿名呼叫後端
- 主控台沒有這頁入口

## 驗證
- [x] `node modules/shop/tools/test-customer-orders-cancel.js`
- [x] `node modules/shop/tools/test-orders-line-cancel.js`
