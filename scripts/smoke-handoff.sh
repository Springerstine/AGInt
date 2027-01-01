#!/usr/bin/env bash
# Classify a prompt through the AGInt hub (default :8080; :8443/443 with TLS).
# Loopback is trusted under hub auth; pass AGINT_SESSION_TOKEN for remote hosts.
set -euo pipefail

HOST="${HANDOFF_HOST:-127.0.0.1}"
PORT="${HANDOFF_PORT:-8080}"
PROMPT="${1:-Classify only. Is this billing or technical? My invoice double-charged yesterday.}"
PATH_SUFFIX="${2:-/handoff/route}"
SCHEME="${AGINT_SMOKE_SCHEME:-http}"

python3 - "$HOST" "$PORT" "$PROMPT" "$PATH_SUFFIX" "$SCHEME" <<'PY'
import json, os, ssl, sys, urllib.error, urllib.request

host, port, prompt, path, scheme = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
ctx = ssl._create_unverified_context() if scheme == "https" else None
base = f"{scheme}://{host}:{port}"

def open_json(req_path, body=None, headers=None, method=None):
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(f"{base}{req_path}", data=data, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=30, context=ctx) as resp:
        return json.load(resp)

token = os.environ.get("AGINT_SESSION_TOKEN", "").strip()
if not token and host in ("127.0.0.1", "localhost", "::1"):
    try:
        status = open_json("/handoff/devices/status")
        if not status.get("ownerClaimed"):
            claimed = open_json(
                "/handoff/devices/claim-owner",
                {"label": "Smoke owner"},
                method="POST",
            )
            token = (claimed.get("token") or "").strip()
    except Exception as err:
        print(f"[smoke] claim-owner skipped: {err}", file=sys.stderr)

headers = {}
if token:
    headers["Authorization"] = f"Bearer {token}"
try:
    data = open_json(
        path,
        {"prompt": prompt, "messages": [{"role": "user", "content": prompt}]},
        headers,
        method="POST",
    )
except urllib.error.HTTPError as err:
    detail = err.read().decode("utf-8", "replace")[:500]
    raise SystemExit(f"smoke-handoff HTTP {err.code}: {detail}") from err

if "task" in data:
    print("task     ", data.get("task"))
    print("handler  ", data.get("handler"))
    print("thinking ", data.get("thinkingBudget"))
    print("kernel     ", data.get("model"), data.get("classifierMode"))
    print("reason   ", data.get("reason"))
else:
    print(json.dumps(data, indent=2)[:2000])
PY
