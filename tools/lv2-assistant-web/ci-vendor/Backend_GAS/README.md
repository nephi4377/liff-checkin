# CI vendor snapshot（Backend_GAS GB-92 vm）

來源：`nephi4377/Backend_GAS` @ `1070cbac824a28ad53251d03ac995c0d018ff1b1`（PR #542 sandbox 匯出）。

GitHub Actions 對 **private** `Backend_GAS` 無 `GITHUB_TOKEN` 讀取權時，workflow 改設  
`BACKEND_GAS_ROOT=$GITHUB_WORKSPACE/tools/lv2-assistant-web/ci-vendor/Backend_GAS`，使 GAS vm 整合 **0 skip**。

本機／Cloud Agent 仍應優先使用 sibling 真實 Backend checkout。更新方式：從對齊的 Backend 分支覆製  
`tools/lv2-assistant-web/gb92-*.mjs` 與 `project-console/lv2_assistant*.js`、`employee_todo.js`。