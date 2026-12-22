# 員工待辦（Mantle UI → Sheet）

此目錄為正式 Mantle 晨霧白板 UI（與 `/employee-todo/` 同源 bundle `index-B0wpJKiW.js`），資料改走 Google Sheet。

| 項目 | 說明 |
|------|------|
| UI | 完整 Mantle：四色分區、釘選、提醒、案號、派工／工務說明、工務名單與網址、左滑刪除／置頂 |
| 資料 | `sheet-bridge.js` 攔截 `mantledb.sh`，改打 project-console `todo_*`；**不寫回 Mantle** |
| LIFF | `2007974938-U374uwei`（Endpoint：本路徑）；清單須 **`todo_list` 成功** 才顯示 |
| 外開瀏覽器 | **不**自動 `liff.login`；頂部綠鈕「用 LINE 登入同步試算表」手動登入（redirectUri＝Endpoint＋`?role=`） |
| LINE 內 | 未登入可自動 `liff.login`；取消後仍靠綠鈕重試 |
| 工務自建 | `?role=ende`／`ayong` 可「＋ 新增工作」；來源＝`工務自建`（派自）；確認後鎖定，點「編輯」才改（僅自建） |
| 派工 | 任務卡只讀顯示「工務說明」；誰派的／限期等亦需點「編輯」才改。編輯中可從標題移到下拉或派工說明，不會立刻收合 |
| 預覽 | `?preview=1`／`?demo=1` **僅 localhost**，示範資料不打 GAS |
| 未登入 | 清單空白＋綠鈕請用 LINE 登入；**不**再顯示 751 補土等舊示範單 |
| 完成旗標 | 試算表 `TRUE`／`FALSE` 字串也算完成；勾選後應進「已完成」 |
| 模擬登入 | `?mockSheet=1` **僅 localhost**，假真單可勾完成，不打正式試算表 |
| 登入取消 | 綠鈕 **fromUser** 會清一次性旗標再 `liff.login`，不會被卡住 |
| 換包標記 | **`et-build=20261222sync`**；改 bridge 後跑 `ET_BUILD=20261222sync npm run build:pwa --prefix employee-todo-src` |

正式舊站 `/employee-todo/` 仍為 Mantle 只讀回滾；勿對 Mantle POST。
