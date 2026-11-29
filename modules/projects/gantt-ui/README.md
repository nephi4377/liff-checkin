# 工程排程甘特圖｜獨立測試版

- **預設關閉**：正式主控台卡片排程不受影響。
- **開啟**：主控台 URL 加 `?ganttTest=1`，到「工程排程」切換「甘特圖測試」。
- **獨立測試頁**：`/modules/projects/gantt-test.html?ganttTest=1&demo=1`
- **日期計算**：`../gantt-engine/`（純函式，與畫面分離）
- **測試**：`npm test`（單元）／`npm run test:e2e`（Playwright）

詳見 Project 規格書「甘特圖升級說明 v1.1」與交件總報告。
