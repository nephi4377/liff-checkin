# 2026-12-23 — 派工／恩德頁穩定修正部署

## Diff／目的
上線派工穩定修正：未登入空清單不再顯示「已同步」；未登入不能在畫面上新增假單；勾完成時完成時間改記成數字，避免舊單被立刻清掉。

## 技術
- PR：liff-checkin [#464](https://github.com/nephi4377/liff-checkin/pull/464)
- 合進 `main`：`464eb8b0`（2026-12-23 08:46 台北）
- 換包標記：`et-build=20261222stable`
- Pages：[51211687140](https://github.com/nephi4377/liff-checkin/actions/runs/51211687140) success
- 部署紀錄：[51211689962](https://github.com/nephi4377/liff-checkin/actions/runs/51211689962) success
- 備份：`/cursor/stores/bc-d19b3ef0-82b4-446e-8016-9d87e5589e85/internal/bak/CODING_20261223_before-ende-todo-stable-deploy/`
- 未改試算表真單、未改 LINE token、未部署後端
- Gantt `unit-and-e2e` 仍失敗（拖曳預覽），與這次派工無關

## 驗證
- [x] Employee todo `vitest-and-e2e` 通過
- [x] Pages 建置綠燈；正式頁 `et-build=20261222stable`
- [x] 未登入 hub／派工／恩德／`?role=恩德` 看不到 751 補土；恩德與派工角落顯示「尚未登入」，沒有「已同步」
- [ ] 請用 LINE 登入後看真單、勾完成是否進已完成、派工編輯能否改誰派的
