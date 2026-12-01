# 2026-12-01 派工家穎同步（名字角色＋工務寫回）

## Diff／目的

家穎畫面未同步：名單缺人、bridge 不寫 workers、`?role=家穎` 掉回入口。前端改名字角色／穩定 id，並呼叫後端 `todo_upsert_workers`。

## 技術

- PR：liff-checkin #384（`cursor/dispatch-jiaying-sync-1e5f`）
- 檔：`modules/projects/employee-todo/sheet-bridge.js`、`assets/index-B0wpJKiW.js`、`index.html`（`et-build=20261201jiaying`）、`employee-todo-src/src/role.js`
- 配對後端：Backend_GAS #413（須先上線）
- 備份：Git／PR；Pages 由 `main` 自動建置
- 部署：merge `main` `6426f7cf` → [pages build](https://github.com/nephi4377/liff-checkin/actions/runs/46569213544) 綠；`et-build=20261201jiaying`
- 專屬網址：`https://info.tanxin.space/modules/projects/employee-todo/?role=家穎`

## 驗證

- [x] 本機 preview：`?role=家穎` 進工務畫面；入口含家穎
- [x] CI（employee-todo／整合等）綠
- [x] Pages 建置綠燈（run 46569213544）
- [x] 正式站 `et-build=20261201jiaying`；`?role=家穎` 為工務畫面（未登入可見標題／登入條；hub 未登入仍只有預設恩德／阿勇，登入後才載 Sheet 名單）
