# 施工照壓字試用（內部）

給完全不懂程式的人試「選圖 → 填字 → 預覽／下載」。

## 怎麼用（白話）

1. 打開本頁（合併後路徑：`/tools/site-photo-watermark/`）。
2. 點「選圖／拍照」，選一張現場照。
3. 填日期（預設今天）、案號、案名；工程名與短說明可留空。
4. 選「施工紀錄版」或「美照／遊記版」。
5. 展開「進階」，貼上 TX03 通道給的 API 網址與通關暗號，按「儲存」與「測試連線」。
6. 按「開始壓字」→ 看預覽 → 下載。

## 動作流程

| 步驟 | 人做什麼 | 畫面呈現 | 結果／下一步 |
| --- | --- | --- | --- |
| 選圖 | 點框或拖曳／拍照 | 立刻顯示原圖與檔案大小 | 主按鈕可按 |
| 測試連線 | 按「測試連線」 | 「正在測試連線…」 | 成功＝綠字版本；失敗＝人話原因 |
| 壓字 | 按「開始壓字」 | 全屏「處理中」＋狀態列說明 | 成功＝右側預覽＋下載；失敗＝人話＋可再試 |

## 安全

- Token 只存在瀏覽器本機 `localStorage`，不進程式碼、不進網址。
- 圖片只送到你填的 API 網址。
- 頁面 `noindex`，不掛正式導覽。

## 契約對齊（服務端 PR #60）

- `GET /health`（可不帶 Token）
- `POST /v1/watermark` multipart；授權 `Authorization: Bearer` 或 `X-Api-Token`
- 錯誤碼：`unauthorized`／`too_large`／`unsupported_format`／`timeout` 等（見服務端 README）
- 接受 JPG／PNG／WebP；HEIC 前端與服務端皆拒
- CORS：服務端 `#60` 以 `WATERMARK_CORS_ORIGINS` 白名單放行（預設含 `info.tanxin.space` 與本機 `:8080`）

## 測試

```bash
node --test tools/test-site-photo-watermark.mjs
```
