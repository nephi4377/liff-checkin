# LayoutPlanner 3D 檢視 — 設計說明（FLOORPLAN-3D-1）

> 最後對照程式：2026-12-24（Asia/Taipei）  
> 人怎麼走、備份與報價見 `SPEC/04_互動式室內設計規劃工具規格書.md`。本檔只寫立體怎麼對應平面。  
> 正式畫面沒有「儲存 3D 圖片」與預設視角；那些控制只在測試預覽網址出現。

## 工具位置與 2D 資料結構

- **頁面**：`modules/InteriorDesigned/LP_LayoutPlanner.html`
- **主程式**：`LP_LayoutPlanner.js`（狀態：`placedCabinets`、`drawnAreas` 等）
- **匯出 JSON**（`saveLayout` / ZIP）：`version`、`placedCabinets`、`drawnAreas`、`placedAnnotations`、`workspaceSize`（邊長 cm，畫布 1px = 1cm）、`layerVisibility` 等

### `placedCabinets[]`（平面家具／櫃體／部分牆片元件）

| 欄位 | 說明 |
|------|------|
| `id` | 唯一 id |
| `data` | 來自 Google Sheet：`name`、`group`、`width`／`depth`（cm）、`img`、`adjustable`、`isWall` 等 |
| `x`, `y` | 左上角座標（cm，與畫布 px 同尺度） |
| `rotation` | 度數，繞元件中心 |
| `currentW`, `currentH` | 目前寬、深（cm；2D 的「高」為平面深度） |
| `mirrored`, `opacity`, `note`, `addons`… | 報價／顯示用，3D MVP 不讀 |

### `drawnAreas[]`（使用者繪製區域）

| `type` | 說明 |
|--------|------|
| `wall` | `points[]`（內圈多邊形）、`thickness`（cm）、`pathData`（SVG 雙迴圈） |
| `floor` / `ceiling` | `points[]`、`areaInPing`、`linkedComponent`…；3D 後續階段再鋪面 |
| 門窗 | 多為 Sheet 元件拖入 `placedCabinets`，非獨立牆洞模型 |

座標：原點在畫布左上；**X 向右、Y 向下**（與 SVG 一致）。

---

## 3D 技術選型

| 項目 | 決策 |
|------|------|
| 函式庫 | **Three.js r170** + **three-bvh-csg**（牆體開洞），靜態檔在 `modules/InteriorDesigned/vendor/`；`LP_LayoutPlanner.html` 以 **importmap** 解析 `three`／`three-mesh-bvh` |
| 控制 | **OrbitControls**（鳥瞰）：左鍵旋轉、右鍵平移、滾輪縮放 |
| 室內漫遊 | **已上線**（`LP_3D_walk.js`）：眼高 **160cm**；WASD／方向鍵移動；按住左鍵轉向；手機左半拖移動、右半轉向；工具列「鳥瞰」一鍵回到環繞 |
| 與 2D 隔離 | 全螢幕 overlay `#lp-3d-overlay`，`body.lp-3d-mode` 時停用 2D 畫布指標事件；關閉 3D 後完全恢復 |

---

## 2D → 3D 對應與預設高度（cm）

| 物件 | 3D 軸 | 預設 |
|------|--------|------|
| 平面 X | Three `X` | `x - workspaceSize/2`（工作區置中） |
| 平面 Y | Three `Z` | `y - workspaceSize/2` |
| 高度 | Three `Y` | 向上為正 |
| 繪製牆 `drawnAreas.wall` | 內圈 + 外擴 `thickness` 形成環狀，**向上拉伸** | **牆高 280**（約 9 尺 2） |
| 櫃體 `placedCabinets` | 系統櫃：踢腳、側板、門片、把手；不再只是一整塊方塊 | 見下方「系統櫃高度」。若資料已有 `height` 則優先 |
| 門（`classifyPlacedCabinet3DKind` → `door`） | 平面矩形拉高 | **門高 210**；`group` 為「門窗工程／門片」且名稱含「門」；**名稱含「櫃」一律當櫃體**（如開門高衣櫃） |
| 窗（→ `window`） | 平面矩形拉高，**窗台離地** | **窗台 90 + 窗高 120**；名稱含「窗／落地窗」等；**名稱含「櫃」不當窗**（如窗邊櫃） |
| 牆片元件 `data.isWall` | 同櫃體盒子 | **高 280、色偏灰** |
| 地板 | 薄板 | **`drawnAreas.floor` 或牆內圈 fallback**（`FLOOR_THICKNESS_CM`）；仍保留 GridHelper |

### 系統櫃高度（cm，試算表目前沒有高度欄）

名稱決定櫃種與立體高度。平面寬深、報價、2D 編輯都不改。

| 名稱例子 | 立體看起來 | 預設高度 | 離地 |
|----------|------------|----------|------|
| 電器櫃、矮櫃、其他一般櫃 | 落地矮櫃，門片＋把手 | **90** | 0 |
| 半腰鞋櫃 | 比矮櫃高一點，兩排門片 | **110** | 0 |
| 高鞋櫃 | 高鞋櫃，三排門片 | **180** | 0 |
| 高櫃、衣櫃 | 接近牆高，上下門片 | **240** | 0 |
| 吊櫃 | 掛在牆上，不落地 | **70** | **145** |

電視櫃、廚具仍用原本家具高度與造型。門窗挖洞規則不變。

分類：`classifyPlacedCabinet3DKind`（自動）與 `resolvePlacedCabinet3DKind`（含元件 `model3dKind` 手動覆寫）。**門／窗**在 3D 會以 **CSG 差集**從牆環 mesh 挖洞（`openingCutsWall` 判斷中心是否在牆帶內）。

**FLOORPLAN-3D-2**：2D 每次 `saveState`／`loadState`（含 undo）後，若已開 3D 則 **200ms debounce 自動 `rebuild`**。

旋轉：櫃體繞 Y 軸 `-rotation°`；中心為 `(x + currentW/2, y + currentH/2)`。

---

## 操作方式（現行程式）

- 底部列 **「3D 檢視」** ↔ **「2D 平面」**。連點由開啟中的旗標擋住。
- 進入時依當下佈局建模型；離開不修改平面資料。
- **鳥瞰**：左鍵旋轉、右鍵平移、滾輪縮放。另有俯視／斜角，但正式畫面把這幾顆與「儲存圖片」藏起來。
- **室內走動已上線**：眼高約 160cm；WASD／方向鍵移動；按住左鍵轉向；手機左半拖移動、右半轉向（若這頁沒被「請改用電腦」擋下）。工具列「鳥瞰」回到環繞。
- 平面每次記一筆復原點後，若立體還開著，約 **0.2 秒**後重建。
- 地板／天花薄板、櫃體標籤（櫃體大約超過 12 個就不標名字）、門窗從牆挖洞：已做。
- 系統櫃立體：依名稱分開高度，並畫出門片、踢腳、把手與輪廓。
- **分類圖層尚未同步**：`getData` 不傳隱藏狀態，關掉的群組在立體裡仍看得到。
- 第一次打開失敗會通知人。之後重建若丟出錯誤，只 `console.warn`，且重建函式會先拿掉舊模型。

**仍待做**

- 弧門、多段牆的更細開洞
- 分類圖層與立體一起藏
- 櫃體高度改讀試算表欄位（目前元件表沒有高度欄，先依名稱判斷）
- 正式畫面的立體截圖（目前僅預覽網址）

---

## 效能與風險

- **預期規模**：住宅平面通常 &lt; 200 櫃體、&lt; 20 牆區；Extrude + Box **&lt; 500 mesh** 可即時 Orbit
- **風險**：整面 `ExtrudeGeometry` 牆環在極複雜多邊形可能三角化較慢；超大 `workspaceSize` 時相機 far 需調大
- **CSG**：極複雜牆形或大量開洞時 rebuild 可能較慢；失敗時 console 警告
- **不重現客戶資料**：示範僅用文件內假資料範例，不自動上傳真實佈局

---

## 分階段計畫

| 階段 | 內容 | 驗收 |
|------|------|------|
| **1** | 設計文件、3D 切換、牆環 + 門／窗 CSG、Orbit | 2D 不變；可旋轉縮放 |
| **2（已上線）** | 地板／天花薄板、類別造型與色、櫃體標籤、室內行走、平面改動後約 0.2 秒重建 | 見 `LP_3DViewer.js`。分類圖層仍未同步。重建失敗只留主控台警告 |
| **3** | 櫃體高度來自試算表、正式畫面的立體截圖、分類跟著藏 | 與平面元件資料一致。2026-12-24 已先依名稱分開系統櫃高度與門片外觀；試算表仍無高度欄 |
| **4** | 大案場的效能上限與簡化 | 很多櫃體時仍走得順。室內走動本身已上線，不再算這階段 |

---

## 假資料範例（測試用，無個資）

```json
{
  "version": "2.0",
  "workspaceSize": 2000,
  "placedCabinets": [
    {
      "id": "cab-demo-1",
      "x": 400,
      "y": 600,
      "rotation": 0,
      "currentW": 120,
      "currentH": 60,
      "data": { "name": "範例矮櫃", "group": "系統櫃", "width": 120, "depth": 60 }
    },
    {
      "id": "door-demo-1",
      "x": 500,
      "y": 300,
      "rotation": 0,
      "currentW": 90,
      "currentH": 15,
      "data": { "name": "房門", "group": "門窗工程", "width": 90, "depth": 15 }
    },
    {
      "id": "win-demo-1",
      "x": 700,
      "y": 300,
      "rotation": 0,
      "currentW": 150,
      "currentH": 15,
      "data": { "name": "落地窗", "group": "門窗工程", "width": 150, "depth": 15 }
    }
  ],
  "drawnAreas": [
    {
      "id": "area-demo-wall",
      "type": "wall",
      "thickness": 15,
      "points": [
        { "x": 300, "y": 300 },
        { "x": 900, "y": 300 },
        { "x": 900, "y": 800 },
        { "x": 300, "y": 800 }
      ]
    }
  ]
}
```

實作檔：`LP_3D_scene.js`（純函式）、`LP_3DViewer.js`（Three 場景）、`LP_3D_snapshot.js`（預設鳥瞰角度與 PNG 匯出）。

### 3D 儲存圖片（客戶展示）

- 工具列 **儲存圖片**（僅 `?lpPreview=1` 顯示，正式版待核准）：以離屏 `WebGLRenderTarget` 單次渲染後下載 PNG；匯出最長邊 ≤ 3072、總像素 ≤ 8MP（常態不啟用 `preserveDrawingBuffer`）。
- **俯視／正面斜角／角落斜角**：切回鳥瞰模式並套用預設相機；不影響 2D 與室內行走既有行為。
- 測試預覽（不覆蓋正式版）：
  - **房間鳥瞰**（牆／門窗／地板／櫃體）：`LP_LayoutPlanner_3d_room_preview.html`（`lp3d=orbit`）
  - **室內漫遊**：`LP_LayoutPlanner_3d_walk_preview.html`（`lp3d=walk`）
  - 等價 query：`lpPreview=1` + `e2e/fixtures/lp-3d-spec-demo.json` + `lp3d=orbit|walk`
