# tanxin-consult-intake

官網 `/free-consultation/` 諮詢表單後端（Cloudflare Worker + D1）。

## 端點

| 方法 | 路徑 | 說明 |
|------|------|------|
| POST | `/consult` | 公開送單（CORS 僅 `https://tanxin.space`） |
| GET | `/internal/pending` | TX03 輪詢取待推播（`Authorization: Bearer …`） |
| POST | `/internal/ack` | 標記已推播 |
| GET | `/health` | 健康檢查 |

## 本機

```bash
npm install
npm test
npx wrangler dev
```

## 部署前設定（Wrangler secrets）

- `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret（勿寫入 repo）
- `INTERNAL_API_TOKEN` — TX03 輪詢腳本用 Bearer token
- `SHEETS_SYNC_URL`（選填）— Google 試算表同步 webhook／GAS URL

建立 D1 並更新 `wrangler.jsonc` 的 `database_id` 後：

```bash
npx wrangler d1 migrations apply tanxin_consult_intake
npx wrangler deploy
```

## 環境變數

- `ALLOWED_ORIGIN` — 預設 `https://tanxin.space`（`wrangler.jsonc` vars）
- `TURNSTILE_BYPASS=1` — 僅本地／測試，跳過 Turnstile HTTP 驗證