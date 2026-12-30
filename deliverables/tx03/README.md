# TX03 官網諮詢內部推播（輪詢）

Phase 1 交付：**每分鐘**向 Worker 拉待推播名單，經 TX03 官方 LINE Hub 送到內部群組。

## 元件

| 項目 | 說明 |
|------|------|
| Worker | `GET /internal/pending`、`POST /internal/ack`（Bearer `INTERNAL_API_TOKEN`） |
| TX03 | 主機上既有的 **`hub_send.py`**（路徑依實際部署，見下） |
| 本目錄 | `poll-webconsult.sh` + `config.example.env` |

## `hub_send.py` 路徑（文件化）

正式 TX03 主機上通常為（**請維運依實機確認**）：

```text
/opt/tx03/line-hub/hub_send.py
```

或專案慣例：

```text
/home/tx03/apps/line-hub/hub_send.py
```

腳本需支援：

```bash
python3 hub_send.py --account main --intent 'webconsult:TXC-20261229-001' --text '...訊息本文...'
```

**群組 ID 僅設定在 TX03／hub 設定檔**，勿寫入前端或本 repo。範例設定見 `config.example.env` 的 `TX03_INTERNAL_CHAT_ID` 註解。

## 設定

1. 複製 `config.example.env` → `/etc/tanxin/webconsult-poller.env`（或 TX03 慣例路徑）。
2. 填入：
   - `WORKER_BASE_URL`
   - `INTERNAL_API_TOKEN`（與 Worker secret 相同）
   - `HUB_SEND_PY` 實際路徑
3. `chmod +x poll-webconsult.sh`

## Cron（每分鐘）

```cron
* * * * * /opt/tanxin/deliverables/tx03/poll-webconsult.sh >> /var/log/tanxin-webconsult-poller.log 2>&1
```

## 訊息格式

- **intent**：`webconsult:<consultation_id>`（例 `webconsult:TXC-20261229-001`）
- 內文結尾署名：**（官網自動通知）**
- 內容含稱呼、聯絡方式類型、區域／預算摘要等（由 poller 從 payload 組裝）

## 測試注意

Phase 1 開發／CI **不得**對正式內部群組發送真實 LINE。請使用：

- Worker staging 環境 + 測試 token，或
- TX03 `--dry-run`（若 hub 支援）／測試群組 ID（僅存在於 TX03 主機設定）

## 與 Worker ack 流程

1. `GET …/internal/pending` 取 `consultation_id` 列表。
2. 對每一筆呼叫 `hub_send.py`。
3. Hub 回傳成功後 `POST …/internal/ack` with `{ "consultation_id": "…" }`。