# 工程排程甘特圖（新版）

- **正式主控台**：打開案件 →「工程排程」→ 切換「甘特圖（新版）」。預設仍是「卡片排程」，舊畫面不刪、不覆蓋。
- **緊急關閉入口**：URL 加 `?ganttNew=0`（或 `?ganttTest=0`）。
- **獨立示範頁**（免登入）：`/modules/projects/gantt-test.html?ganttTest=1&demo=1`
- **真實案獨立頁**（需登入）：`/modules/projects/gantt-test.html?ganttTest=1&demo=0&id=<案號>`
- **日期計算**：`../gantt-engine/`（純函式，與畫面分離）
- **存檔防呆**：儲存中… → 後端成功才「已儲存」；失敗保留畫面；讀取失敗鎖存檔；空內容／指紋不一致擋覆蓋。
- **左右對齊（第五輪）**：左欄工種列與右側色條列同步高度；桌面／手機每列 top／height 誤差 ≤1px。
- **測試**：`npm test`（單元）／`npm run test:e2e`（Playwright）

詳見 Project 規格書「甘特圖升級說明 v1.1」。
