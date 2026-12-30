# 2026-12-22 — 未付款單保持可操作，並可補登客人 LINE

## Diff／目的
部署後主控台商店訂單看起來都像未成立，超過 7 天的單也不能報價或確認收款。正式官網目前 4 筆都還沒付款、也還沒完成。員工要能繼續處理。LINE 按鈕灰掉，是因為這 4 筆都沒記下客人 LINE；頁面先前也不能補登。

## 技術
- 未付款單不再因超過天數變成只能看的卡片
- 已付款仍顯示已成立；官網已完成仍顯示已完結
- 員工可補登客人 LINE
- 可打開的 LINE 代號才開對話；系統編號只記下，且另存，不互相蓋掉
- build `26.12.22.3-line-contact`
- 合併：[#460](https://github.com/nephi4377/liff-checkin/pull/460) → `b780994c`（2026-12-22 11:39 台北）
- Pages：[50965027604](https://github.com/nephi4377/liff-checkin/actions/runs/50965027604) success
- 正式頁：`https://info.tanxin.space/modules/shop/orders-line.html` build `26.12.22.3-line-contact`
- 備份：`/cursor/stores/bc-d19b3ef0-82b4-446e-8016-9d87e5589e85/internal/bak/CODING_20261222_before-operable-line/`

## 驗證
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [x] 本機示意頁 build 26.12.22.2：37475 待匯款且可確認收款；TXS-10002 仍已成立；可補登 LINE
- [x] 本機示意頁 build 26.12.22.3：37475 補登 `guest.line` 後可連到 LINE；TXS-10001 先顯示系統編號不能開對話，再補登後才可連；未付款單仍可報價或確認收款
- [x] 正式頁 banner 寫超過 7 天會先提醒，單還能繼續報價或確認收款
- [ ] 請從 LINE 開主控台，確認 28652、28124 可報價，37475、37474 可確認收款，並可補登客人 LINE
