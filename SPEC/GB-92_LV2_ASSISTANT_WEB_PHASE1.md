# GB-92 權限二（Lv2）設計助理內部公務網頁入口 — 第一期規格

**任務編號**：`gb-lv2-assistant-web-20261228`（GB-92）  
**文件性質**：第一期「規格＋假資料合約測試」；**不合併、不部署、不改正式 OAuth／Dropbox 設定**  
**版本**：2026-12-28 phase-1-spec

---

## 給 Dot 的三點摘要（開頭必答）

### （1）任務編號與排程

| 項目 | 說明 |
|------|------|
| **GB-92** | 本文件＋`tools/lv2-assistant-web/` 假資料合約測試；PR 僅交規格與測試，**不實作正式網頁、不接通正式橋** |
| **GB-89** | 已結案（窗簾估價八項定案）；與本任務無依賴 |
| **下一階段** | 待豪哥核准本規格後，再排實作（HUB 入口、GAS／Bridge API、Dropbox OAuth 暫存區、Dot 處理鏈） |

### （2）既有 Lv2 定義與是否沿用員工入口

**Lv2 ＝ Checkin「員工資料」欄位 `權限` 數值 `2`（一般員工）**

| 出處 | 檔案 | 行號 | 內容 |
|------|------|------|------|
| 員工主檔定義 | `backend_gas/CheckinSystem/SPEC/11_EMPLOYEE_MANAGEMENT_SPEC.md` | 18 | `權限` → `permission`：**1=無, 2=一般, 3=進階, 4=主管, 5=管理員** |
| 派工寫入門檻 | `backend_gas/project-console/employee_todo.js` | 208–222 | `etResolvePageAuth_(payload, requireWrite)`：**寫入需權限 ≥ 2**（LIFF＋員工表） |
| HUB 主控台入口 | `liff-checkin/spa/app.js` | 186–188 | `canUseKnowledgeBase`／`canUseDispatchEntry`：**permission ≥ 2** |
| HUB 路由閘門 | `liff-checkin/spa/app.js` | 417–435 | `#/kb`、`#/employee-todo`：**permission &lt; 2 導回 dashboard** |
| 會計日常門檻（對照） | `liff-checkin/shared/js/accounting_api.js` | 14、27 | `INGEST_MIN_PERMISSION = 2`（收支登錄等） |
| 身分傳承總則 | `liff-checkin/SPEC/19_HUB與會計全域身分傳承.md` | 115 | `permission` 來自 Checkin；**後端查表為準** |

**是否沿用現行員工入口？——建議「是」，最小改動：**

1. **登入與身分**：沿用 **添心設計官方 LINE → HUB SPA（`HUB_LIFF_ID`）** → `userProfile.userId` ＋後端查表 `permission`。不另開員工密碼、不把 Dot token／全庫權限下放到瀏覽器。
2. **新功能掛法**：在 HUB 新增 hash 路由（建議 `#/lv2-assistant` 或 `#/internal-assistant`），**permission ≥ 2** 顯示卡片；iframe 或獨立靜態模組皆可，但須與現有 `uid`／`permission` query 傳承一致（見 `SPEC/19`）。
3. **與派工單區隔**：現有 `#/employee-todo` 為**工地派工**（獨立 LIFF、`?role=paigong`）；GB-92 為**內部公務（文件／摘要／擬稿）**，任務模型與 Dropbox 暫存區獨立，避免混用派工試算表語意。
4. **後端派工**：處理鏈走 **Agent Bridge → Dot（`agt_dot`）**；可參考既有 `agent_dispatch_*`／`agent_kb_*` 的 bridge key、`bridge_agent` 白名單、`idempotency_key` 模式，但 **GB-92 使用新 action 名稱空間**（見 §6），不讓 Lv2 網頁直接呼叫派工 bridge 寫入。

### （3）建議最小功能、權限界線與驗收流程

**最小功能（第一期實作範圍，規格期僅測合約）**

- 員工網頁：新增公務請求（文字說明）、選擇**既有 Dropbox 連結**或**上傳至公司暫存區**、查看**自己**的任務狀態與結果連結。
- 溝通橋：只收 **工作編號、文字、受控連結、中繼資料**；Dot 處理後寫回結果至 Dropbox 暫存／既有位置並回傳連結。
- **不做**：正式修改公司檔案並生效、對外傳送、自動刪除正式檔、匿名公開連結、擴權。

**權限界線**

- 僅 **permission === 2** 之「一般設計助理」為主要對象；permission 3+ 是否可進入同一頁：**第一期不開管理面**，若進入僅視同較高權限員工但 API 仍以「最低株」Lv2 允許清單閘住（見 §4）。
- **嚴禁** Lv2 觸發：個資匯出、財務／人事敏感、對外傳送、刪除／批次覆寫、改權限、部署。

**驗收流程（假資料期）**

1. `npm run test:gb92-lv2-assistant` 全綠（權限矩陣、禁止動作、橋 payload、上傳閘門、去重、本人範圍）。
2. 豪哥審閱本 SPEC（含 Dropbox 七點）。
3. 核准後才開實作 PR（含 UI、GAS action、Bridge 運維），並以**隔離環境**端對端驗收。

---

## 1. 背景與目標

一般設計助理（權限二）需要一個**公司內部**網頁入口：提出公務需求（找文件、摘要、排版、擬稿、待確認資料），由 **Agent Bridge** 轉 **Dot** 處理，結果回到員工可見的網頁。文件要**正式修改／送出／共享**時，仍由人工核准。

第一期交付本規格與合約測試；**不部署、不合併實作 PR**。

---

## 2. 架構概覽

```mermaid
flowchart TB
  subgraph EmployeeZone["員工區（Lv2）"]
    HUB[HUB SPA 官方 LIFF]
    WEB[Lv2 公務網頁模組]
    HUB --> WEB
  end

  subgraph DropboxZone["公司 Dropbox"]
    STG["工作暫存區<br/>每件獨立目錄"]
    EXIST["既有受控檔案"]
  end

  subgraph BridgeZone["溝通橋（無二進位）"]
    BR[Agent Bridge]
  end

  subgraph DotZone["Dot（agt_dot）"]
    DOT[處理／擬稿／摘要]
  end

  WEB -->|"直傳檔案<br/>不經橋"| STG
  WEB -->|"貼既有連結"| EXIST
  WEB -->|"驗證 file id／大小／權限後<br/>job_id＋文字＋連結"| BR
  BR --> DOT
  DOT -->|"依員工原檔案權限"| STG
  DOT -->|"成果受控連結"| BR
  BR -->|"狀態／結果連結"| WEB
```

---

## 3. 循序圖：提交一筆公務（含 Dropbox 直傳）

```mermaid
sequenceDiagram
  participant E as 員工瀏覽器
  participant H as HUB／Lv2 頁
  participant D as Dropbox API
  participant G as GAS（任務登錄）
  participant B as Agent Bridge
  participant Dot as Dot

  E->>H: LINE LIFF 登入（permission≥2）
  H->>G: auth_me（查員工表）
  E->>H: 填寫說明、選檔或貼連結
  alt 上傳新檔
    H->>D: 建立 job 目錄＋上傳（小檔一次性 URL／大檔 session）
    D-->>H: file id、size、status
    H->>H: 驗證閘門（fail-closed）
  else 既有檔
    H->>H: 僅接受受控連結／file id（不重傳）
  end
  H->>G: lv2_assistant_job_create（idempotency_key）
  G-->>H: job_id、queued
  H->>B: 文字＋job_id＋controlled_links（無 binary）
  B->>Dot: bridge_agent agt_dot
  Dot->>D: 讀寫（不 elevates 權限）
  Dot-->>B: 結果連結＋狀態
  B-->>G: lv2_assistant_job_patch（狀態）
  G-->>H: 員工輪詢／推播 UI 更新
  E->>H: 僅能 list／get 自己的 job_id
```

---

## 4. 權限矩陣

### 4.1 身分與入口

| 角色 | Checkin permission | 入口 | 說明 |
|------|-------------------|------|------|
| 無權限 | 1 | 不可進 Lv2 公務頁 | 對齊 HUB 多處 ≥2 閘門 |
| **Lv2 設計助理** | **2** | HUB → Lv2 公務頁 | 本期主角 |
| 進階／主管 | 3–4 | 第一期不另開管理 UI | 若誤入，API 仍用 Lv2 允許清單 |
| 管理員 | 5 | 不在本頁授予 Dot 管理 | 人工作業 |

### 4.2 動作允許／禁止（合約：`tools/lv2-assistant-web/lv2-assistant-contract.mjs`）

| 動作類型 | Lv2 | 備註 |
|----------|-----|------|
| 內部文件查找 | ✅ | 僅授權範圍 |
| 摘要、格式整理、擬稿 | ✅ | 產出為草案／建議稿 |
| 待確認資料標記 | ✅ | 不寫回正式帳 |
| 建立工作、查自己工作 | ✅ | `requester_user_id` 隔離 |
| Dropbox 暫存上傳、貼既有連結 | ✅ | 直傳 Dropbox，不經橋 |
| 個資／財務人事敏感讀取 | ❌ | fail-closed |
| 對外傳送、刪除正式檔、批次覆寫 | ❌ | |
| 改權限、部署 | ❌ | |
| 橋上帶 binary／base64 附件 | ❌ | 掃描 payload |

### 4.3 治理欄位（須保留）

- **授權**：每次 API `liff_id_token` 或 HUB 短效憑證＋**後端查表**。
- **身分稽核**：`user_id`、`display_name`、`permission`、時間、來源 `hub`／`standalone`。
- **任務編號**：`job_id`（建議 `gb92-` 前綴＋ULID／UUID）。
- **Idempotency**：`idempotency_key`（客戶端產生；衝突則 `IDEMPOTENCY_CONFLICT`）。
- **狀態機**：`draft` → `awaiting_upload_verify` → `queued` → `processing` → `done`｜`failed`｜`needs_human`。
- **異常回復**：失敗可**安全重試**（同一 `idempotency_key` 回放）；`WRITE_UNCLEAR` 時禁止自動重送（對齊派工 bridge 語意）。

---

## 5. Dropbox 檔案交換（豪哥 18:00 同意 — 完整納入）

以下七點為**硬性規格**；假資料驗證見上傳閘門合約測試。

1. **溝通橋只傳**：工作文字、編號、`job_id`、必要中繼資料、**受控文件連結**（`file_id` 或公司核准之私有連結）、進度與成果連結。**嚴禁**二進位、`base64`、`data:` URL、或 `attachment` 類欄位。
2. **已在公司 Dropbox 的檔**：員工或系統在網頁**貼受控連結**；**不重傳**、不經 TX03／TX34／溝通橋轉檔。
3. **員工選檔上傳**：瀏覽器以 **Dropbox API 直傳**至公司**工作暫存區**（路徑建議：`/添心內部/Lv2公務暫存/{yyyy}/{job_id}/`）；**不經**溝通橋、不經 GAS 承載檔體。
4. **每件工作獨立目錄**；上傳前後以員工 **Dropbox 身分（OAuth）** 驗證對該目錄的寫入權；上傳成功後必須寫入並驗證 **`file_id`、size、`upload_status=complete`**；**未完成或權限無法核實 → 不得呼叫 Bridge 派工（fail-closed）**。
5. **大檔**：一般檔可用 Dropbox 一次性上傳網址；大檔實作時研究 `upload_session/start|append_v2|finish`，或由員工在桌面同步後**只貼連結**。**不假設**單次上傳 URL 可斷點續傳。
6. **網頁 UX**：顯示上傳進度、失敗原因、可安全重試（新 `idempotency_key` 或相同 key 回放規則）；避免重複建立 `job_id` 覆寫他人目錄。
7. **Dot 處理與清理**：Dot **依員工原有檔案授權**處理（不以較高服務帳號繞過）；成果寫回公司 Dropbox 並回傳**受控連結**；暫存**保留期限與自動清理**列為**待豪哥確認**；**不自動刪正式檔、不開匿名公開連結、不擴張 ACL**。

### 5.1 上傳驗證閘門（fail-closed）

合約函式 `validateUploadVerificationGate` 檢查：

| 欄位 | 要求 |
|------|------|
| `job_id` | 非空 |
| `file_id` | 以 `id:` 開頭 |
| `size_bytes` | &gt; 0 |
| `upload_status` | `complete` |
| `owner_user_id` === `uploader_user_id` | 本人目錄 |
| `permission_verified` | `true` |

任一不符 → `dispatch_allowed: false`，前端不得呼叫 Bridge。

---

## 6. API／資料結構草案

> **第一期 PR 不新增 GAS action、不改 Script Properties**；以下為實作期契約草案。

### 6.1 前端 → GAS（project-console 或新模組）

| action | 最小 permission | 說明 |
|--------|-----------------|------|
| `lv2_assistant_auth_me` | 2 | 回傳 `user_id`、`permission`、`display_name` |
| `lv2_assistant_job_create` | 2 | 建立任務；需 `idempotency_key` |
| `lv2_assistant_job_list` | 2 | **僅 `requester_user_id = 呼叫者`** |
| `lv2_assistant_job_get` | 2 | 同上 |
| `lv2_assistant_job_request_dispatch` | 2 | 閘門通過後，由**後端**代送 Bridge（瀏覽器不持有 bridge key） |

### 6.2 任務物件（JSON）

```json
{
  "job_id": "gb92-01HZ…",
  "task_ref": "gb-lv2-assistant-web-20261228",
  "requester_user_id": "U…",
  "instruction_text": "請摘要並整理成 A4 一頁",
  "controlled_links": [
    { "kind": "dropbox", "file_id": "id:xxx", "label": "來源.pdf" }
  ],
  "status": "queued",
  "result_links": [],
  "idempotency_key": "client-stable-key",
  "created_at_ms": 0,
  "updated_at_ms": 0
}
```

### 6.3 後端 → Agent Bridge（僅伺服器）

- 標頭／金鑰：沿用 **EMPLOYEE_TODO_BRIDGE_KEY 類型之分離金鑰**（建議新 Property：`LV2_ASSISTANT_BRIDGE_KEY`，**不得**與 `TINA_SERVICE_SECRET` 相同）。
- `bridge_agent`：`{ "agent_id": "agt_dot", "display_name": "Dot" }`（白名單對齊 `employee_todo.js` `ET_BRIDGE_AGENT_WHITELIST_`）。
- Body：**禁止檔體**；僅 §5.1 驗證過之連結與文字。

### 6.4 儲存（實作期選一）

- **方案 A**：專用試算表分頁或獨立 Sheet（類似 `employee_todo` meta 稽核）。
- **方案 B**：TX34 任務佇列（需隔離 Lv2 命名空間）。

第一期 spec **不決策**；由實作 PR 提出 migration。

---

## 7. 例外、清理與待確認

| 項目 | 狀態 |
|------|------|
| 暫存目錄保留天數 | **待確認**（豪哥） |
| 是否需主管核准才送 Dot | **待確認**（建議第一期：`needs_human` 狀態＋人工按鈕） |
| Lv2 是否可用公司知識庫 API（`KB_API` permission≥2） | 可**唯讀**引用；**不可**透過本通道寫入全庫 |
| 失敗重試上限 | 建議 3 次指數退避；相同 `idempotency_key` 回放 |

---

## 8. 測試與檔案索引

| 路徑 | 說明 |
|------|------|
| `tools/lv2-assistant-web/lv2-assistant-contract.mjs` | 權限、橋 payload、上傳閘門、去重、本人範圍 |
| `tools/lv2-assistant-web/test/gb92-lv2-assistant.test.mjs` | Node 原生單元測試 |
| `npm run test:gb92-lv2-assistant` | 本地／CI 執行 |
| `.github/workflows/gb92-lv2-assistant-tests.yml` | PR 觸發 |

**後端對照（實作期，本期不改）**

- `backend_gas/project-console/employee_todo.js`：`agent_dispatch_*`、`idempotency_key`、稽核 meta。
- `backend_gas/project-console/kb_agent_bridge.js`：`agent_kb_*`、`COMPANY_KB_BRIDGE_KEY`。

---

## 9. 第一期 PR 範圍外（明確不做）

- 合併、部署、`clasp push`、正式 OAuth／Dropbox App 設定變更。
- 新增試算表分頁、GAS Script Properties、對外 Slack／LINE 發訊。
- 員工瀏覽器持有 Bridge 金鑰或 Dot 管理權限。

---

## 10. 變更紀錄

| 日期 | 說明 |
|------|------|
| 2026-12-28 | 第一期完整 SPEC；納入 Dropbox 七點；假資料合約測試 |