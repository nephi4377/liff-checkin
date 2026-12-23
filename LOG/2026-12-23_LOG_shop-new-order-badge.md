# 2026-12-23 — 官網新訂單紅色泡泡

## Diff／目的
官網有新單時，員工打開主控台看不出還有沒處理的單。權限至少 3 的人現在會在「官網商店訂單」卡片與訂單列表標題旁看到紅色泡泡。

## 技術
- 泡泡只算還沒報價的單
- 待匯款、已成立、已取消不算
- 只看過、還沒報價，泡泡還在
- 準備上線：只合前端 PR #468，不合其他文件 PR
- 備份：`/cursor/stores/bc-d19b3ef0-82b4-446e-8016-9d87e5589e85/internal/bak/CODING_20261223_before-shop-new-order-badge/`
- 上線前正式頁仍是 build `26.12.22.3-line-contact`

## 驗證
- [x] `node modules/shop/tools/test-new-order-badge.js`
- [x] `node modules/shop/tools/test-orders-line-closed-status.js`
- [x] `node modules/shop/tools/test-orders-line-token-wait.js`
- [x] 本地主控台與訂單列表：有待報價看得到紅泡泡，沒有就看不到
- [x] 示意列表把最後一筆待報價報完後，紅泡泡消失
- [x] 沒有待報價時，空的紅泡泡不會留在標題旁
- [ ] 合併後等正式頁換成 build `26.12.23.2-new-order-badge`
- [ ] 未登入訂單頁仍請人回主控台
- [ ] 已登入主控台紅泡泡：沒有正式帳則未驗證
