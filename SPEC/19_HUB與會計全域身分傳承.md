# HUB 與會計 — 全域身分與應傳承資料

**版本**：v1.12（2026-12-19）  
**最後對照程式**：2026-12-19（Asia/Taipei）  
**關聯**：[`15_會計系統模組規格書.md`](15_會計系統模組規格書.md)、[`18_會計與主檔快取策略.md`](18_會計與主檔快取策略.md)、[`08_專案主控台核心功能與通訊協定規格書.md`](08_專案主控台核心功能與通訊協定規格書.md)、backend `accounting-gas/SPEC/ACCT_SEC_2_HUB_USER_ID_GATE.md`、`project-console/SPEC/ACCOUNTING_HUB_GATE_TICKET_CLIENT.md`、`accounting-gas/SPEC/VENDOR_LINE_BINDING_SPEC.md`

---

## 0. 人怎麼走完（2026-08-13 定案）

**目標**：從主控台點進會計，幾秒內看到選單；不要再出現「測試模式」；開著主控台超過一小時再進會計，也不該因通行證過期卡住。

### 從主控台進會計（正常）

| 步驟 | 人做什麼 | 畫面呈現 | 結果／下一步 |
|------|----------|----------|----------------|
| 1 開始 | 在 LINE 開主控台，點「會計系統」 | 這一分頁已經有員工名單時，很快看到會計外框；狀態寫「核對身分」或先出選單。名單還沒來時，主控台顯示「準備會計模組」 | 名單對上這個人（或後端帶回的操作者）才掛上會計 |
| 2 進行中 | 可等 | 超過數秒仍看得出在跑；不要整頁空白乾等 | — |
| 3a 成功 | 看選單 | 頂列：`姓名 · 權限 N · 主控台`（**沒有**「測試模式」） | 可點日常／財務功能 |
| 3b 失敗 | 看說明、再試 | 人話說「請從主控台重新開啟會計」；可再試 | 回主控台重點一次 |

### 失敗怎麼記（Logs Explorer／信箱）

| 情況 | 人看到什麼 | 系統做什麼 |
|------|------------|------------|
| 一般失敗（例如某次 API 沒過、廠商名冊這次沒載到，但頁面還能用） | 紅字提示；可按「複製錯誤」「開信寄出」「送到 AI」 | 寫入 Logs Explorer（搜尋 `FAIL`）。「送到 AI」才寫進 AI 信箱 |
| 全失敗（畫面「無法繼續」，做不下去） | 再試、複製錯誤、開信、送到 AI；狀態寫「錯誤紀錄產生中」 | 自動進 AI 信箱；錯誤回報開關開時另寄信。三顆按鈕仍可用 |

總開關見下方「日後關閉錯誤回報」。

| 步驟 | 人做什麼 | 畫面呈現 | 結果／下一步 |
|------|----------|----------|----------------|
| 1 開始 | 畫面出現「無法繼續」或送出失敗紅列 | 立刻有再試（若有）、複製錯誤、開信寄出、送到 AI | 系統已在記錄並準備寄信 |
| 2 進行中 | 可按再試、複製、開信，或按「送到 AI」 | 「複製錯誤」一鍵複製；「送到 AI」顯示送出中 | 後端寫入 Logs Explorer，並自動寄到信箱 |
| 3a 成功 | 看提示 | 「錯誤已記錄並寄到 nephihuang@gmail.com」；按鈕變「已寄到信箱」 | 可再試或離開 |
| 3b 寄信沒送出 | 按「複製錯誤」或「開信寄出」 | 人話說明；開信是備案 | 你仍拿得到同一份紀錄 |
| 3c 要給 AI 修 | 按「送到 AI」 | 提示已送到 AI 信箱（雲端有開則另開工） | 不會進你電腦正在開的 Cursor 對話 |

### 直接開會計網址（沒經過主控台）

| 步驟 | 人做什麼 | 畫面呈現 | 結果／下一步 |
|------|----------|----------|----------------|
| 1 開始 | 用書籤或貼上網址開啟 | 「請用 LINE 開啟」或跳去 LINE 登入 | — |
| 2 進行中 | 在 LINE 完成登入 | 載入中 | — |
| 3a 成功 | 看選單 | 姓名與權限；同一分頁再切子頁可沿用 | 可操作 |
| 3b 失敗 | 看說明 | 人話＋可再試；不要只顯示錯誤碼 | 改從主控台進，或再登入 |

**正式站測試模式：關閉。** 廠商入口仍走自己的 LINE 登入，不走員工主控台這條。

### 日後關閉錯誤回報（維運）

使用者說「關掉錯誤回報／不要再自動回報／關除錯」時，**只做這一步**（會計 GAS、帳號 nephihuang）：

1. 在 Apps Script 編輯器執行 `setAccountingErrorReportOnce(false)`（白話：把錯誤回報總開關關掉）。
2. 未設此開關＝**開**（會寫雲端紀錄；全失敗才寄信）。
3. 關掉後：不再自動寫紀錄、不再寄信；畫面上「複製錯誤」**仍可用**。
4. 要再開：執行 `setAccountingErrorReportOnce(true)`。

對照後端：`accounting-gas/SPEC/LINE_OA_SPEC.md` §5.1。

### 選材（project-console）從主控台進

選材 API 不走會計 GAS。從主控台進時**一定要帶員工編號**（網址 `uid`／本分頁記住的人），可同時寫在請求本體與 `auth`；後端認 `user_id`／`uid`／`userId`。有通行證才走 LINE 驗證。編號沒送到＝畫面「缺少身分」。

---

## 0.1 定案：方案 A（員工進會計）

| 項目 | 規格 |
|------|------|
| **員工入口** | **添心設計官方 LINE** → HUB 主控台 → 會計子頁（iframe） |
| **員工身分鍵** | Checkin「員工資料」的 **`userId`**（官方 LINE UID）；**不要求**員工加會計 LINE |
| **權限** | 同一張員工表的「權限」欄；HUB 帶 `uid`／`permission`，後端仍以查表為準 |
| **會計 LINE（行政／@672zolga）** | 給**廠商**私訊、群組、`#請款`、Webhook；**不是**財務同仁開 HUB 用的帳號 |
| **廠商身分** | 與員工分開：`vendor_id` + `廠商LINE綁定`（可多筆 UID／GID）；見 backend `accounting-gas/SPEC/VENDOR_LINE_BINDING_SPEC.md` §6 雙來源搜尋（未來） |

---

## 1. 為什麼 HUB 的 UID 和會計頁看起來「不同」

| 層級 | 說明 |
|------|------|
| **唯一員工鍵** | Checkin「員工資料」的 **`userId`（LINE UID）** 是全公司員工身分的準則，HUB、會計、考勤都應對到同一列 |
| **HUB 主控台** | SPA 用 **LIFF 登入** → `userProfile.userId`；iframe 開子頁時帶 `uid`／`permission` 等 query |
| **會計靜態頁（員工）** | 方案 A：隨 HUB iframe，沿用官方 LINE 的 `userId`。從主控台進時，會計請求帶員工編號，並盡量再附一張約 2 分鐘的主控台憑證（用主控台的登入狀態去換，不把登入憑證本身交給會計後端）。換不到仍送出；後端目前預設只記警告。直接開網址才自己 LINE 登入。正式站測試模式關閉 |
| **看起來不同** | 常見原因：① bypass 沒帶 HUB 的 `uid`；② 子頁相對連結丟失 query；③ **把廠商 `vendor_id`／綁定 UID 和員工 `userId` 搞混**；④ 誤用**會計 LINE** 的 UID 去查員工表（官方與會計 Channel 的 UID **本來就不同**） |

**結論（員工）**：財務同仁只認 **官方 LINE → HUB → 會計** 這條路；`userId` 對應**同一份**員工試算表同一列即可。  
**結論（廠商）**：認 `vendor_id`；兩條 LINE 各有 UID 名冊，在 `廠商LINE綁定` 掛到同一廠商（見廠商規格 §6）。

### 1.1 員工試算表（單一主檔）

全公司員工只維護**一份**打卡／人事試算表（例如「公司打卡系統 的副本」、`員工資料` 分頁）。HUB、考勤、會計後端都應讀**同一檔**。

| 系統 | GAS 專案 | Script Property |
|------|----------|-----------------|
| HUB／考勤 | `CheckinSystem` | `SPREADSHEET_CHECKIN_ID` |
| 專案主控台 | `project-console` | `SPREADSHEET_CHECKIN_ID` |
| 會計（查員工權限） | `accounting-gas` | `CHECKIN_SPREADSHEET_ID` |

**維運**：若三處 Property 曾設成不同 ID，才需對齊（`master_status` 比對 → `setCheckinSpreadsheetIdOnce`）。**日常不必重複操作**；員工資料表本身只有一份。

---

## 2. 應全域傳承的資料（定案）

以下指：**同一位操作者、同一瀏覽器分頁（或 HUB iframe 樹）內**，從主控台進會計／考勤子模組時應一致。

### 2.1 操作者身分（必傳）

| 欄位 | 來源準則 | 用途 | 儲存方式 | 壽命 |
|------|----------|------|----------|------|
| **`userId`** | Checkin `員工資料.userId` | 稽核、請款 `reviewed_by` 關聯、快取 key | ① HUB iframe URL：`uid`；② `sessionStorage`：`acct_dev_user`（過渡）／目標 `tanxin_operator_v1`；③ 正式會計：`liff_id_token` 僅記憶體，**不寫入 localStorage** | URL：僅當次導向；sessionStorage：**到分頁關閉**；token：LIFF 效期（約 1 小時內） |
| **`userName`／`displayName`** | Checkin `userName` 或 LIFF profile | 畫面顯示、稽核欄位 | ① URL：`name`；② 與 operator 一併快取 | 同 `userId` |
| **`permission`** | Checkin「權限」欄（1–5） | 會計選單／日常 ≥2、主管進階 ≥3（含請款審核**檢視**）、財務頁／待匯 ≥4、核准請款 ≥5 | ① URL：`permission`；② `sessionStorage`：`tanxin_operator_v1`（含 legacy `acct_dev_perm`）；③ 正式：`accounting_auth_me`／`payment_request_auth_me` 由後端查表（**預設沿用** `acct_emp_*` 快取，最多 6h；僅 `force_auth_refresh` 才清快取重讀） | 前端：主控台網址有 `uid` 時**先暫用網址身分進門**（選單／歷史記帳／**待付款請款**皆不阻塞），背景 `forceAuth` 再核對；背景 auth 逾時不當成致命錯誤回報。身分快取約 12h。後端寫入／審核仍以當下查表為準 |
| **`hubLiffId`**（選填） | HUB 官方 LIFF Channel ID（`config.js` `HUB_LIFF_ID`） | 會計 iframe 向父層 `postMessage` 索取 `id_token` 時辨識 Channel | ① URL：`hub_liff_id`；② `tanxin_operator_v1.hubLiffId` | 同 operator；**不寫 localStorage** |
| **`group`**（選填） | Checkin 員工分組 | HUB 任務交辦、部分篩選 | URL 可擴充；或 HUB `spa_hub_employees` 內含 | 見 §2.2 |
| **`status`／身份**（選填） | Checkin「身份」 | 離職拒登、廠商／員工區分 | **僅後端**查表，不建議前端快取當授權依據 | GAS 員工 cache 6 小時 |

**寫入／讀取責任**

| 誰寫 | 誰讀 |
|------|------|
| `spa/app.js` iframe `src` 附加 `uid`／`name`／`permission`／`hub_liff_id` | 各 `modules/*` 靜態頁、`operator_context.js`、`accounting_api.js` |
| **HUB 主控台**登入／核心就緒後 `OperatorContext.write`（`source: hub`）→ `tanxin_operator_v1` | 只讀本分頁記憶、URL query 不全的子頁 |
| `operator_context.js` 首次帶 query 時寫 `tanxin_operator_v1`（並同步 legacy `acct_dev_*`） | 會計子頁 `initSession`、相對連結跳轉後仍讀 storage |
| `spa/app.js` 回應 iframe `request_hub_liff_token` → `hub_liff_token` | `accounting_api.js` 在 iframe 內向父層要 token |
| accounting-gas `resolveAccountingAuth_` | 所有會計 `action`；`dev_user_id` 時 `fetchEmployeeByUserId_` |

### 2.2 參考主檔（建議傳承，非授權）

**定案（v1.5）**：員工／案場／官方顧客名冊收斂至 **`HubRefCache`**（`tanxin_ref_v1:*`），HUB 預熱寫入、各 iframe **只讀**；CRUD 後由對應模組 patch／invalidate。

| 資料 | 內容 | 儲存 key | 記憶體 | 壽命 | 讀取模組 |
|------|------|----------|--------|------|----------|
| **員工名單** | 在職員工 `userId`、`userName`、`permission`… | `localStorage` **`tanxin_ref_v1:employees`**（相容 legacy `spa_hub_employees`） | `window.__tanxinRef.employees`；父層 `spaAllEmployees` | **3 天** TTL；**24h SWR** 背景重抓 | HUB、`AccountingContext`、收支登錄快選 |
| **案場列表** | 案號、客戶名、店別… | **`tanxin_ref_v1:projects`**（相容 `spa_hub_projects`） | `window.__tanxinRef.projects`；父層 `spaAllProjects` | **3 天**；**24h SWR** | HUB、`AccountingContext`、記帳案號快選 |
| **官方顧客名冊** | `official_customer_search` 整包 | **`tanxin_ref_v1:customers`**（全公司共用，**不分 userId**） | `window.__tanxinRef.customers` | **24 小時** | `AccountingListCache.searchMasterList`、客戶財務綁定 |
| **當月班表** | HUB 排程 | `spa_hub_schedule_{YYYY}_{MM}` | — | **7 天**；**僅成功才寫入**；失敗不把空班表當成大家都上班 | HUB 主控台（會計較少直接用） |
| **會計 bootstrap** | 廠商與列舉；收款帳戶已不進這包 | `sessionStorage`＋`localStorage`，key `tanxin_accounting_bootstrap_v6:{userId}` | 模組內 `_mem` | **3 天**；已有廠商就不再背景更新 | `AccountingCache`。細節與已知問題見 [`18_會計與主檔快取策略.md`](18_會計與主檔快取策略.md) |

**讀寫責任（參考主檔）**

| 誰寫 | 誰讀 | 備註 |
|------|------|------|
| HUB `spa/app.js`：`get_hub_core_data` 成功 → `HubRefCache.set('employees'/'projects')` | 會計 iframe：`HubRefCache.read()` → 父層 `spaAll*` 優先 | iframe **不應**再各自打員工／案場 API |
| 會計 `searchMasterList(official_customer)` 首次 `fetch_all` → `HubRefCache.set('customers')` | 各會計頁本地 keyword 篩選 | 綁定成功 `invalidate('customers')` |
| HUB 寫入後 | **`NewSiteForm`**：開頁先 `HubRefCache.read` 員工／案場；沒有才 `get_employees`／`get_all_sites` | 案場 CRUD 成功仍 `invalidate`＋`spa_hub_invalidate_projects` |
| HUB 寫入後 | **`shift_schedule`**：開頁先 `HubRefCache.read('employees')`；沒有才 `get_employees`（班表仍另抓） | 獨立開頁（無快取）仍 API 後備 |
| HUB 寫入後 | **`attendance_report`（出勤儀表）**：**不讀** `HubRefCache` 當名單權威；一律 `get_employees`（預設 `attendance_active_with_recent_resigned`；勾歷史則 `attendance_all`）。本頁 localStorage 僅瞬間顯示，背景必打後端覆核（Hub 暖機常為短版在職名單，前端再篩補不回近期離職） | 薪資／出勤選人需完整後端篩選結果 |
| HUB 寫入後 | **`director_hr_notes`（總監人事筆記）**：開頁先讀 `HubRefCache` 再排除廠商／離職／權限≥5；篩完空則 `get_employees(attendance_active)`；**本頁不寫回**共用 `employees` | 本地 demo 不讀／不寫共用快取 |
| HUB 寫入後 | **`daily_report`（團隊工作總覽）**：開頁先讀 `HubRefCache`，正規化權限 2／3 並排除離職；篩完空則 `get_employees` | 獨立開頁（無快取）仍 API 後備 |
| `NewSiteForm` 等 postMessage `spa_hub_invalidate_projects` | HUB 重抓後 `HubRefCache.set('projects')` | 案場 CRUD 後清快取 |

**與其他快取的分工**

| 模組 | 管什麼 | 為什麼分開 |
|------|--------|------------|
| `OperatorContext` | 操作者 `userId`／權限／`hubLiffId` | **授權**；`sessionStorage`、到分頁關閉 |
| `HubRefCache` | 員工／案場／顧客**參考名冊** | 全站共用、長 TTL；**非授權** |
| `AccountingCache` | 會計 bootstrap（廠商與列舉；收款帳戶不進包） | 依 **userId** 分 key；含會計專用主檔 |
| `AccountingListCache` | 交易列表、LINE 聯絡人、portal 案號 | 列表依 userId；`official_customer` 已併入 `HubRefCache` |

詳見 [`18_會計與主檔快取策略.md`](18_會計與主檔快取策略.md) §4、§9（HubRefCache）。
### 2.3 僅當次有效（可傳、不持久）

| 資料 | 說明 | 壽命 |
|------|------|------|
| **LIFF `id_token`** | 方案 A 下員工以 **HUB 官方 LIFF** 為準；會計 LINE（廠商用）token **不能**當員工登入 | 記憶體；過期需重新 `liff.login` |
| **款項待辦摘要** | HUB 側邊欄待審／待匯 | `localStorage` 日快取 `spa_hub_payment_todos_{date}`，**僅成功讀取才寫入**；失敗保留先前內容並顯示「再試一次」，不可把空列表當成沒事。向會計要列表時帶員工編號；**只傳尚未過期的** LINE 通行證，過期則只靠編號查員工表 |
| **篩選條件** | 審核列表關鍵字等 | 可選 `sessionStorage`，實作未定 |

---

## 3. 不應當成「全域」傳承的資料

| 類別 | 原因 | 正確做法 |
|------|------|----------|
| **會計假身分 `DEV_BYPASS`** | 僅開發 bypass；權限預設 4 | 有 HUB `uid` 時必須改查 Checkin；見 backend `ACCOUNTING_DEV_USER_ID` |
| **廠商 `vendor_id`／廠商 LINE `line_user_id`** | 廠商身分 ≠ 員工 `userId` | 廠商請款、廠商入口各自驗證 |
| **project-console 案場 JWT／secret** | 不同 GAS 專案 | 各模組自有 API |
| **考勤打卡當日狀態** | 高頻變動 | Checkin API 即時查 |
| **薪資、個人出勤** | 敏感 | 不進 long TTL cache（見規劃書 17） |

---

## 4. HUB → iframe 傳參協定（現行）

`spa/app.js` 對所有 `iframe` 路由附加：

```
?uid={userProfile.userId}
&name={userProfile.displayName}
&permission={currentUser.permission}
&hub_liff_id={CONFIG.HUB_LIFF_ID}
&shiftStart=…&shiftEnd=…
```

| 參數 | 對應全域欄位 | 會計頁消費方式 |
|------|----------------|----------------|
| `uid` | `userId` | `OperatorContext` → `dev_user_id`（bypass）或顯示用 |
| `name` | `displayName` | `OperatorContext.userName`／畫面 |
| `permission` | `permission` | `OperatorContext` → `dev_permission`（bypass）；**核准仍以後端查表為準** |
| `hub_liff_id` | 用來辨識「這次是從主控台進來」 | 寫入本分頁記憶。會計後端不直接收 LINE 登入憑證；只有員工編號時，子頁會向主控台要登入狀態，換成短效主控台憑證再附上（見 §9.5） |

**注意**

1. 會計子頁若用 `<a href="ledger_review.html">` **相對連結**，query 會丟失 → 靠 `OperatorContext`／`accounting_nav.js` `hubQueryString()` 延續（仍建議導覽走共用 helper）。
2. `spa/app.js` 模板須透過 `setup()` 暴露 `hubLiffId`（**不可**在模板直接讀 `CONFIG`）。
3. 其他模組（報價驗收、施工日報）已約定 `uid`／`userName`；會計應對齊同一組名稱，見 [`12_報價單審核與主控台整合規格書.md`](12_報價單審核與主控台整合規格書.md)。
4. 非會計子頁不必等名單對上人就掛上。人還沒到時，網址上的權限先當成 1；名單到了網址一變，內嵌頁會再載一次。會計會等，避免空白重掛。

---

## 5. 正式期身分（2026-08-13）

| 模式 | 人的入口 | 身分怎麼認 | 權限來源 |
|------|----------|------------|----------|
| **從主控台進** | LINE → 主控台 → 會計 | 本分頁記住的使用者編號，外加短效主控台憑證（換得到才有） | 後端查員工表。畫面可先用網址上的權限進門；寫入仍查表。網址權限比查表高時，本分頁會留下較高的那個數字（見 §9.6） |
| **直接開網址** | 書籤／貼上連結 | 自己 LINE 登入；同一分頁可沿用 | 同上，查員工表 |
| **廠商入口** | 會計官方 LINE | 廠商自己的 LINE 登入 | 廠商名冊，不是員工權限 |
| **測試模式** | 正式站**關閉** | — | GAS `ACCOUNTING_AUTH_BYPASS=false` |

**Script Properties（accounting-gas，勿寫進版控）**

| 鍵 | 用途 |
|----|------|
| `ACCOUNTING_DEV_USER_ID` | bypass 時模擬的 LINE `userId`（應設真實員工 UID） |
| `ACCOUNTING_DEV_PERMISSION` | 無法查表時的後備權限（預設 4） |
| `ACCOUNTING_DEV_USER_NAME` | bypass 顯示名 |

---

## 6. 統一 operator 快取（已實作）

實作檔：`shared/js/operator_context.js`（`sessionStorage` key：`tanxin_operator_v1`）。

```json
// sessionStorage key: tanxin_operator_v1
{
  "userId": "Uxxxxxxxx",
  "userName": "王小明",
  "displayName": "王小明",
  "permission": 5,
  "hubLiffId": "（主控台通道代號，不寫進文件）",
  "source": "hub_iframe",
  "ts": 1719012345678
}
```

| 項目 | 規格 |
|------|------|
| **壽命** | 到瀏覽器分頁關閉；不寫 `localStorage` |
| **更新** | HUB 主控台登入後 `OperatorContext.write`（`source: hub`）；iframe 帶新 query 時 `mergeFromUrl` 覆寫；`accounting_auth_me` 成功時 `applySession` |
| **清除** | 登出／LIFF 驗證失敗時 `OperatorContext.clear()` |
| **相容** | 仍同步寫入 legacy `acct_dev_user`／`acct_dev_perm`，舊頁可過渡讀取 |

`accounting_api.js`、`accounting_nav.js`、`accounting_boot.js` 已改讀 `OperatorContext`。

---

## 7. 實作現況對照（2026-07-12）

| 能力 | 狀態 |
|------|------|
| HUB iframe 帶 `uid`／`permission`／`hub_liff_id` | ✅ `spa/app.js`（`hubLiffId` 經 `setup()` 暴露）；**會計 iframe 等 `currentUser` 就緒再掛載**（勿用「僅有員工名單」先以 permission=1 掛上），避免 query 變更觸發 `about:blank` 重掛變成空白；等待時顯示「準備會計模組」；`IframeView` 改 overlay＋load 安全逾時（勿 `hidden` 整顆 iframe） |
| HUB 父層回應 `request_hub_liff_token` | ✅ `spa/app.js`（`refreshHubIdToken` 須與 `handleIframeMessage` **同 setup 作用域**） |
| 統一 `tanxin_operator_v1` | ✅ `operator_context.js` |
| HUB 主控台種子寫入 `OperatorContext` | ✅ `index.html` 載入＋`spa/app.js` `syncHubOperatorSession`（F6） |
| **全站參考主檔 `HubRefCache`（`tanxin_ref_v1:*`）** | ✅ `hub_ref_cache.js`；HUB 寫入、iframe 只讀 |
| 會計讀 operator；從主控台進附短效憑證，換不到仍送出 | ✅ `accounting_api.js` 的 `post()` 呼叫 `hub_gate_ticket.js`（本分頁 `user_id`；後端查員工表；憑證見 §9.5） |
| 選材從主控台進：請求必帶員工編號（網址／本分頁） | ✅ `accounting_api.js` v53；project-console 認 `user_id`／`uid`／`userId` |
| 會計導覽保留 query | ✅ `accounting_nav.js` `hubQueryString()` |
| 會計全頁 bootstrap 收斂 | ✅ `accounting_boot.js` + `modules/accounting/*.html` |
| bypass 時用 `dev_user_id` 查 Checkin 真實權限 | ✅ `AuthBridge.getDevBypassAuth_` |
| 收支登錄讀廠商名冊 | ✅ 有快取不重抓；失敗自動再試。案號手填，不載案場 |
| 官方顧客名冊共用快取 | ✅ `AccountingListCache` + `tanxin_ref_v1:customers` |
| 會計 bootstrap 依 `userId` 分 key | ✅ `AccountingCache` |
| HUB 傳 `group` 進 operator 快取 | ⏳ |
| 方案 A 定案（員工只走官方 LINE → HUB） | ✅ 本文件 §0 |
| 廠商綁定：會計 LINE 聯絡人 + 官方顧客列表雙搜尋 | ⏳ 見 `VENDOR_LINE_BINDING_SPEC` §6 |
| HUB `index.html` 靜態資源版號（防快取舊 `app.js`） | ✅ `?v=` 與 `FRONTEND_VERSION` 同步 |
| legacy `spa_hub_*` key 自動遷移 | ✅ 首次讀取時寫入 `tanxin_ref_v1:*` |
| **GAS Tier1 定時預熱**（員工／案場／顧客 ScriptCache） | ✅ `MasterCacheWarm.js` 兩專案；每 2h 觸發器需部署後執行 `setupHotMasterCacheWarmTriggers_` 或 Checkin `setupScheduledTriggers` |
---

## 8. 相關程式路徑

| 層 | 路徑 |
|----|------|
| HUB 傳參 | `CODING/spa/app.js`（`IframeView` `src`）、`CODING/index.html`（`hub_ref_cache.js`、`app.js?v=`） |
| 核心名單 | `spa/app.js` `fetchAttendanceData` → Checkin `get_hub_core_data`。不認登入，見已知問題 |
| 操作者快取 | `CODING/shared/js/operator_context.js` |
| **全站參考主檔** | `CODING/shared/js/hub_ref_cache.js` |
| 會計 API／session | `CODING/shared/js/accounting_api.js` |
| 會計 HUB 案場／員工 | `CODING/shared/js/accounting_context.js`（讀 `HubRefCache`） |
| 會計主檔快取 | `CODING/shared/js/accounting_cache.js` |
| 會計列表／顧客名冊 | `CODING/shared/js/accounting_list_cache.js` |
| HUB 待審紅點 | `spa/app.js`：`pendingApprovals` = 假勤 + 出勤申訴（`pendingAppeals`） |
| 會計後端驗證 | `backend/accounting-gas/core/AuthBridge.js` |
| HUB 員工 API | `backend/CheckinSystem/WebApp.js`（`get_hub_core_data`） |
| 會計對齊 Checkin ID | `backend/accounting-gas/SetupOnce.js` → `setCheckinSpreadsheetIdOnce` |
| 員工資料來源 | **同一份** Checkin 試算表、`員工資料` 分頁（§1.1） |

---

## 9. HubRefCache 模組規格（v1.5 新增）

**檔案**：`shared/js/hub_ref_cache.js` → 全域 `HubRefCache`

### 9.1 Storage 格式

```json
// localStorage: tanxin_ref_v1:employees（projects / customers 同結構）
{
  "data": [ /* 陣列 */ ],
  "expires": 1719900000000,
  "savedAt": 1719800000000
}
```

### 9.2 API（白話）

| 方法 | 用途 |
|------|------|
| `get(kind)` | 讀記憶體 → localStorage（含 legacy 遷移） |
| `set(kind, data, { days })` | 寫入 localStorage + `window.__tanxinRef` + 父層 `spaAll*`（employees/projects） |
| `read(kind)` | iframe：**父層 `spaAll*` 優先**，否則 `get` |
| `isStale(kind)` | 是否超過 24h SWR（供 HUB 背景更新判斷，可選） |
| `invalidate(kind)` | CRUD 或 postMessage 後清除 |
| `sourceLabel(kind)` | 除錯：`'parent'`／`'hub_ref_cache'`／`'none'` |

`kind`：`employees`｜`projects`｜`customers`

### 9.3 載入順序

1. HUB `index.html`：`<script src="shared/js/hub_ref_cache.js">` **早於** `spa/app.js`
2. 會計 iframe：需用 `AccountingContext` 或 `official_customer` 搜尋的頁面，在對應 script **之前**引入 `hub_ref_cache.js`
3. 未引入時：`AccountingContext` fallback legacy `spa_hub_*`；`AccountingListCache` fallback 舊 per-user master key

### 9.4 事件

寫入成功後派發 `tanxin-ref-updated`（`detail.kind`），供未來 HUB 卡片或 iframe 訂閱刷新（現行可選）。

---

## 9.5 主控台憑證（2026-11-19 對照程式）

從主控台進會計時，請求帶使用者編號。會計後端另要一張短效「主控台憑證」，才知道這個編號真的是剛登入的人。後端開關目前預設是**觀察**：沒有憑證仍放行，只記警告。改成**強制**後，沒有有效憑證就拒絕。開關在會計後端，不必為了切換而改前端。細節見 backend `accounting-gas/SPEC/ACCT_SEC_2_HUB_USER_ID_GATE.md`。

這張憑證約 2 分鐘有效，最長不超過 10 分鐘。同一分頁的主控台與子頁共用；到期前 20 秒就換新。

```mermaid
flowchart TD
  A[在 LINE 打開主控台] --> B[點進會計或看款項待辦]
  B --> C{這一分頁有沒有還沒過期的主控台憑證}
  C -->|有，而且是同一人| D[請求附上憑證再送出]
  C -->|沒有| E[向主控台要目前的登入狀態]
  E --> F{約 5 秒內換到憑證}
  F -->|換到| D
  F -->|換不到或逾時| G[不附憑證就送出，瀏覽器留警告]
  D --> H[會計後端對員工表]
  G --> H
  H -->|憑證有效| I[依員工表的權限做事]
  H -->|沒有有效憑證，目前是觀察| J[仍放行並記警告]
  H -->|沒有有效憑證，已改強制| K[拒絕，請回主控台重開]
```

| 白話（圖上寫的） | 程式對照（開發用） |
|---|---|
| 在 LINE 打開主控台 | `spa/app.js` 登入後 `syncHubOperatorSession` 寫入本分頁 |
| 點進會計或看款項待辦 | 會計走 `AccountingApi.post`；款項待辦走 `fetchPaymentTodos` |
| 這一分頁有沒有還沒過期的主控台憑證 | `sessionStorage` `tanxin_hub_gate_ticket_v1`；`HubGateTicket` 依票內到期時間，提前 20 秒換新 |
| 是同一人 | 票上的人必須等於這次請求的員工編號；對不上就不附這張票 |
| 向主控台要目前的登入狀態 | 子頁 `postMessage` `request_hub_liff_token`；主控台回 `hub_liff_token`（登入票與通行票）。這一步沒有先核對是不是同一個網站，見已知問題 |
| 約 5 秒內換到憑證 | `HubGateTicket.attach` 最多等 5 秒；向主控台換票的那一次最多等 10 秒 |
| 換憑證 | 主控台後端 `accounting_hub_gate_ticket`（須已通過登入驗證） |
| 不附憑證就送出，瀏覽器留警告 | `[HubGateTicket][WARN]`；失敗記 `tanxin_hub_gate_ticket_fail_v1`，60 秒內不再換 |
| 會計後端對員工表 | `resolveAccountingAuth_`／`HubUserIdGate` |
| 仍放行並記警告 | 觀察模式（程式預設；也可用指令碼屬性改成強制或改回觀察） |
| 拒絕，請回主控台重開 | 強制模式，代碼 `HUB_GATE_TICKET_REQUIRED` |

**會附憑證的呼叫**：`shared/js/accounting_api.js` 的 `post()`（頁面沒先載程式時會自己補載 `hub_gate_ticket.js`）；主控台款項待辦；`tools/sketchup-render-studio/app.js`；員工編輯裡的存摺辨識（帶操作者編號，經同一個 `post()`）。

**不會把登入憑證直接交給會計後端的路**：從主控台來的請求，`buildAuth` 只放員工編號。登入憑證只用來向主控台換上面那張短效憑證。

### 風險與等待

- 開會計頁：有舊名單就先掛上，再用網址上的人與權限顯示選單，背景才核對。人不必乾等換憑證。真正送出前若還沒有憑證，最多再等約 5 秒。
- 沒有舊名單時，要等核心名單回來才看得到會計。這次讀取沒有等待上限。失敗、或後端把錯誤收成空名單仍回成功時，會停在「準備會計模組」（見已知問題）。有舊名單則先用舊的。
- 換票失敗後 60 秒內不再試。這 60 秒裡的會計請求會不附憑證就送出。觀察模式仍放行。
- 款項待辦讀取沒有等待上限。失敗時留下舊清單並顯示可再試，不會變成「沒有待辦」。一邊成功、一邊失敗且已有舊清單時，整包都留舊的。
- 主控台員工登入閘現行是**觀察**（有登入票就記、沒有仍放行），和這張會計憑證不是同一道門。見 backend `project-console/SPEC/CONSOLE_LIFF_SESSION_P0.md`。舊句若寫成「關閉」，以觀察為準。

## 9.6 已知問題（不要當成正確規格）

| # | 現況 | 應該怎樣 |
|---|------|----------|
| 1 | 從主控台送出收支時，請求會盡量附上短效憑證。會計後端在觀察模式沒有有效憑證仍放行，接著才查在職、權限是否至少能記帳。主控台專案裡同名的另一個入口：要有登入票且在員工表，但**不看**權限數字是不是至少 2，就用伺服器金鑰代寫。現行畫面走的是會計後端那條。11 月寫的「這條完全不讀憑證、主控台那份連員工都不查」已過時。 | 沒有有效憑證就不要記。兩條入口都要先確認權限至少能記帳。觀察要不要改強制另決定：前端已會附票，換不到仍會送出。 |
| 2 | 子頁來要登入狀態時，主控台沒有先確認對方是同一個網站，就把登入票和通行票回給對方。重新登入那條有先確認。會計頁自己收登入狀態時也沒核對來源；換票程式那條有核對。 | 跟重新登入一樣，只回應同一個網站；收的那一邊也要核對。 |
| 3 | 換票失敗後的 60 秒內，就算已經拿到新的登入狀態，也不再換票（只有「先前是沒有登入狀態」這一種失敗，才會因為新狀態而重試） | 已有新的登入狀態就要再換一次 |
| 4 | 已用網址權限打開會計後，背景發現人已離職、查無此人，或權限比網址低，頁面不會收回。本分頁還留下較高的那個數字，之後開子頁會繼續帶著。只有訊息裡像「過期／登入憑證」的失敗才會整頁擋住。逾時不當成致命錯誤是故意的 | 離職與權限不夠要收回頁面；以後端查表為準，網址只做第一次顯示 |
| 5 | 打開會計要等核心名單對上這個人。這次讀取沒有等待上限。讀取失敗，或後端把錯誤收成空名單仍回成功時，沒有舊名單就會一直停在「準備會計模組」，沒有失敗說明，也沒有再試。空名單還可能被這台記住約 3 天。 | 失敗要講出來並可再試；錯誤不要回成功的空名單，也不要長期記住 |
| 6 | 核心名單這次查詢不認登入。網址帶員工編號與姓名就回在職員工與假勤待審；該編號權限至少 4 時還附出勤申訴。 | 要有有效登入才回這包 |

---

## 10. 變更紀錄

| 日期 | 變更 |
|------|------|
| 2026-12-19 | v1.12：對照現行換票與核心名單。更正「主控台記帳入口完全不查人／前端還沒帶票」。已知問題補：登入票連通行票回給未核對的視窗、名單失敗卡在準備會計、核心名單不認登入。空名單與降權仍不寫成正確行為。 |
| 2026-11-19 | v1.11：對照已上線的短效主控台憑證。更正「從主控台進不借登入狀態」。補流程圖、風險與等待、已知問題（送出不看憑證、回登入狀態沒核對來源、換票失敗 60 秒內不重試、背景核對不收回頁面、權限取較高值）。 |
| 2026-11-16 | v1.9.13：§9.5 主控台只帶使用者編號的會計請求附 `hub_gate_ticket`（快取到期前、失敗照常送出＋console WARN）。前端 only，無 clasp。 |
| 2026-10-30 | v1.9.12：團隊工作總覽讀 `HubRefCache` 後正規化權限字串 2／3、排除離職；篩完空則 API（避免離職被標缺交）。 |
| 2026-10-30 | v1.9.11：總監人事筆記讀 `HubRefCache` 後排除廠商／離職／權限≥5；篩完空則 API；**本頁不寫回**共用 `employees`（demo 不污染）。 |
| 2026-10-30 | v1.9.10：出勤儀表**不信任** `HubRefCache` 員工名單；一律向後端 `get_employees` 確認（含近期離職）。共用篩選模組仍供他頁使用。 |
| 2026-10-30 | v1.9.9：出勤儀表讀 `HubRefCache` 後套用與後端相同之「在職＋60 天內離職」篩選（`hub_employee_roster_filters.js`）；篩完空則後備 API。（已被 v1.9.10 取代） |
| 2026-10-30 | v1.9.8：出勤儀表（`attendance_report`）開頁先讀 `HubRefCache` 員工（前端排除廠商／權限≥5）；沒有才打 `get_employees`；勾「顯示所有歷史員工」仍走 API。API 契約不變。 |
| 2026-10-26 | v1.9.7：HUB 主控台載入 `operator_context.js`，登入／核心就緒後寫入 `tanxin_operator_v1`（`source: hub`），供子頁讀本分頁記憶。API 契約不變；前端 only，無 clasp。 |
| 2026-10-26 | v1.9.6：排班頁（`shift_schedule`）開頁先讀 `HubRefCache` 員工；沒有才打 `get_employees`（班表仍另抓）。API 契約不變。 |
| 2026-10-26 | v1.9.5：新增／修改案場（`NewSiteForm`）開頁先讀 `HubRefCache` 員工／案場；沒有才打 `get_employees`／`get_all_sites`。API 契約不變。 |
| 2026-10-26 | v1.9.4：HUB 班表失敗維持先前畫面＋`scheduleError`／再試（接上既有 `hubSchedule.js`）；失敗不寫空快取。API 契約不變。 |
| 2026-10-26 | v1.9.3：HUB 燈號／今日回報／款項待辦背景更新加**進行中合併**（同頁連打／watch 共用同一個進行中請求）；與核心／專案 single-flight 同招。API 契約不變。 |
| 2026-10-26 | v1.9.2：HUB 開頁若 `get_hub_core_data` 已帶回今日燈號，**20 秒**內略過立刻再打 `get_hub_today_presence`（開頁 sync／權限 watch）；儀表板 **30 分**輪詢照舊。API 契約不變。 |
| 2026-10-03 | v1.9.1：HUB 開頁 `get_hub_core_data`／`get_hub_projects_data` 同頁 single-flight；有快取改背景更新；session **20 秒**內剛成功或上一輪仍在飛且已有快取則略過本輪（手動重試／`spa_hub_invalidate_projects` 仍立刻重抓）。API 契約不變。 |
| 2026-08-13 | v1.9：選材請求必帶員工編號；後端認 `uid`／`userId` |
| 2026-07-12 | v1.5.1：GAS Tier1 `warmHotMasterCaches_`（CheckinSystem 員工；project-console 案場／顧客／員工）；前端 HubRefCache |
| 2026-07-12 | v1.5：§2.2 參考主檔收斂 `HubRefCache`（`tanxin_ref_v1:*`）；§9 模組規格；§7 對照表；顧客名冊全站共用 |
| 2026-07-01 | v1.4：`get_hub_core_data` 待審紅點含 `pendingAppeals`；假勤審核／申訴 UX |
| 2026-07-01 | v1.3：§4 增 `hub_liff_id` 與 postMessage 協定；§6 OperatorContext 已實作；§7 對齊 6/30 會計收斂與 `hubLiffId` 修復；HUB `index.html` 版號防快取 |
| 2026-06-22 | v1.2：§0 定案方案 A；§1.1 改為單一員工主檔；區分員工／廠商身分；廠商雙來源搜尋列未來 |
| 2026-06-22 | v1.1：§1.1 HUB／會計可能讀不同試算表檔；三處 Script Property 對齊流程 |
| 2026-06-22 | 初版：釐清 HUB／會計 UID 與應傳承欄位、儲存層與壽命；定 `tanxin_operator_v1` 收斂方向 |
