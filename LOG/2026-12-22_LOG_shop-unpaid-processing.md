# 2026-12-22 — 處理中但未收款不再顯示已成立

## Diff／目的
主控台訂單 28652、28124 畫面顯示已成立（已付款），但這兩筆還沒確認收款。本店結帳後官網常常直接是處理中，不能把處理中當成已付款。

## 技術
- 員工頁不再把官網處理中當成已成立
- 已完成仍顯示已完結
- 已取消、已退款優先於已成立
- 未收款的處理中單可依報價與到期規則操作
- build `26.12.22.1-unpaid-processing`
- 合併前先併入 main，衝突只在版號與測試句；兩邊修正都留
- 合併：[#458](https://github.com/nephi4377/liff-checkin/pull/458) → `86c11b27`（2026-12-22 10:06 台北）
- Pages：[50950766711](https://github.com/nephi4377/liff-checkin/actions/runs/50950766711) success；正式頁 build `26.12.22.1-unpaid-processing`

## 驗證
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [x] 本機示意頁：build 26.12.22.1；37475 顯示已到期（未成立）；TXS-10002 仍已成立
- [x] 正式站：處理中不再當成已成立；有通行票就帶上
- [ ] 請開主控台看 28652、28124 是否為已到期（未成立）
