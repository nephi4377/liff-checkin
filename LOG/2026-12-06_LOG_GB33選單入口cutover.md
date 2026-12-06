# 2026-12-06｜GB-33 正式綁定入口 cutover（前端）

## Diff
- `modules/accounting/customer-finance-portal.html`
  - `initialBindModeFromDeepLink`：`?bind=1`／未綁自動開 → 直開問答（`simple`）
  - 案號步驟加「改走請設計師協助綁定」
  - 選擇頁／legacy／assist 深鏈保留
  - Codex P2：`simple` 預設仍 `refreshAssistBindStatus()`，不硬藏 `assistStatusCard`

## 回退
`initialBindModeFromDeepLink` 對 `bind`／預設改回 `return 'choose'`。

## 限制
不改 rich menu URI；不主動推播。
