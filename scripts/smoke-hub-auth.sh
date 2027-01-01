#!/usr/bin/env bash
# Authenticated hub smoke: claim owner (loopback) → chat → expect handoff headers.
# For VISION item 5 on the GPU machine after stock ./deploy.
set -euo pipefail

HOST="${HANDOFF_HOST:-127.0.0.1}"
PORT="${HANDOFF_PORT:-8080}"
SCHEME="${AGINT_SMOKE_SCHEME:-http}"
PROMPT="${1:-Classify only. Is this billing or technical? Invoice double-charged.}"

python3 - "$HOST" "$PORT" "$SCHEME" "$PROMPT" <<'PY'
import json, ssl, sys, urllib.request

host, port, scheme, prompt = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
ctx = ssl._create_unverified_context() if scheme == "https" else None
base = f"{scheme}://{host}:{port}"

def call(path, body=None, token=None, method=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=60, context=ctx) as resp:
        return json.load(resp), dict(resp.headers)

status, _ = call("/handoff/devices/status")
token = None
if not status.get("ownerClaimed"):
    claimed, _ = call("/handoff/devices/claim-owner", {"label": "E2E owner"}, method="POST")
    token = claimed.get("token")
    print("claimed owner")
else:
    print("owner already claimed — using loopback trust")

route, _ = call(
    "/handoff/route",
    {"prompt": prompt, "messages": [{"role": "user", "content": prompt}]},
    token=token,
    method="POST",
)
assert "task" in route, route
print("route task=", route.get("task"), "handler=", route.get("handler"), "mode=", route.get("classifierMode"))

chat, hdrs = call(
    "/v1/chat/completions",
    {
        "model": "bonsai",
        "messages": [{"role": "user", "content": "Reply with the single word ready."}],
        "thinking_budget_tokens": 0,
        "stream": False,
    },
    token=token,
    method="POST",
)
assert "choices" in chat, chat
handoff = chat.get("handoff") or {}
mode = hdrs.get("x-kernel-mode") or hdrs.get("X-Kernel-Mode") or handoff.get("classifierMode")
task = hdrs.get("x-kernel-task") or hdrs.get("X-Kernel-Task") or handoff.get("task")
print("chat mode=", mode, "task=", task)
assert mode or handoff, "expected handoff header or body"
print("ok")
PY
