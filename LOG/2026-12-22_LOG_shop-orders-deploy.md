# 2026-12-22 — 商店訂單兩項修正前端部署

## Diff／目的
上線通行票查員工，以及處理中未收款不再顯示已成立。兩支前端修正重疊，合併時兩邊都留。

## 技術
- 先合 [#455](https://github.com/nephi4377/liff-checkin/pull/455) → `bc5bba36`
- 再把 main 併進未收款分支，版號留 `26.12.22.1-unpaid-processing`，測試保留處理中不算已完結
- 再合 [#458](https://github.com/nephi4377/liff-checkin/pull/458) → `86c11b27`（2026-12-22 10:06 台北）
- Pages：[50950766711](https://github.com/nephi4377/liff-checkin/actions/runs/50950766711) success
- 正式頁：`https://info.tanxin.space/modules/shop/orders-line.html` build `26.12.22.1-unpaid-processing`
- 備份：`/cursor/stores/bc-d19b3ef0-82b4-446e-8016-9d87e5589e85/internal/bak/CODING_20261222_before-shop-deploy/`

## 驗證
- [x] 合併後兩支商店測試通過
- [x] 正式站有通行票就帶上，且只有已完成才算官網已完結
- [ ] 請開主控台看員工名單，以及 28652、28124 是否為已到期（未成立）
