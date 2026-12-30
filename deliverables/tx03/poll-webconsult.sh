#!/usr/bin/env bash
# TX03: poll tanxin-consult-intake pending rows and push via hub_send.py
set -euo pipefail

ENV_FILE="${WEBCONSULT_ENV:-/etc/tanxin/webconsult-poller.env}"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
fi

: "${WORKER_BASE_URL:?WORKER_BASE_URL required}"
: "${INTERNAL_API_TOKEN:?INTERNAL_API_TOKEN required}"
: "${HUB_SEND_PY:?HUB_SEND_PY required — path to hub_send.py on TX03}"

HUB_ACCOUNT="${HUB_ACCOUNT:-main}"
SIGNATURE='（官網自動通知）'
LIMIT="${POLL_LIMIT:-15}"

pending_json="$(curl -fsS \
  -H "Authorization: Bearer ${INTERNAL_API_TOKEN}" \
  "${WORKER_BASE_URL%/}/internal/pending?limit=${LIMIT}")"

mapfile -t ids < <(python3 - <<'PY' "$pending_json"
import json, sys
data = json.loads(sys.argv[1])
for row in data.get("pending") or []:
    cid = row.get("consultation_id")
    if cid:
        print(cid)
PY
)

if [[ ${#ids[@]} -eq 0 ]]; then
  exit 0
fi

for cid in "${ids[@]}"; do
  detail_json="$(curl -fsS \
    -H "Authorization: Bearer ${INTERNAL_API_TOKEN}" \
    "${WORKER_BASE_URL%/}/internal/pending?limit=50")"

  text="$(python3 - <<'PY' "$detail_json" "$cid" "$SIGNATURE"
import json, sys
data = json.loads(sys.argv[1])
cid = sys.argv[2]
sig = sys.argv[3]
row = next((r for r in (data.get("pending") or []) if r.get("consultation_id") == cid), None)
if not row:
    print("")
    sys.exit(0)
p = row.get("payload") or {}
name = p.get("name", "")
ct = p.get("contact_type", "")
cv = p.get("contact_value", "")
region = p.get("region") or p.get("region_note") or ""
budget = p.get("budget_tier") or ""
lines = [
    f"【官網新諮詢】{cid}",
    f"稱呼：{name}",
    f"聯絡：{ct} {cv}",
]
if region:
    lines.append(f"區域：{region}")
if budget:
    lines.append(f"預算區間：{budget}")
lines.append(sig)
print("\n".join(lines))
PY
)"

  if [[ -z "$text" ]]; then
    continue
  fi

  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    echo "[dry-run] would send intent=webconsult:${cid}"
    echo "$text"
    continue
  fi

  python3 "$HUB_SEND_PY" --account "$HUB_ACCOUNT" --intent "webconsult:${cid}" --text "$text"

  curl -fsS -X POST \
    -H "Authorization: Bearer ${INTERNAL_API_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "{\"consultation_id\":\"${cid}\"}" \
    "${WORKER_BASE_URL%/}/internal/ack" >/dev/null
done