# GB-92 權限二設計助理｜內部公務網頁（第一期規格）

**任務**：`gb-lv2-assistant-web-20261228`  
**性質**：規格＋假資料測試 PR；**不合併、不部署**

---

## 給 Dot 的三點摘要

### （1）任務與排程

- **GB-92 本期**：完整白話 SPEC＋隔離合約／端到端假資料測試（見 `npm run test:gb92-lv2-assistant`）。
- **GB-89**：已結案，與本任務無依賴。
- **下一步**：豪哥核准本規格後，才排實作（網頁、GAS、Dropbox App 綁定、Bridge 運維）。

### （2）Lv2 是什麼？入口怎麼接？

| 說明 | 檔案 | 行號 |
|------|------|------|
| `權限` 欄：**2＝一般員工**（本任務稱 Lv2） | `backend_gas/CheckinSystem/SPEC/11_EMPLOYEE_MANAGEMENT_SPEC.md` | 18 |
| 派工頁寫入：**LIFF token 驗證**，寫入需 **≥2**；**禁止只靠 userId** | `backend_gas/project-console/employee_todo.js` | 207–223 |
| HUB 知識庫／派工入口顯示 **≥2** | `liff-checkin/spa/app.js` | 186–188 |
| HUB 路由：`#/kb`、`#/employee-todo` **permission&lt;2 導回** | `liff-checkin/spa/app.js` | 417–435 |
| 會計「收支登錄」門檻 **≥2**（對照） | `liff-checkin/shared/js/accounting_api.js` | 14、27 |

**建議**：新頁掛在 **HUB 官方 LIFF**（與 `SPEC/19_HUB與會計全域身分傳承.md` 相同），加 `#/lv2-assistant` 卡片（≥2 可見）。  
**身分**：API **只信後端驗證的 `liff_id_token`**（對 LINE 驗簽＋查員工表），**不信任**網址上的 `uid`／`permission`（那些最多當 UI 預顯，授權以查表為準）。

### （3）最小功能與驗收

- **能做**：內部文件查找、摘要、格式整理、擬稿、標記待確認；檔案用 **Dropbox 暫存＋受控連結**；結果回網頁。
- **不能做**：正式對外送出、改正式檔、刪除、批次覆寫、個資／財務人事敏感、部署、改權限。
- **假資料驗收**：合約單元＋端到端模擬全綠；豪哥審 SPEC 後才做真環境。

---

## 一、員工實際怎麼用（先看這段）

### 1.1 目標（白話）

設計助理在公司手機／電腦打開 **添心主控台** → 進 **「內部公務助理」** → 用白話說要什麼 → 需要時附檔案 → 等 Dot 處理完 → 在同一頁看結果連結。**不會**自動幫你寄給客戶或改正式雲端檔。

### 1.2 動作流程表

| 步驟 | 你（員工）做什麼 | 系統怎麼回 | 結果 |
|------|------------------|------------|------|
| 1 | 用 LINE 開主控台，點「內部公務助理」 | 後端用 LIFF token 查你是不是在職、權限是否 ≥2 | 進得去或顯示無權限 |
| 2 | 填「要做什麼」（例如：幫我摘要這份規格） | 後端檢查是否含禁止需求（個資、薪資、外傳等） | 通過或提示改寫 |
| 3 | 按「建立工作」 | **後端先開任務編號 `job_id` 和 Dropbox 暫存目錄**（此時還不派工） | 畫面顯示工作編號與上傳區 |
| 4a | 若檔已在公司 Dropbox：貼**受控連結**（或選檔時帶出 file id） | 後端辨識是否為公司 Dropbox、是否非匿名公開連結 | 連結進工作紀錄 |
| 4b | 若要上傳新檔：在網頁選檔 | 後端向 Dropbox 要**一次性上傳網址**（小檔）→ 瀏覽器**直傳**到公司暫存目錄 | 顯示上傳進度；**不經**溝通橋 |
| 5 | 上傳完成後按「送出處理」 | **後端**向 Dropbox 查 file id、大小、路徑是否在該 `job_id` 目錄、你有無權限 | 全過才派工；缺一項 **不派** |
| 6 | 等待 | 後端代送 **Agent Bridge**（瀏覽器不碰 Bridge 金鑰）→ Dot 處理 | 狀態：處理中 |
| 7 | 刷新或等通知 | Dot 把成果放到暫存區（受控連結）→ 後端更新工作 | 顯示「完成」與下載／預覽連結 |
| 8 | 若要正式對外或改正式檔 | — | **你自己找主管／人工核准**；系統不自動做 |

### 1.3 與工地「派工單」差別

`#/employee-todo` 是工地派工（`?role=paigong`、專用 LIFF）。**本頁**是辦公室文件類公務，任務表與目錄獨立，不要混同一張派工表。

---

## 二、整體架構（統一順序：先建任務→上傳→後端查核→後端派工）

```mermaid
sequenceDiagram
  participant E as 員工瀏覽器
  participant G as 公司後端 GAS
  participant D as Dropbox
  participant B as Agent Bridge
  participant Dot as Dot

  E->>G: LIFF id_token（建立工作）
  G->>G: 驗 token＋員工表 permission≥2
  G->>G: 產生 job_id、暫存目錄路徑
  G->>D: （公司權杖）建立目錄／準備上傳
  G-->>E: job_id、上傳用一次性 URL 或 session 指示

  alt 新檔上傳
    E->>D: POST 一次性 URL（無公司 token）
    D-->>E: 上傳結果 content-hash
    E->>G: 通知上傳完成（job_id、預期大小）
  else 既有檔
    E->>G: 受控連結或 file_id
  end

  G->>D: files/get_metadata 等查核大小、路徑、ACL
  G->>G: 驗證閘門 fail-closed
  G->>B: 僅文字＋job_id＋受控連結（伺服器金鑰）
  B->>Dot: agt_dot
  Dot->>D: 讀寫（不提高權限）
  Dot-->>B: 成果連結
  B-->>G: 狀態
  G-->>E: 查自己的工作（再次驗 token）
```

**重點**：瀏覽器**永遠不直接呼叫 Bridge**；**先**有 `job_id` 與目錄，**再**上傳，**再**由伺服器查 Dropbox 後派工。

---

## 三、Dropbox 設計（依官方文件；不能確定的列待確認）

參考：[get_temporary_upload_link](https://www.dropbox.com/developers/documentation/http/documentation#files-get_temporary_upload_link)（API 文件亦見 `docs.dropboxapi.com`）。

### 3.1 誰簽發一次性上傳網址？

| 項目 | 說明 |
|------|------|
| **誰呼叫 API** | **公司後端**（持有 Dropbox OAuth，scope 至少 `files.content.write`，建議最小權限） |
| **呼叫時機** | 員工已建立 `job_id` 後，後端決定最終路徑：`commit_info.path` 必須在該工作的暫存目錄內 |
| **回給瀏覽器什麼** | 短期 `link` URL；**不含**公司 refresh token／長期 access token |
| **有效時間** | 官方：`duration` 60–14400 秒（最長 4 小時）；用畢或過期須重新簽發 |
| **大小限制** | 官方與論壇：**與一般 upload 相同，約 150MB 以內**適用一次性連結；**更大檔無法在瀏覽器端免 token 分段上傳** |

### 3.2 瀏覽器如何在不拿公司 token 的情況下直傳？

1. 員工選檔 → 前端請求後端「給我這個 `job_id` 的上傳許可」。  
2. 後端用公司權杖呼叫 `POST /2/files/get_temporary_upload_link`，`commit_info.path` 指到該工作目錄。  
3. 前端對 `link` 發 `POST`，`Content-Type: application/octet-stream`，body 為檔案二進位。  
4. 成功回應含 `content-hash`；前端回報後端，**後端再以公司權杖 `files/get_metadata` 核對 id、size、路徑**（不信任瀏覽器單方面聲稱）。

### 3.3 如何限定在「該員工、該工作」目錄？

| 做法 | 說明 |
|------|------|
| 路徑規則 | 建議：`/添心內部/Lv2公務暫存/{年}/{job_id}/…`，`job_id` 內含隨機段，避免猜測 |
| 簽發連結時綁路徑 | 一次性 URL 的 `commit_info.path` 只能落在該 `job_id` 下；換路徑須新連結 |
| 派工前再查 | 後端驗證 metadata 的 parent path 含該 `job_id` 目錄（合約：`validateUploadVerificationGate`） |
| 員工身分 | 建立工作時 `requester_user_id` 必須來自 **LIFF 驗證**，與目錄擁有者一致 |

### 3.4 LINE 身分與 Dropbox 身分對應（待確認項）

| 已知 | 待豪哥／實作期確認 |
|------|---------------------|
| LINE `userId` 以 Checkin 員工表為準 | 每位員工是否各有一組 Dropbox 成員帳號？還是統一公司 App ＋後端代寫？ |
| 上傳驗證以「工作擁有者＝LIFF 使用者」為最低條件 | 若用公司 App 代寫，如何證明「此檔為該員工發起」——建議稽核欄位：LINE uid、操作時間、job_id |

**本期 SPEC 不假設**「員工各自 OAuth Dropbox」已上線；實作時二選一必須寫進部署說明。

### 3.5 既有連結怎樣算「受控」？

前端＋後端規則（合約 `validateControlledDropboxReference`）：

- 接受：`file_id`（`id:…`）；或 `dropbox.com` 且含 `rlkey`／`/scl/fi/` 等可驗證之分享形式。  
- **拒絕**：`dl.dropboxusercontent.com` 且 `dl=1` 等視為**匿名公開下載**。  
- **其餘連結**：後端必須再呼叫 Dropbox API 查分享設定（**待確認**：團隊資料夾 policy 細節）。

### 3.6 大檔與續傳

| 情境 | 作法 |
|------|------|
| ≤約 150MB | `get_temporary_upload_link` 瀏覽器直傳 |
| &gt;約 150MB | 官方：**沒有**免 token 的瀏覽器分段方案；需 **檔案經公司後端串流**（`upload_session` 全程帶 access token），或請員工 **桌面同步後只貼連結** |
| 不假設 | 單次上傳 URL 可斷點續傳 |

### 3.7 成果回存與人工核准

- Dot 產出寫入：`…/{job_id}/out/`（**待確認**保留天數）。  
- 回傳給員工的僅 **受控連結**；標示「草案／待確認」。  
- 要覆蓋正式專案資料夾、寄給客戶：**不在本系統按鈕內**；走現有人工作業。

---

## 四、權限矩陣（角色 × 動作）

**說明**：本通道 API 一律 **permission 須為有效整數 1–5**（否則 `INVALID_PERMISSION`）。進入本頁需 **≥2**。進入後，**不論 2～5**，動作只限下表「允許」欄（高權限不另開後門）。

| 動作 | perm=1 | perm=2 | perm=3 | perm=4 | perm=5 |
|------|--------|--------|--------|--------|--------|
| 進入頁面 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 建立工作 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 上傳暫存／貼受控連結 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 查**自己**工作／結果 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 查他人工作 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 內部文件查找／摘要／排版／擬稿 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 個資／薪資／人事敏感 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 對外傳送 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 刪除正式檔／批次覆寫 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 改權限／部署 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 瀏覽器直連 Bridge | ❌ | ❌ | ❌ | ❌ | ❌ |

**文字需求檢查**（不只 action 名稱）：建立工作與派工前，掃描說明是否含個資、薪資、人事、外傳、刪除部署等（合約 `scanInstructionForForbiddenRequests`）。Dot 回傳前應同樣拒絕違規產出（實作期 policy）。

---

## 五、API 草案（實作期；本期 PR 不新增 GAS）

**共通**：每個請求帶 `liff_id_token`；後端自行查 `permission`，**忽略**不可信 query。

### 5.1 `lv2_assistant_job_create`

**請求**

```json
{
  "action": "lv2_assistant_job_create",
  "liff_id_token": "…",
  "idempotency_key": "client-stable-uuid",
  "instruction_text": "請摘要…"
}
```

**成功**

```json
{
  "success": true,
  "job_id": "gb92-…",
  "job_folder_path": "/添心內部/Lv2公務暫存/2026/gb92-…",
  "status": "awaiting_upload"
}
```

**錯誤碼（例）**：`AUTH_TOKEN_INVALID`、`PERMISSION_TOO_LOW`、`INSTRUCTION_FORBIDDEN`、`IDEMPOTENCY_CONFLICT`

### 5.2 `lv2_assistant_upload_prepare`

後端簽發 Dropbox 一次性上傳連結，或回傳大檔需走後端／改貼連結之指示。

**錯誤**：`JOB_NOT_FOUND`、`SCOPE_DENIED`、`DROPBOX_POLICY`（待確認）

### 5.3 `lv2_assistant_job_request_dispatch`

後端完成 Dropbox 查核後代送 Bridge。

**錯誤**：`UPLOAD_INCOMPLETE`、`SIZE_MISMATCH`、`PATH_NOT_IN_JOB`、`PERMISSION_UNVERIFIED`、`BRIDGE_BINARY_FORBIDDEN`

### 5.4 `lv2_assistant_job_list`／`job_get`

僅 `requester_user_id === token 使用者`。

**錯誤**：`SCOPE_DENIED`

---

## 六、例外處理表

| 狀況 | 使用者看到 | 系統行為 |
|------|------------|----------|
| LIFF 過期 | 請重新從主控台開啟 | 不建任務 |
| 說明含禁止需求 | 白話拒絕原因 | 不建任務／不派工 |
| 上傳未完成就按送出 | 請等上傳完成 | `dispatch` 次數 0 |
| 大小與 Dropbox 不符 | 請重新上傳 | fail-closed |
| 冪等鍵重複且內容不同 | 勿重複提交 | `IDEMPOTENCY_CONFLICT` |
| 冪等鍵重複且相同 | 顯示原工作 | 回放，不重複派工 |
| Bridge 失敗 | 處理失敗，可重試 | 狀態 `failed`；重試規則**待確認** |
| 查別人工作 | 找不到 | `SCOPE_DENIED`（不透露是否存在） |

---

## 七、儲存方案建議（對齊現行系統）

建議比照 **`employee_todo` 派工表**（`backend_gas/project-console/employee_todo.js`）：

- **任務列**：獨立試算表或新增分頁（欄位：`job_id`、`requester_user_id`、`status`、路徑、連結 JSON、時間戳）。  
- **冪等與稽核**：寫入既有 **`meta` 分頁鍵值**（同 `dispatch_idem:`／`dispatch_audit:` 模式，見同檔約 1084–1086 行），**本期 PR 不新增分頁**。  
- **Bridge 金鑰**：新 Script Property（例如 `LV2_ASSISTANT_BRIDGE_KEY`），分離於 `EMPLOYEE_TODO_BRIDGE_KEY`（見同檔 1082–1083 行）。

---

## 八、溝通橋 payload 規則

- 只允許欄位：`job_id`、`idempotency_key`、`instruction_text`、`controlled_links`（輸入多欄一律拒絕，見合約）。  
- 禁止 binary、附件欄位、嵌入 data URL／長 base64。  
- 組裝後再由後端代送；`bridge_agent` 白名單 **`agt_dot`**（對齊 `employee_todo.js` 1087 行）。

---

## 九、測試與檔案

| 路徑 | 用途 |
|------|------|
| `tools/lv2-assistant-web/lv2-assistant-contract.mjs` | 權限、文字、橋、上傳閘門、冪等、Dot 讀檔 |
| `tools/lv2-assistant-web/lv2-assistant-flow-sim.mjs` | 假資料端到端 |
| `npm run test:gb92-lv2-assistant` | 單元＋E2E |

---

## 十、待確認（不猜）

1. 暫存目錄保留天數與自動清理。  
2. 員工 Dropbox 成員帳號 vs 公司 App 代寫之最終模式。  
3. 大檔超過 150MB 是否一律改「只貼連結」。  
4. 送 Dot 前是否需主管按鈕核准。  
5. 團隊分享連結在後端如何一律判斷為受控。

---

## 十一、變更紀錄

| 日期 | 內容 |
|------|------|
| 2026-12-28 | 初版 |
| 2026-12-28 | 修正流程（先建任務→後端派工）、Dropbox 細節、合約補洞、白話流程、矩陣與 API |