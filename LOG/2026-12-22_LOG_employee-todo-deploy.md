# 2026-12-22 — 派工未登入／已完成／編輯修正部署

## Diff／目的
上線派工修正：未登入不再露出 751 示範單；勾完成能對上試算表狀態；派工編輯時可改「誰派的」。須搭配後端一起生效。

## 技術
- PR：liff-checkin [#462](https://github.com/nephi4377/liff-checkin/pull/462)
- 合進 `main`：`6b15e9ec`（2026-12-22 14:51 台北）
- 換包標記：`et-build=20261222sync`
- Pages：[50994302312](https://github.com/nephi4377/liff-checkin/actions/runs/50994302312) success
- 配對後端：Backend_GAS [#501](https://github.com/nephi4377/Backend_GAS/pull/501) → `adcbfdb`，Web App `@758`
- 備份：`/cursor/stores/bc-d19b3ef0-82b4-446e-8016-9d87e5589e85/internal/bak/CODING_20261222_before-ende-todo-deploy/`
- 未改試算表真單、未改 LINE token
- Gantt `unit-and-e2e` 仍失敗（拖曳預覽），與這次派工無關；同日 [#460](https://github.com/nephi4377/liff-checkin/pull/460) 也是在這項失敗下合併

## 驗證
- [x] Employee todo `vitest-and-e2e` 通過
- [x] Pages 建置綠燈；正式頁 `et-build=20261222sync`
- [x] 未登入 hub／派工／恩德／`?role=恩德` 看不到 751 補土；畫面請先用 LINE 登入
- [x] 本機若先塞舊示範快取，未登入派工仍看不到 751
- [ ] 請用 LINE 登入後看真單、勾完成是否進已完成、派工編輯能否改工務自建
