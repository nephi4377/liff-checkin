# GB-92 權限二設計助理｜內部公務網頁（第一期規格）

**任務**：`gb-lv2-assistant-web-20261228`  
**性質**：規格＋假資料測試 PR；**不合併、不部署**

---

## 給 Dot 的三點摘要

### （1）任務與排程

- **GB-92 本期**：白話 SPEC（**架構圖＋循序圖**）＋隔離合約／端到端假資料測試（`npm run test:gb92-lv2-assistant`）。
- **GB-89**：已結案。
- **下一步**：豪哥核准後才實作（GAS、員工 Dropbox 綁定、Bridge）。

### （2）Lv2 與入口

| 說明 | 檔案 | 行號 |
|------|------|------|
| `權限`：**2＝一般** | `backend_gas/CheckinSystem/SPEC/11_EMPLOYEE_MANAGEMENT_SPEC.md` | 18 |
| LIFF 寫入 **≥2**，禁止只靠 userId | `backend_gas/project-console/employee_todo.js` | 207–223 |
| HUB 入口 **≥2** | `liff-checkin/spa/app.js` | 186–188 |
| 路由閘 **&lt;2 導回** | `liff-checkin/spa/app.js` | 417–435 |
| 會計收支 **≥2**（對照） | `liff-checkin/shared/js/accounting_api.js` | 14、27 |
| 公司 Dropbox（**無**員工對照欄） | `backend_gas/CheckinSystem/dropbox_api.js` | 7–10、63 |

**入口**：HUB 官方 LIFF → `#/lv2-assistant`（≥2）。API 只驗 **`liff_id_token`＋員工表**；不信網址 `uid`／`permission`。

### （3）最小功能、驗收與清理政策

**能做**：查找／摘要／整理／擬稿／待確認；檔案 **瀏覽器直傳 Dropbox**（不經溝通橋、不經 TX03／TX34）；Bridge 只送文字與 **file_id**。  
**不能做**：對外送、改正式檔、刪除、批次覆寫、敏感資料、部署、改權限。  
**清理政策（硬性）**：**不自動刪正式檔**；**不開匿名公開連結**；**不擴張 Dropbox ACL**；暫存清理天數**待確認**。

**員工實際操作驗收（豪哥／助理親自走一輪）**

1. 用 LINE 開主控台 → 進「內部公務助理」→ 確認權限 1 進不去、權限 2 進得去。  
2. 建工作：填說明、選任務類型（查找／摘要／整理／擬稿）→ 拿到 `job_id`。  
3. 小檔：上傳完成 → 按送出 → 狀態變「處理中」→ 完成後只看得到**自己的**結果連結。  
4. 大檔（或無綁定）：畫面只允許 **貼既有 file_id／同步後連結**，不能假裝已上傳。  
5. 故意貼公開分享連結 → 系統拒絕。  
6. 說明寫「寄給客戶」→ 系統拒絕。  
7. 重按送出／連點：不應派工兩次（冪等）。  
8. 換另一位員工帳號：看不到上一筆工作。  
9. 假資料合約測試全綠後，才進隔離環境 E2E；**本期 PR 不要求上正式 Dropbox**。

---

## 一、員工怎麼操作（動作流程）

| 步驟 | 你做什麼 | 系統回什麼 |
|------|----------|------------|
| 1 | LINE 開主控台 → 內部公務助理 | 驗 LIFF；≥2 才可進 |
| 2 | 選任務類型＋填說明 | 擋禁止字眼 |
| 3 | 按「建立工作」 | **後端**給 `job_id`＋暫存路徑；**還不派工** |
| 4 | 附檔：上傳或貼 **file_id** | 檔案 **直傳 Dropbox**（見第三節）；橋不帶檔 |
| 5 | 按「送出處理」 | 後端查 Dropbox 權限／大小／目錄 → 才派工 |
| 6 | 等待 | Dot 處理；結果進暫存 **out/** |
| 7 | 看結果連結 | 僅本人可見；標「草案」 |
| 8 | 要放正式案號資料夾／寄客戶 | **人工核准**，本系統不自動做 |

---

## 二、架構圖（元件）

```mermaid
flowchart TB
  subgraph Employee["員工端"]
    LIFF[LINE LIFF 登入]
    HUB[HUB 主控台]
    PAGE[內部公務助理頁]
    LIFF --> HUB --> PAGE
  end

  subgraph Backend["公司後端（GAS）"]
    API[lv2_assistant_* API]
    AUDIT[稽核／冪等 meta]
    BRPROXY[Bridge 代送]
    API --> AUDIT
    API --> BRPROXY
  end

  subgraph Dropbox["Dropbox（公司）"]
    JOBDIR["暫存／{job_id}/in|out"]
  end

  subgraph Agents["Agent"]
    BRIDGE[Agent Bridge]
    DOT[Dot agt_dot]
    BRIDGE --> DOT
  end

  PAGE -->|"liff_id_token"| API
  PAGE -->|"員工 OAuth：直傳"| JOBDIR
  API -->|"建夾／查 metadata／sharing"| JOBDIR
  BRPROXY --> BRIDGE
  DOT -->|"僅員工既有權限"| JOBDIR
  API -->|"狀態／結果 file_id"| PAGE
```

**禁止**：瀏覽器 → Bridge；檔案 → 溝通橋／TX03／TX34；公司後端代為「中轉檔案位元組」。

---

## 三、循序圖（先建任務 → 直傳 → 後端查核 → 後端派工）

```mermaid
sequenceDiagram
  participant E as 員工瀏覽器
  participant G as GAS
  participant D as Dropbox
  participant B as Bridge
  participant Dot as Dot

  E->>G: job_create（LIFF token、task_type、說明）
  G->>G: 驗員工表≥2；查 Dropbox 對照
  alt 無對照或未核實
    G-->>E: 拒絕；不建上傳
  else 通過
    G->>D: 建 job 目錄＋員工專用 ACL
    G-->>E: job_id、上傳方式
  end

  alt 小檔
    G->>D: get_temporary_upload_link（路徑鎖在 job 內）
    G-->>E: 一次性 URL
    E->>D: POST octet-stream
    D-->>E: content-hash
  else 大檔
    E->>D: upload_session（員工權杖 start/append/finish）
    Note over E,D: append offset 錯誤→依 correct_offset 續傳
  else 既有檔
    E->>G: file_id（＋後端查 sharing metadata）
  end

  E->>G: request_dispatch
  G->>D: get_metadata、ACL、綁定帳號
  G->>G: 驗證閘門 fail-closed
  G->>B: 文字＋task_type＋file_id
  B->>Dot: agt_dot
  Dot->>D: 讀寫（不升權）
  Dot-->>B: 結果 file_id
  B-->>G: job_patch
  G-->>E: job_get（再驗 token）
```

---

## 四、Dropbox（官方依據＋本公司約束）

文件：[get_temporary_upload_link](https://www.dropbox.com/developers/documentation/http/documentation#files-get_temporary_upload_link)、[upload_session](https://www.dropbox.com/developers/documentation/http/documentation#files-upload_session-start)。

### 4.1 一次性上傳 URL（小檔）

| 項目 | 說明 |
|------|------|
| 簽發者 | **GAS** 用公司權杖呼叫 `get_temporary_upload_link`；`commit_info.path` **鎖在該 job_id 目錄** |
| 瀏覽器 | 只拿 **link**；POST、`Content-Type: application/octet-stream` |
| 成功回應 | JSON **`content-hash`**（官方 consumption 回應） |
| 有效期限 | 參數 `duration`：**60–14400 秒**（預設 14400） |
| 大小 | Dropbox 員工於論壇說明：與 `/files/upload` **相同上限（約 150MB）**；**超過則不要用此 API**（非正式文件數字，實作前以 sandbox 實測為準） |
| 不可假設 | 連結可斷點續傳；過期後需重新簽發 |

### 4.2 大檔（僅直傳方案）

| 方案 | 說明 |
|------|------|
| **A. 員工 Dropbox OAuth** | 瀏覽器用**該員工**權杖：`upload_session/start` → `append_v2`（帶 `cursor.offset`）→ `finish` 到 job 目錄 |
| **offset 錯誤** | 官方回 **`correct_offset`**；客戶端改從該 offset **重送 append**（合約 `resolveUploadSessionAppendOffset`） |
| **B. 桌面同步後貼 file_id** | 不上傳；後端 `files/get_metadata`＋`sharing/get_shared_link_metadata` |
| **禁止** | 檔案經 GAS／TX03／TX34 **串流中轉**；`upload_session` 用公司權杖代替員工繞權 |

### 4.3 LINE ↔ Dropbox 對照（實查＋建議）

**實查**：`員工資料`（`11_EMPLOYEE_MANAGEMENT_SPEC.md`）**無** Dropbox 帳號欄；`dropbox_api.js` 僅 **公司** `DROPBOX_REFRESH_TOKEN`。

**建議（實作期必做，否則 fail-closed）**

1. 新增對照：試算表欄 `dropbox_account_id`（或獨立表），人工／一次性 OAuth 綁定後標 `binding_verified=true`。  
2. **無對照／未核實** → **不簽發上傳**、**不派工**、**Dot 不讀寫**。  
3. 建 job 目錄後：對該員工 Dropbox 帳號設定**資料夾成員**（非全團隊）；派工前確認 `staging_acl_isolated`（合約 `validateStagingFolderIsolation`）。  
4. **獨立路徑 ≠ 獨立權限**；必須查 sharing／成員，避免其他員工讀到暫存。

### 4.4 受控連結（以 file_id 為主）

- **首選**：`file_id`（`id:…`），後端 `files/get_metadata` 確認路徑與員工可讀。  
- **分享 URL**：不可只因 `rlkey`／`/scl/fi/` 就放行；須 **`sharing/get_shared_link_metadata`**，檢查 `link_permissions`；**public／查不到 → 拒絕**（合約 `evaluateSharedLinkMetadata`）。  
- **禁止**：匿名 `dl.dropboxusercontent.com?dl=1`、擴張 ACL、匿名公開連結。

### 4.5 成果與正式檔

- Dot 產出僅寫 **`{job_id}/out/`** 暫存；回傳 **file_id** 給 GAS。  
- 併入 **案號正式資料夾**（如 `/添心設計/設計圖/{案號}/`）→ **人工核准**後另做，本通道不自動寫入。

---

## 五、權限矩陣（角色 × 動作）

進入需 **permission 有效整數 2–5 且 ≥2**；進入後 **2～5 共用同一允許清單**（無管理後門）。

| 動作 | 1 | 2 | 3 | 4 | 5 |
|------|---|---|---|---|---|
| 進入頁面 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 建工作／上傳／貼 file_id | ❌ | ✅ | ✅ | ✅ | ✅ |
| 查自己工作／結果 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 查他人 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 查找／摘要／整理／擬稿 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 敏感／外傳／刪改／部署 | ❌ | ❌ | ❌ | ❌ | ❌ |
| 瀏覽器直連 Bridge | ❌ | ❌ | ❌ | ❌ | ❌ |

---

## 六、任務資料、狀態機、治理

### 6.1 任務物件（儲存列）

```json
{
  "job_id": "gb92-…",
  "task_ref": "gb-lv2-assistant-web-20261228",
  "task_type": "doc_summarize",
  "requester_user_id": "U…",
  "dropbox_account_id": "dbmid:…",
  "instruction_text": "…",
  "input_file_ids": ["id:…"],
  "result_file_ids": [],
  "status": "queued",
  "idempotency_key": "…",
  "created_at_ms": 0,
  "updated_at_ms": 0,
  "dispatch_idempotency_key": "…",
  "audit": { "created_by": "U…", "last_actor": "bridge:agt_dot" }
}
```

**task_type**（Dot 必讀）：`doc_search_internal`｜`doc_summarize`｜`format_cleanup`｜`draft_proposal`｜`confirm_pending_data`

### 6.2 狀態機

`draft` → `awaiting_upload` → `upload_verifying` → `queued` → `processing` → `done`｜`failed`｜`needs_human`｜`timed_out`

| 狀態 | 意義 |
|------|------|
| `timed_out` | 處理逾時（逾時秒數**待確認**）；可安全重試（新 dispatch idempotency 或規則**待確認**） |
| `needs_human` | 需主管／人工確認才繼續 |

### 6.3 授權、稽核、去重（沿用現行做法）

- **授權**：LIFF strict ＋員工表（同 `employee_todo.js` 207–223）。  
- **稽核**：`meta` 鍵 `lv2_audit:{seq}`（對齊 `dispatch_audit:` 1086 行模式）。  
- **去重**：`idempotency_key` 寫 `lv2_idem:`（對齊 `dispatch_idem:`）；衝突 `IDEMPOTENCY_CONFLICT`；`WRITE_UNCLEAR` 禁止盲重送。

### 6.4 Dot 回寫

- Bridge 回調 GAS：`lv2_assistant_job_patch_from_bridge`（僅伺服器金鑰）。  
- Body 例：`{ "job_id", "status", "result_file_ids", "worker_summary_text" }`（**無二進位**）。  
- GAS 驗 job 存在、狀態合法，再更新列；員工以 `job_get` 拉結果。

---

## 七、API 草案（本期不實作）

| action | 說明 |
|--------|------|
| `lv2_assistant_job_create` | token、`idempotency_key`、`task_type`、`instruction_text` |
| `lv2_assistant_upload_prepare` | 回傳 **一次性 URL**（小檔）或 **`upload_session` 用員工 OAuth 參數**（大檔）；**無**後端串流 |
| `lv2_assistant_job_attach_input` | 登錄 **file_id**（含 sharing metadata 查核結果） |
| `lv2_assistant_job_request_dispatch` | 驗證閘門通過後代送 Bridge |
| `lv2_assistant_job_list` / `job_get` | 僅本人 |
| `lv2_assistant_job_patch_from_bridge` | Dot 狀態／結果回寫 |

**錯誤碼（補）**：`DROPBOX_BINDING_MISSING`、`DROPBOX_BINDING_UNVERIFIED`、`STAGING_NOT_ISOLATED`、`PUBLIC_LINK_FORBIDDEN`、`FILE_ID_REQUIRED`、`LINK_METADATA_REQUIRED`、`UPLOAD_SESSION_NO_OFFSET`

---

## 八、例外處理

| 狀況 | 行為 |
|------|------|
| 無 Dropbox 綁定 | 不簽發上傳、不派工 |
| 公開分享連結 | 拒絕 |
| 驗證閘失敗 | `dispatch` 次數 0 |
| 冪等 replay | 不重複派工 |
| 處理逾時 | `timed_out`＋白話訊息 |

---

## 九、儲存建議

比照 **`employee_todo`** 試算表＋**meta 冪等／稽核**（`project-console/employee_todo.js` 1082–1087 行）；新 Bridge 金鑰 `LV2_ASSISTANT_BRIDGE_KEY`。**本期 PR 不新增試算表分頁。**

---

## 十、測試

`npm run test:gb92-lv2-assistant` — 合約＋`lv2-assistant-flow-sim.mjs` 端到端假資料。

---

## 十一、待確認

1. 暫存保留天數與清理排程。  
2. `dropbox_account_id` 上線方式（試算表欄 vs OAuth 自助綁定）。  
3. 小檔 150MB 邊界實測。  
4. 處理逾時秒數與重試上限。  
5. 送 Dot 前是否需主管按鈕。

---

## 十二、變更紀錄

| 日期 | 內容 |
|------|------|
| 2026-12-28 | 多輪：架構圖、Dropbox 直傳-only、file_id／sharing 查核、任務與狀態機、員工驗收流程 |