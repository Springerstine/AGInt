#!/usr/bin/env bash
# One-shot generation against the AGInt hub / llama-server (thinking off).
# With hub auth on, loopback is trusted; otherwise pass AGINT_SESSION_TOKEN or claim owner.
set -euo pipefail

HOST="${BONSAI_HOST:-127.0.0.1}"
PORT="${PORT:-${HANDOFF_PORT:-8080}}"
PROMPT="${1:-Reply with the single word ready.}"
SCHEME="${AGINT_SMOKE_SCHEME:-http}"

python3 - "$HOST" "$PORT" "$PROMPT" "$SCHEME" <<'PY'
import json, os, ssl, sys, urllib.error, urllib.request

host, port, prompt, scheme = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
ctx = ssl._create_unverified_context() if scheme == "https" else None
base = f"{scheme}://{host}:{port}"

def open_json(path, body=None, headers=None, method=None):
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(f"{base}{path}", data=data, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=120, context=ctx) as resp:
        return json.load(resp), resp.headers

token = os.environ.get("AGINT_SESSION_TOKEN", "").strip()
if not token and host in ("127.0.0.1", "localhost", "::1"):
    try:
        status, _ = open_json("/handoff/devices/status")
        if not status.get("ownerClaimed"):
            claimed, _ = open_json(
                "/handoff/devices/claim-owner",
                {"label": "Smoke owner"},
                method="POST",
            )
            token = (claimed.get("token") or "").strip()
    except Exception as err:
        print(f"[smoke] claim-owner skipped: {err}", file=sys.stderr)

body = {
    "model": "bonsai",
    "messages": [{"role": "user", "content": prompt}],
    "temperature": 1.0,
    "top_p": 0.95,
    "top_k": 20,
    "thinking_budget_tokens": 0,
}
headers = {}
if token:
    headers["Authorization"] = f"Bearer {token}"
try:
    data, hdrs = open_json("/v1/chat/completions", body, headers, method="POST")
except urllib.error.HTTPError as err:
    detail = err.read().decode("utf-8", "replace")[:500]
    raise SystemExit(f"smoke-chat HTTP {err.code}: {detail}") from err

msg = data["choices"][0]["message"]
print(msg.get("content") or "")
mode = hdrs.get("x-kernel-mode") or hdrs.get("x-classifier-mode")
if mode:
    print(f"[handoff] mode={mode} task={hdrs.get('x-kernel-task') or hdrs.get('x-classifier-task')}", file=sys.stderr)
timings = data.get("timings")
if timings:
    print(
        f"\n[timings] prompt={timings.get('prompt_n')} gen={timings.get('predicted_n')} "
        f"tok/s={timings.get('predicted_per_second')}",
        file=sys.stderr,
    )
PY
