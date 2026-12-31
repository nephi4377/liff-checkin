# 2026-12-24 — 平面規劃立體系統櫃更精細

## 目的
立體預覽裡系統櫃不再幾乎都是同一高度的方塊。矮櫃、鞋櫃、高櫃／衣櫃分開高度，櫃子看得到門片與輪廓。

## 技術
- `modules/InteriorDesigned/LP_3D_furniture.js`、`LP_3D_scene.js`
- 單元測試與 `SPEC_LAYOUT_PLANNER_3D.md`、`SPEC/04_互動式室內設計規劃工具規格書.md`
- 試算表仍無高度欄；先依名稱判斷。有 `data.height` 仍優先
- 沒有部署、沒有改報價

## 驗證
- [x] `npm run test:unit`（115 passed）
- [x] LayoutPlanner 3D／2D／報價相關 Playwright（含門窗挖洞、俯視櫃體色）
- [x] 本機立體畫面放系統櫃並截圖：矮櫃、鞋櫃、高櫃、衣櫃、吊櫃高度分開，看得到門片
