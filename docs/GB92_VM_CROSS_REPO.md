# GB-92：跨倉 GAS vm 整合測試（liff-checkin）

Canonical sandbox 在 **Backend_GAS**（PR #542 `1070cbac` 起）：

- `tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs`
- `tools/lv2-assistant-web/gb92-synth-fixtures.mjs`
- 說明原文：`Backend_GAS/docs/GB92_VM_CROSS_REPO.md`

本 repo：

| 模式 | 入口 | 說明 |
|------|------|------|
| 本機完整 vm | `test/gb92-gas-vm-sandbox.mjs` + `BACKEND_GAS_ROOT` | 自 Backend **re-export**，與 GAS 行為一致 |
| GitHub Actions | `GB92_CI_PUBLIC_FIXTURE=1` | `fixtures/gb92-public-integration-sandbox.mjs`（契約對齊、**不含** Backend 原始碼） |

## 合成身分（勿改真資料）

| 常數 | 值 |
|------|-----|
| 員工 A | `Utest00000000000000000000000001` |
| 員工 B | `Utest00000000000000000000000002` |
| 主案 | `PRJ-SYNTH-GB92` |
| 跨案路徑測試 | `PRJ-OTHER-GB92` |

## 本機（完整 vm）

```bash
cd /path/to/Backend_GAS
git checkout 1070cbac824a28ad53251d03ac995c0d018ff1b1

cd /path/to/liff-checkin
git checkout cursor/gb92-lv2-assistant-api-wire-9ab3
BACKEND_GAS_ROOT=/path/to/Backend_GAS npm run test:gb92-lv2-assistant
# 預期：57 pass / 0 fail / 0 skip

BACKEND_GAS_ROOT=/path/to/Backend_GAS npm run test:gb92-lv2-assistant:hub-browser
# 預期：4 pass（375px HUB 隔離 harness）
```

Cloud Agent：`BACKEND_GAS_ROOT=/agent/repos/Backend_GAS`。

## 本機（僅驗 CI 同款 fixture）

```bash
GB92_CI_PUBLIC_FIXTURE=1 npm run test:gb92-lv2-assistant
# 預期：57 pass / 0 skip（不讀 Backend_GAS）
```

## GitHub Actions

`.github/workflows/gb92-lv2-assistant-tests.yml`：

- **contract-unit**：只 checkout 公開 `liff-checkin`，設 `GB92_CI_PUBLIC_FIXTURE=1`（**不** checkout 私倉 `Backend_GAS`）。
- **hub-browser-isolated**：Playwright 隔離 harness（與 Backend 無關）。

對齊後端語意目標：`BACKEND_GAS_REF=1070cbac824a28ad53251d03ac995c0d018ff1b1`（本機仍用 `BACKEND_GAS_ROOT` 跑完整 vm）。