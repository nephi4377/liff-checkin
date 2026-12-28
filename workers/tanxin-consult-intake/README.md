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
- `AGENT_TEST_MODE` — 預設 `0`；設 `1` 啟用 `/preview`、測試 consult 通道與 `GET /internal/test-submissions/:id`（僅非正式部署建議）
- `TURNSTILE_BYPASS=1` — 僅本地／測試，跳過 Turnstile HTTP 驗證

## Agent 測試通道

1. `npm run sync-preview`（`pretest` 會自動跑）— 自 `deliverables/free-consultation-v2` 同步預覽靜態檔
2. `AGENT_TEST_MODE=1` + `wrangler dev` 後開啟 `/preview`
3. 送單：`POST /consult` 加標頭 `X-Agent-Test: 1`（或 body `agent_test: true`）→ `is_test=1`、`line_message_preview`；**不會**出現在 `/internal/pending`