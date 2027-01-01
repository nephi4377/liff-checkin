# GB-92 權限二設計助理｜內部公務網頁（第一期規格）

**任務**：`gb-lv2-assistant-web-20261228`  
**性質**：規格＋假資料測試 PR；**不合併、不部署**

---

## 給 Dot 的三點摘要

### （1）任務與排程

- **GB-92 本期**：白話 SPEC（**架構圖＋循序圖**）＋隔離合約／端到端假資料測試（`npm run test:gb92-lv2-assistant`）。
- **GB-89**：已結案。
- **下一步**：豪哥 **seq 313** 拍板後修訂；**seq 314／315** 補齊憑證邊界與第一期候選（本 PR：規格＋合成實作＋測試）。GAS／正式 Dropbox **核准後另 PR**。**完全移除員工個人 Dropbox 綁定。**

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

**能做**：查找／摘要／整理／擬稿／待確認；檔案以 **公司 Dropbox 受控案件／工作暫存** 為準；**第一期候選**僅開 **貼已授權公司 Dropbox 連結**（後端查 sharing metadata → `file_id`）；Bridge **只送文字、工作 ID、檔案參照、狀態**。後續實作 PR 才評估小檔一次性上傳 URL（仍 **不可** 把服務憑證下放瀏覽器）。  
**不能做**：對外送、改正式檔、刪除、批次覆寫、敏感資料、部署、改權限；員工 **不綁個人 Dropbox**、不觸及服務憑證。  
**授權（硬性）**：後端依 **已核實 HUB／LIFF 員工身分＋逐案授權清單**；明確拒絕匿名連結、公開分享、公司外／無法證明授權的連結；**不擴張 Dot 權限**。  
**清理政策（硬性）**：工作暫存 **保留 30 天**；到期 **僅標記待清**，**絕不動正式案件資料夾、不自動刪正式文件**（實際清理由另規則）。

**員工實際操作驗收（豪哥／助理親自走一輪）**

1. 用 LINE 開主控台 → 進「內部公務助理」→ 確認權限 1 進不去、權限 2 進得去。  
2. 建工作：填說明、選任務類型（查找／摘要／整理／擬稿）→ 拿到 `job_id`。  
3. 小檔：上傳到公司暫存區完成 → 按送出 → 狀態變「處理中」→ 完成後只看得到**自己且獲該案授權**的結果參照。  
4. 大檔：同上直傳或 **貼既有公司 Dropbox 連結**（後端查核）；無逐案授權則不能建工作／不能讀檔。  
5. 故意貼公開分享連結 → 系統拒絕。  
6. 說明寫「寄給客戶」→ 系統拒絕。  
7. 重按送出／連點：不應派工兩次（冪等）。送出後若畫面沒收到結果，再按一次仍用同一筆，不另開新工作。  
8. 換另一位員工帳號：看不到上一筆工作。  
9. 假資料合約測試全綠後，才進隔離環境 E2E；**本期 PR 不要求上正式 Dropbox**。

---

## 一、員工怎麼操作（動作流程）

目標：打開頁面就像一般聊天，寫完按一次「送出」就交出去。

| 步驟 | 人做什麼 | 畫面呈現 | 結果／下一步 |
|------|----------|----------|--------------|
| 1 進頁 | LINE 開主控台 → 內部公務助理 | 權限不到 2 進不去。進得去就看到對話串和底下輸入框 | 可開始寫 |
| 2 可選方向 | 可點「寫報價單／找資料／做摘要／整理格式／核對資料／其他」，也可不點 | 被點的鈕會亮起來；再點一次可取消 | 仍可自由打字 |
| 3 可選案件 | 小下拉可不選 | 不選時，系統會從文字對有權的案號／案名；對不到就當不指定案件 | 仍可送出 |
| 4 可選附檔 | 點迴紋針，可貼公司 Dropbox 連結 | 沒貼也可以 | 公開連結會被擋。若工作已建立但還沒派出，對話顯示「還沒送出」，可再送一次或取消 |
| 5 送出 | 按「送出」 | 按鈕立刻變「處理中…」，不能連點。自己的話在右邊，Dot 那邊顯示「處理中」 | 頁面開著會等上一次更新完成再刷；關掉就停 |
| 6 看結果 | 等畫面更新 | Dot 的文字結果出現在左邊。完成後可按「繼續問」 | 追問會另開一筆，並帶上一則內容 |
| 7 失敗 | 看說明、改字再送 | 人話說明，按鈕可再按。若剛才結果不明，畫面會說再按一次仍是同一筆 | 知道卡在哪 |
| 7b 檔案結果不明 | 再按一次送出 | 若剛才那個檔其實已經到公司資料夾，就直接接著用，不必重傳。內容對不上就停，請再選一次 | 同一筆繼續，不另開一筆 |

寫報價單只產草稿，不會對外寄出。個資、薪資、對外發訊等禁句照舊擋下。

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
  PAGE -->|"公司後端簽上傳網址：直傳"| JOBDIR
  API -->|"建暫存夾／查 metadata／sharing／逐案授權"| JOBDIR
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

  E->>G: 建立工作（登入票、案號、要做的事、說明、這次附件清單）
  G->>G: 確認員工可用；核對這次附件清單
  alt 沒有這案授權
    G-->>E: 拒絕；不準備上傳
  else 通過
    G->>D: 建這則工作的暫存夾
    G-->>E: 工作編號、上傳方式
  end

  E->>E: 依官方算法算出每檔內容指紋
  E->>G: 讀回這則工作已登錄的每一檔
  G-->>E: 逐檔來源、內容指紋、是否已登錄

  alt 本機檔還沒登錄
    G->>D: 簽發一次性上傳網址（路徑鎖在暫存）
    G-->>E: 一次性網址
    E->>G: 先核對這一檔是否已在暫存（同一張上傳準備、帶內容指紋）
    alt 暫存已有同一檔且指紋相符
      G->>D: 只查檔案資料，不下載整檔
      G-->>E: 登錄成功，不再重傳
    else 暫存還沒有這一檔
      E->>D: 直傳位元組
      alt 畫面沒收到直傳結果
        E->>G: 再核對暫存是否已有同一檔且指紋相符
        G->>D: 只查檔案資料
        G-->>E: 相符就登錄；不符就停，不覆寫
      else 直傳完成
        D-->>E: 檔案編號、內容指紋、完成
        E->>G: 請後端核對這一檔（帶內容指紋，不送檔案內容）
        G->>D: 只查檔案資料，不下載整檔
      end
    end
  else 既有公司連結
    E->>G: 公司檔案連結
    G->>D: 查分享資料 → 檔案編號
  end

  E->>G: 派出（再帶同一批附件清單）
  G->>D: 查檔案資料、路徑在暫存區、分享不可公開
  G->>G: 核對清單與已登錄檔，對不上就停
  G->>B: 文字＋要做的事＋檔案編號
  B->>Dot: 交給助理
  Dot->>D: 讀寫（不升權）
  Dot-->>B: 結果檔案編號
  B-->>G: 回寫狀態
  G-->>E: 讀回工作（再驗登入）
```

**程式對照表**

| 白話（圖上寫的） | 程式對照（開發用） |
|---|---|
| 建立工作（登入票、案號、要做的事、說明、這次附件清單） | `lv2_assistant_job_create`，帶 `url`／`urls`／`files` 清單（不含檔案內容） |
| 確認員工可用；核對這次附件清單 | 後端驗 LIFF＋員工表；同一把識別核對整批附件 |
| 沒有這案授權 | `CASE_AUTH_DENIED` |
| 建這則工作的暫存夾 | 後端用公司權杖建 `/in` |
| 工作編號、上傳方式 | 回傳 `job_id` |
| 依官方算法算出每檔內容指紋 | 前端 `dropboxContentHash`（Dropbox `content_hash`） |
| 讀回這則工作已登錄的每一檔 | `lv2_assistant_job_get` |
| 逐檔來源、內容指紋、是否已登錄 | `input_files`／`input_file_records` |
| 前後端共用同一份真實回讀契約 | `tools/lv2-assistant-web/fixtures/gb92-gas-job-readback-contract.json`（由後端實際 `job_get` 輸出產生） |
| 簽發一次性上傳網址 | `lv2_assistant_upload_prepare` |
| 重新整理後重試若檔已在暫存 | 後端準備上傳可直接找回；前端先核對原始指紋，相符就當已附上，不要求上傳網址 |
| 先核對這一檔是否已在暫存 | `lv2_assistant_file_upload`，帶同一張 `ticket_id` 與 `content_hash`；可不帶檔案編號，後端改查暫存目標路徑 |
| 直傳位元組 | 瀏覽器 POST 官方上傳網址 |
| 畫面沒收到直傳結果 | 直傳逾時、斷線、失敗或目標已有檔。前端再走同一張上傳準備的核對，不重簽後盲目重傳 |
| 請後端核對這一檔 | `lv2_assistant_file_upload`，帶 `ticket_id`、`content_hash` |
| 只查檔案資料，不下載整檔 | 後端 `files/get_metadata` 的 `content_hash` |
| 公司檔案連結 | `lv2_assistant_job_attach_input` |
| 派出（再帶同一批附件清單） | `lv2_assistant_job_request_dispatch` |
| 核對清單與已登錄檔，對不上就停 | 後端整批附件清單比對 |
| 讀回工作（再驗登入） | `lv2_assistant_job_get` |

---

## 四、Dropbox（官方依據＋本公司約束）

文件：[get_temporary_upload_link](https://www.dropbox.com/developers/documentation/http/documentation#files-get_temporary_upload_link)、[upload_session](https://www.dropbox.com/developers/documentation/http/documentation#files-upload_session-start)。

### 4.1 一次性上傳 URL（小檔）

| 項目 | 說明 |
|------|------|
| 簽發者 | **GAS** 用公司權杖呼叫 `get_temporary_upload_link`；`commit_info.path` **鎖在該 job_id 目錄** |
| 瀏覽器 | 只拿 **link**；POST、`Content-Type: application/octet-stream` |
| 成功回應 | JSON **`content_hash`**（官方直傳完成回應） |
| 前端先算 | 員工頁依 Dropbox 官方算法算出 `content_hash`，放進這次附件清單。算法：每 4 MiB 一塊做 SHA-256，把各塊結果串起來再做一次 SHA-256，輸出小寫十六進位。空檔沒有分塊，結果等於對空內容做一次 SHA-256 |
| 後端核對 | 後端只查 Dropbox 檔案資料裡的 `content_hash`，與清單／確認請求帶來的指紋比對。缺指紋或不符就不登錄。後端不再把整檔分段下載回來重算 |
| 有效期限 | 參數 `duration`：**60–14400 秒**（預設 14400）；本公司簽發 **600 秒** |
| 大小 | 單檔上限 **3 MB**。超過時畫面寫「這個檔案太大，請改貼 Dropbox 連結」。最多 5 項。大檔直傳入口關閉 |
| 上傳位置 | 只接受官方直傳主機 `content.dropboxapi.com` 或 `content.dropbox.com`，且路徑必須是 `/apitul/` 開頭。其他主機、其他路徑、非 https 一律拒絕 |
| 轉址 | 直傳請求禁止跟隨轉址。對方若要把檔案轉到別處，這次上傳失敗 |
| 短效網址 | 只在這一次上傳使用。不寫進草稿、送出紀錄、瀏覽器儲存，也不寫進日誌或錯誤說明 |
| 不可假設 | 連結可斷點續傳；過期後需重新簽發 |
| 直傳結果不明 | 檔案可能已經進暫存。再送時先用同一張上傳準備核對目標檔。目標檔內容指紋與這次準備相同就登錄，不再重傳。指紋不同就停，不覆寫、不登錄。不可重簽網址後不管目標檔已存在又再傳一次 |

### 4.2 大檔與既有連結（公司權杖 only）

| 方案 | 說明 |
|------|------|
| **第一期候選（seq 314）** | **僅 B：貼已授權公司 Dropbox 連結**；後端查 metadata → `file_id`；**不開**瀏覽器直傳／`upload_session`（合約 `assertPhase1AttachmentPolicy`） |
| **B. 貼既有公司 Dropbox 連結** | 不上傳；後端 `sharing/get_shared_link_metadata` → `file_id`；須在逐案授權範圍內 |
| **A. 公司 upload_session（後續 PR）** | **GAS** 用公司權杖：`upload_session/start` → 瀏覽器 `append_v2` → `finish`；**瀏覽器仍不可持有服務權杖** |
| **offset 錯誤** | 官方回 **`correct_offset`**（合約 `resolveUploadSessionAppendOffset`） |
| **禁止** | 員工個人 Dropbox OAuth／綁定；檔案經 GAS／TX03／TX34 **串流中轉**；寫入正式案號資料夾 |

### 4.2a 瀏覽器憑證邊界（seq 314，硬性）

| 項目 | 規定 |
|------|------|
| **絕對禁止** | 瀏覽器保存公司 Dropbox **服務憑證**（`access_token`／`refresh_token`／app secret／team token 等）；合約 `scanBrowserStorageForForbiddenCredentials` |
| **允許** | 僅後端簽發的 **一次性上傳 URL** 或 **upload_session 參數**（後續 PR；**不含**長期權杖本體） |
| **溝通橋** | 僅文字、工作 ID、檔案參照、狀態；**無檔體、無服務憑證** |
| **第一期候選頁** | `modules/lv2-assistant/index.html` 只走連結登錄；不寫入 `localStorage` 權杖 |

### 4.3 登入與逐案授權（拍板）

- **登入**：員工 **只走現有公司 HUB（LIFF）**；不信網址參數冒充身分。  
- **正式案權來源（2026-12-31 可用修正）**：`lv2_permission_ge_2_active_cases` — 權限 ≥2 可選進行中案件（有案號、未結案）。頁面用 `lv2_assistant_case_list`，不再只看主控台「專案負責人」。
- **上傳／連結權限**：僅 **獲該案授權** 之本人可建工作、登錄連結、派工、讀暫存參照；跨員工、匿名、公開分享一律拒。  
- **授權**：後端維護 **員工 × 案號** 授權清單（**本期 PR 不新增試算表分頁**）；無授權 → **不建工作、不簽上傳、不派工、不提供檔案參照**。  
- **附件**：可不附檔送出。若附檔，路徑須含本案案號，且在工作暫存或 `/添心設計/`、`/添心內部/` 公司案件資料夾。公開連結與他案路徑拒絕。
- **Dot**：僅能在員工已授權案件範圍內讀寫暫存；**不得升權**、不得觸及服務憑證。

### 4.4 受控連結（以 file_id 為主）

- **首選**：`file_id`（`id:…`），後端 `files/get_metadata` 確認路徑與員工可讀。  
- **分享 URL**：不可只因 `rlkey`／`/scl/fi/` 就放行；須 **`sharing/get_shared_link_metadata`**，檢查 `link_permissions`；**public／查不到 → 拒絕**（合約 `evaluateSharedLinkMetadata`）。  
- **禁止**：匿名 `dl.dropboxusercontent.com?dl=1`、擴張 ACL、匿名公開連結。

### 4.5 成果、暫存保留與正式檔

- Dot 產出僅寫 **`{job_id}/out/`** 工作暫存；回傳 **file_id** 給 GAS。  
- **暫存保留 30 天**；到期 **`pending_cleanup` 標記 only**（合約 `evaluateStagingRetentionMarkOnly`）；**不刪、不改正式案夾內文件**。  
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
  "project_id": "PRJ-…",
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

### 6.3 授權、稽核、去重、撤銷、逾時（seq 314）

- **授權**：LIFF strict ＋員工表（同 `employee_todo.js` 207–223）＋逐案清單。  
- **稽核事件**（任務列 `audit.events`／`meta` `lv2_audit:{seq}`）：至少包含 `job_created`、`input_link_attached`、`dispatch_started`、`job_revoked`、`processing_timed_out`（合約 `recordAuditEvent`）。  
- **去重**：`idempotency_key` → `lv2_idem:`／`dispatch:` 前綴；衝突 `IDEMPOTENCY_CONFLICT`；相同 key 回放不重複派工（`evaluateIdempotencySubmit`）。  
- **撤銷**：本人可撤銷未完成工作 → `status=revoked`；已撤銷 **不可再派工**（`evaluateJobRevocation`／`JOB_REVOKED`）。  
- **處理逾時**：`processing` 超過 **24 小時**（`JOB_PROCESSING_TIMEOUT_MS_DEFAULT`）→ `timed_out`；**不刪暫存、不動正式案夾**。逾時後 Dot 仍可回寫 `done`。

### 6.4 Dot 回寫

- Dot 用溝通橋工具 `lv2_assistant_job_patch`（MCP 與 `POST /api/v1/lv2_assistant_job_patch`），僅 `agt_dot`。Worker 用既有橋接金鑰轉給 GAS `lv2_assistant_job_patch_from_bridge`。
- Body 例：`{ "job_id", "status", "result_file_ids", "worker_summary_text" }`（**無二進位**）。可寫狀態：`processing`、`done`、`failed`、`needs_human`。
- 員工頁直接顯示 `worker_summary_text`，不必靠 Dropbox。

---

## 七、第一期候選實作（本 PR）

| 元件 | 路徑 |
|------|------|
| 合約／閘門 | `tools/lv2-assistant-web/lv2-assistant-contract.mjs` |
| 合成流程 | `tools/lv2-assistant-web/lv2-assistant-flow-sim.mjs` |
| 頁面控制器 | `tools/lv2-assistant-web/lv2-assistant-page-controller.mjs` |
| HUB 頁 | `modules/lv2-assistant/index.html`（`#/lv2-assistant`，權限 ≥2） |
| 測試 | `npm run test:gb92-lv2-assistant` |

本機合成驗收：主控台進入或 `modules/lv2-assistant/index.html?gb92_sim=1&uid=U_A&permission=2`。

## 八、API 草案（GAS 實作 PR）

| action | 說明 |
|--------|------|
| `lv2_assistant_job_create` | token、`idempotency_key`、`task_type`、`instruction_text`。有附檔時同時帶整批附件清單：`url`／`urls`，以及每檔檔名、大小、類型、`content_hash`（可另帶 `content_sha256`）。不送檔案內容 |
| `lv2_assistant_upload_prepare` | 回傳一次性上傳網址與 `ticket_id`；須帶 `job_id`、檔名、大小、`content_hash`（可另帶 `content_sha256`）；**無**公司金鑰、**無**後端串流。若暫存已有同一檔且原始指紋相符，改回已找回、不給上傳網址。找回時仍須核對工作、檔案與原始清單指紋，不符就拒絕 |
| `lv2_assistant_file_upload` | 本機檔直傳後用 `ticket_id` 請後端重核；帶 `content_hash`；不送檔案內容。直傳結果不明或重試時，用同一張準備再核對；可不帶檔案編號，後端查暫存目標路徑。目標檔指紋相符就登錄，不符就拒絕 |
| `lv2_assistant_job_get` / 工作回讀 | 除了 `input_file_ids`，回傳完整已登錄附件清單 `input_files` 與 `input_file_records`。每筆至少含檔案編號、來源（本機直傳或公司連結）、內容指紋 `content_hash`、大小、狀態（是否已核實登錄）。前端重送時用這份清單逐檔比對，只補傳缺的，不整批重傳。前後端測試共用同一份真實回讀契約檔 `tools/lv2-assistant-web/fixtures/gb92-gas-job-readback-contract.json`，內容由後端實際 `job_get` 輸出產生。公開 sandbox 可以繼續跑整合，但不能再當唯一契約。測試用這份檔核對逐檔來源、檔案編號、狀態 |
| `lv2_assistant_job_attach_input` | 登錄 **file_id**（含 sharing metadata 查核結果） |
| `lv2_assistant_job_request_dispatch` | 驗證閘門通過後代送 Bridge。有附檔時再帶與建立工作相同的整批附件清單；不可另外塞建立時沒有的檔案編號，否則後端會當成內容不同而停 |
| `lv2_assistant_job_list` / `job_get` | 僅本人 |
| `lv2_assistant_job_patch_from_bridge` | Dot 狀態／結果回寫 |

**錯誤碼（補）**：`CASE_AUTH_DENIED`、`PERSONAL_DROPBOX_BINDING_REMOVED`、`FORMAL_FOLDER_WRITE_FORBIDDEN`、`STAGING_PATH_INVALID`、`STAGING_NOT_ISOLATED`、`PUBLIC_LINK_FORBIDDEN`、`FILE_ID_REQUIRED`、`LINK_METADATA_REQUIRED`、`UPLOAD_SESSION_NO_OFFSET`、`PHASE1_DIRECT_UPLOAD_DISABLED`、`BROWSER_SERVICE_CREDENTIAL_FORBIDDEN`、`JOB_REVOKED`、`JOB_ALREADY_DONE`

---

## 九、例外處理

| 狀況 | 行為 |
|------|------|
| 無逐案授權 | 不簽發上傳、不派工、不提供檔案參照 |
| 公開分享連結 | 拒絕 |
| 驗證閘失敗 | `dispatch` 次數 0 |
| 冪等 replay | 不重複派工 |
| 處理逾時 | `timed_out`＋白話訊息 |
| 直傳結果不明 | 先核對暫存是否已有同一檔。相符就當這檔已附上；不符就停。畫面只說人話，可再試 |
| 重新整理後重試 | 再向後端要上傳準備。若後端已找回同一檔，即使沒有上傳網址，也先核對原始指紋；相符就繼續，不符就停 |

---

## 十、儲存建議

比照 **`employee_todo`** 試算表＋**meta 冪等／稽核**（`project-console/employee_todo.js` 1082–1087 行）；新 Bridge 金鑰 `LV2_ASSISTANT_BRIDGE_KEY`。**本期 PR 不新增試算表分頁。**

---

## 十一、測試

`npm run test:gb92-lv2-assistant` — 合約＋`lv2-assistant-flow-sim.mjs` 端到端假資料。

---

## 十二、待確認

1. ~~暫存保留天數~~ → **已拍板 30 天、僅標記待清**。  
2. 小檔 150MB 邊界實測。  
3. ~~處理逾時秒數~~ → **已定 24 小時**；逾時後仍可回寫完成。重試上限仍待確認。
4. 送 Dot 前是否需主管按鈕。  
5. ~~逐案授權清單~~ → **權限 ≥2 可選進行中案件**。

---

## 十三、變更紀錄

| 日期 | 內容 |
|------|------|
| 2026-12-28 | 多輪：架構圖、Dropbox 直傳-only、file_id／sharing 查核、任務與狀態機、員工驗收流程 |
| 2026-12-28 23:57 | 豪哥 seq 313：移除員工個人 Dropbox；公司暫存＋HUB 登入＋逐案授權；暫存 30 天僅標記；橋不傳檔體；合成假資料驗收測試 |
| 2026-12-29 | 豪哥 seq 314／315：憑證邊界、案權來源、稽核／撤銷／逾時／去重；第一期候選頁＋控制器＋擴充測試 |
| 2026-12-31 | 可用修正：不附檔可送出、案件清單、頁面顯示文字結果、24 小時逾時、Dot 回寫工具 |
| 2026-12-31 | 送出前須 await 讀回工作，已登錄附件不可當成無檔派工 |
| 2026-12-31 | 聊天改版：一次送出、快捷方向、案件選填、對話串、繼續問 |
| 2026-12-31 | 送出結果不明時沿用同一把識別，重試前先核對既有工作 |
| 2026-12-31 | 聊天頁改成人話、可多檔附檔、輸入加高、重新整理還原草稿 |
| 2026-12-31 | 送出與待送重試會帶上尚未加入的連結；本機檔重整後先核對原送出，缺檔要再選，不另開一筆 |
| 2026-12-31 | 對話泡泡在窄螢幕整句換行，不橫向溢位 |
| 2026-12-31 | 取消每檔 3 MB；本機檔改直傳，單檔上限 150 MB |
| 2027-01-01 | 重送本機檔改逐檔比對已登錄紀錄，不可只看已附檔筆數。直傳網址鎖官方主機與路徑，禁止轉址，短效網址不留存不外送 |
| 2027-01-01 | 建立工作與派出都帶整批附件清單。前端依 Dropbox 官方算法算出內容指紋放進清單。重送只補傳還沒登錄的檔。單檔仍 150 MB、最多 5 項 |
| 2027-01-01 | 前後端共用同一份真實工作回讀契約檔，由後端實際讀回輸出產生。測試用它核對逐檔來源、檔案編號與狀態。公開 sandbox 可繼續跑，但不能再當唯一契約 |
| 2027-01-01 | 直傳結果不明或重試時，先用同一張上傳準備核對暫存目標檔。指紋相符就登錄，不再盲目重傳。指紋被改過就不登錄 |
| 2027-01-01 | 關閉本機大檔直傳入口。不附檔、貼公司連結、3 MB 以內小檔仍可送出。超過 3 MB 顯示「這個檔案太大，請改貼 Dropbox 連結」 |

---

## 十四、實作備註（聊天改版）

- 新 action：`lv2_assistant_job_submit`（建立 → 可選附檔 → 派工）。舊的建立／派工仍保留。
- 未指定案件：`project_id=unspecified`、案名「未指定案件」；派工仍帶 `case_auth_verified`，並加可選 `case_unspecified`／`parent_job_id`。
- 快捷「寫報價單」→ `draft_proposal`，說明加上只產草稿。
- 追問另建新工作，說明帶上一則需求與結果。
- 頁面開著約 4 秒更新一次；隱藏或關頁即停。
- 同一次送出在逾時或斷線時，頁面保留原識別；再送前先向後端核對既有工作。改了內容才算新的一筆。
- 員工頁只顯示人話。方向與案件收在「需要時再選」。可一次附多個檔或連結，最多 5 個。
- 本機大檔直傳入口關閉。員工頁不再向後端要一次性上傳網址。不附檔、貼公司連結仍可送出。3 MB 以內小檔仍可附上。超過 3 MB 顯示「這個檔案太大，請改貼 Dropbox 連結」。
- 重送時不可用「已附檔筆數」跳過本機檔。每一個本機檔都要對上：同一則工作、來源是本機直傳、內容指紋相同、而且後端已真正登錄。已貼上的公司連結不算本機檔。只成功一部分時，只跳過已對上的檔，其餘繼續傳。後端若還沒回傳逐檔清單，前端不得假裝已附上。後端同一檔重送不重複登錄，由後端另線處理；前端依上述清單對齊。
- 有本機檔時，建立工作與派出都要帶同一批附件清單。清單含公司連結，以及每檔檔名、大小、Dropbox 官方內容指紋。不把檔案內容交給後端。
- 前端依 Dropbox 官方算法算出 `content_hash` 放進清單。後端用檔案資料核對這枚指紋，不再下載整檔。
- 前後端測試共用 `tools/lv2-assistant-web/fixtures/gb92-gas-job-readback-contract.json`。這份檔由後端實際讀回工作輸出產生，用來核對每一檔的來源、檔案編號與是否已登錄。公開 sandbox 可以繼續跑，但不能取代這份契約。
- 前後端測試共用 `tools/lv2-assistant-web/fixtures/gb92-gas-upload-recover-contract.json`。這份檔由後端實際準備上傳找回輸出產生：成功找回時沒有上傳網址、沒有準備編號。前端先核對工作、檔案與原始清單指紋，相符才當已附上。
- 一次性上傳網址只接受官方直傳主機與 `/apitul/` 路徑。禁止跟隨轉址。短效網址不寫入草稿、送出紀錄、瀏覽器儲存或日誌。
- 直傳逾時、斷線、失敗，或目標位置已有檔時，前端用同一張上傳準備再請後端核對。可不帶檔案編號。目標檔指紋與這次準備相同就當已附上，不再重簽後盲目重傳。指紋不同就停，不登錄。
- 輸入框桌機約 4 到 5 行，會跟著內容變高。重新整理會還原尚未送出的文字與連結。
- 輸入框裡還沒按「加入」的公司連結，按送出或待送重試時會一併帶上；若已滿 5 個則擋下並說明。
- 附本機檔送出後若結果不明又重新整理，先用原送出識別核對既有工作。檔案回不來時要求再選一次，不當成新的一筆。重選檔案要比對內容摘要，不能只看檔名、大小或筆數。完全沒重選、內容完全相同、附件部分不同，三種要分開處理；部分不同不可回放舊結果。
- 對話泡泡在窄螢幕整句換行，不橫向溢位。