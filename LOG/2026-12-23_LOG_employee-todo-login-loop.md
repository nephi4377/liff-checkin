# 2026-12-23 — 派工頁已登入時不要一直要求再登入

## Diff／目的
已登入、清單還在讀時，角落不再寫「尚未登入」。這段時間按「開始」或加工作，不再跳出請先用 LINE 登入。清單讀成功後收掉登入綠鈕。「開始」只進入清單，不再被改真單的擋住攔住。沒登入時仍不能改真單。

## 技術
- `modules/projects/employee-todo/sheet-bridge.js`
- 換包標記：`et-build=20261223login`
- 沒有部署
- 沒改主控台交接，也沒改過期登入重取

## 驗證
- [x] `npm test --prefix employee-todo-src`（37/37）
- [x] `npm run test:e2e --prefix employee-todo-src`（10/10）
- [x] 本機假登入：讀取中不寫尚未登入；開始可進清單；清單成功後綠鈕消失；沒登入仍擋住改單
