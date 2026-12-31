# FB 短影音工作室 — 規格書

最後對照程式：2027-01-01（Asia/Taipei）

> **現行狀態**：已隨 FB 發文工作室淘汰（2026-12-26）。  
> **歸檔掛載**：`tools/沒在用的/fb-post-studio/` 精靈**第 5 步**（可跳過）。不是第 6 步。  
> **詳見**：[`21_FB_POST_STUDIO_SPEC.md`](21_FB_POST_STUDIO_SPEC.md)  
> **本機工作流**：`TanxinTools/short-video-workflow/`（不在這兩個倉庫）  
> 已知問題不寫成正確行為。本輪沒有改程式、沒有部署。

---

## 一句話

實拍影片不進瀏覽器：舊頁只列檔名與路徑並下載工單，本機助手讀已同步影片、產生試看。照片仍可在瀏覽器合成直式短影音。原網址已淘汰；歸檔第 5 步仍打得開。

---

## 流程（白話）

```mermaid
flowchart TB
  Open["打開歸檔頁第 5 步，或沒有圖也直接進來"] --> Pick["勾選案場影片檔名，或貼本機完整路徑"]
  Pick --> Order["下載一張小型工單"]
  Order --> Queue["把工單放進固定收單資料夾"]
  Queue --> Helper["本機助手讀原影片"]
  Helper --> Result{"處理結果"}
  Result -->|成功| Done["到原影片旁拿試看檔"]
  Result -->|失敗| Fix["看工單原因，修正後重送"]
  Open -.-> Photo["若來源是照片，可留在網頁合成"]
```

實拍工單四態：等待 → 處理中 → 完成／失敗。照片合成顯示載入引擎、拼片、編碼、完成。MP4 失敗會改出 WebM。

### 程式對照表

| 白話（圖上寫的） | 程式對照（開發用） |
|------------------|-------------------|
| 打開歸檔頁第 5 步 | 歸檔 `index.html` `data-step="5"`；`canEnterStep(5)` 不擋 |
| 勾選案場影片檔名 | `list_project_completion_media`，`media_type=video`、`include_preview=false`；只存檔名與路徑 |
| 貼本機完整路徑 | `#input-local-video` 只顯示檔名；`#local-video-paths` 收完整路徑；不讀影片內容 |
| 下載一張小型工單 | `makeWorkOrder()`、`handleDownloadWorkOrder()`；處理中停用按鈕 |
| 把工單放進固定收單資料夾 | 本機 `TanxinTools/short-video-workflow/queue/` |
| 本機助手讀原影片 | `Watch-Queue.ps1` 再呼叫 `New-ShortPreview.ps1` |
| 成功拿試看檔 | 工單完成後到原影片旁 `短影音試看/` |
| 失敗後修正重送 | 工單失敗並寫原因 |
| 照片留在網頁合成 | `getReelSourcePhotos()` → `reel.js`；至少 2 張 |

---

## 工單格式

```json
{
  "schema_version": 1,
  "job_id": "fb-reel-20260725150000-ab12",
  "case_id": "734",
  "videos": [
    {
      "filename": "xxx.mov",
      "source_type": "dropbox_relative",
      "path": "添心設計/設計圖/734 案場/1160722完工照/xxx.mov"
    }
  ],
  "segs": "0.8:5.2,16:6",
  "created_at": "2026-07-25T07:00:00.000Z",
  "status": "pending"
}
```

`segs` 可空；助手會先取開頭一段。一張工單可有多支影片。前端不驗證 Dropbox 路徑是否真的存在。

---

## 限制

| 項目 | 值／說明 |
|------|----------|
| 實拍影片傳輸 | 歸檔頁不經取檔代理、不預覽、不下載整支影片 |
| 後端取檔 | 接口仍接受影片；這不是歸檔頁的產品流程 |
| 本機來源 | 瀏覽器不能取得完整路徑，要自己貼 |
| 原檔安全 | 助手只讀，不搬移、不改名、不覆寫 |
| 照片合成 | 至少 2 張、上限跟圖庫相同；合成引擎仍從網路上現成倉庫下載 |
| 草稿 | 文案草稿不保存已選影片清單；重新整理要重選 |

---

## 風險與等待

- 列影片跟列照片同一支清單接口，沒有逾時。
- 照片合成第一次要下載引擎，網路慢會乾等；失敗才改 WebM。
- 本機助手不在雲端倉庫，這輪無法對過收單腳本是否仍與工單欄位一致。標**不明**。

---

## 已知問題／風險

1. 原網址已淘汰，歸檔第 5 步仍公開打得開。
2. 後端取檔仍接受影片。歸檔頁自己有擋，直接打接口沒有這道產品限制。
3. 重新整理後，已選實拍清單不會回來。
4. 本機路徑檢查偏 Windows 磁碟寫法；其他寫法可能被拒。
5. 合成與列清單沒有逾時。

---

## 檔案

| 路徑 | 用途 |
|------|------|
| `tools/沒在用的/fb-post-studio/reel.js` | 照片合成、引擎下載、失敗改 WebM |
| `tools/沒在用的/fb-post-studio/config.js` | 尺寸、曲庫、合成參數 |
| `tools/沒在用的/fb-post-studio/index.html` | 第 5 步畫面 |
| `tools/沒在用的/fb-post-studio/studio.js` | 只記影片路徑、下載工單 |
| `tools/fb-post-studio/index.html` | 已淘汰說明頁，沒有第 5 步 |
| `TanxinTools/short-video-workflow/` | 本機收單與試看（不在本倉庫） |
