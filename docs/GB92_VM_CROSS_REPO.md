# GB-92：跨倉 GAS vm 整合測試（liff-checkin）

Canonical sandbox 在 **Backend_GAS**（PR #542 `1070cbac` 起）：

- `tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs`
- `tools/lv2-assistant-web/gb92-synth-fixtures.mjs`
- 說明原文：`Backend_GAS/docs/GB92_VM_CROSS_REPO.md`

本 repo 的 `tools/lv2-assistant-web/test/gb92-gas-vm-sandbox.mjs` 僅 **re-export**，請設 `BACKEND_GAS_ROOT` 指到已 checkout 的 Backend。

## 合成身分（勿改真資料）

| 常數 | 值 |
|------|-----|
| 員工 A | `Utest00000000000000000000000001` |
| 員工 B | `Utest00000000000000000000000002` |
| 主案 | `PRJ-SYNTH-GB92` |
| 跨案路徑測試 | `PRJ-OTHER-GB92` |

## 本機

```bash
cd /path/to/Backend_GAS
git checkout cursor/gb92-lv2-assistant-backend-5292   # 或含 1070cbac 的 ref

cd /path/to/liff-checkin
git checkout cursor/gb92-lv2-assistant-api-wire-9ab3
BACKEND_GAS_ROOT=/path/to/Backend_GAS npm run test:gb92-lv2-assistant
# 預期：57 pass / 0 fail / 0 skip

BACKEND_GAS_ROOT=/path/to/Backend_GAS npm run test:gb92-lv2-assistant:hub-browser
# 預期：3 pass（375px HUB 隔離 harness）
```

Cloud Agent：`BACKEND_GAS_ROOT=/agent/repos/Backend_GAS`。

## GitHub Actions

見 `.github/workflows/gb92-lv2-assistant-tests.yml`：先嘗試 checkout `Backend_GAS`；若 private repo 權限不足，自動改用 repo 內  
`tools/lv2-assistant-web/ci-vendor/Backend_GAS`（快照 @ `1070cbac`），仍 **0 skip**。