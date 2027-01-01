#!/usr/bin/env bash
# Detached helper: wait for the current ./deploy tree to exit, then start a fresh one.
# Spawned only when the hub is NOT under ./deploy (fallback). Prefer exit code 75.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
LOG_FILE="${1:-$ROOT/logs/restart-after-settings.log}"
mkdir -p "$(dirname "$LOG_FILE")"

log() {
  echo "$(date -Iseconds)  $*" | tee -a "$LOG_FILE"
}

read_env_port() {
  local name="$1" fallback="$2"
  if [[ -f "$ROOT/.env" ]]; then
    local line
    line="$(grep -E "^${name}=" "$ROOT/.env" | tail -n1 || true)"
    if [[ -n "$line" ]]; then
      local val="${line#*=}"
      val="${val%\"}"
      val="${val#\"}"
      if [[ "$val" =~ ^[0-9]+$ ]]; then
        echo "$val"
        return
      fi
    fi
  fi
  echo "$fallback"
}

port_open() {
  local port="$1"
  if command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "$port" >/dev/null 2>&1
    return $?
  fi
  (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1
}

HUB_PORT="$(read_env_port HANDOFF_PORT 8080)"
BONSAI_PORT="$(read_env_port BONSAI_INTERNAL_PORT 18080)"

log "AGInt settings restart: waiting for hub :$HUB_PORT and Bonsai :$BONSAI_PORT to stop…"
sleep 2
for _ in $(seq 1 90); do
  if ! port_open "$HUB_PORT" && ! port_open "$BONSAI_PORT"; then
    break
  fi
  sleep 1
done

sleep 1
log "AGInt settings restart: starting ./deploy…"
nohup ./deploy >>"$LOG_FILE" 2>&1 &
log "AGInt settings restart: deploy process launched (pid $!)."
