#!/usr/bin/env bash
# Wire remotes so GitHub is the canonical remote (origin + pushDefault).
# Cursor Origin becomes optional remote `origin-cursor` only.
# Safe to run from ./setup on any machine / cloud agent.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

GITHUB_HTTPS="${AGINT_GITHUB_URL:-https://github.com/Springerstine/AGInt.git}"
GITHUB_SSH="${AGINT_GITHUB_SSH_URL:-git@github.com:Springerstine/AGInt.git}"
CURSOR_URL="${AGINT_ORIGIN_URL:-https://origin.cursor.com/git/springerstine/AGInt.git}"

# Prefer SSH when a deploy key or agent is available (cloud agents often have one).
if [[ -n "${AGINT_GITHUB_URL:-}" ]]; then
  GITHUB_URL="$AGINT_GITHUB_URL"
elif [[ -f "${HOME}/.ssh/agint_github_ed25519" ]] || [[ -n "${SSH_AUTH_SOCK:-}" ]]; then
  GITHUB_URL="$GITHUB_SSH"
else
  GITHUB_URL="$GITHUB_HTTPS"
fi

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "Not a git checkout at $ROOT — skip remotes."
  exit 0
fi

ensure_remote() {
  local name="$1"
  local url="$2"
  if git remote get-url "$name" >/dev/null 2>&1; then
    local cur
    cur="$(git remote get-url "$name")"
    case "$name" in
      github|origin)
        case "$cur" in
          *github.com*Springerstine/AGInt*|*github.com*springerstine/AGInt*) return 0 ;;
        esac
        ;;
      origin-cursor)
        case "$cur" in
          *origin.cursor.com*springerstine/AGInt*) return 0 ;;
        esac
        ;;
    esac
    git remote set-url "$name" "$url" 2>/dev/null || true
  else
    git remote add "$name" "$url"
  fi
}

# Preserve whatever Cursor URL we currently have before rewriting origin.
existing_origin="$(git remote get-url origin 2>/dev/null || true)"
case "$existing_origin" in
  *origin.cursor.com*)
    ensure_remote origin-cursor "$existing_origin"
    ;;
  *)
    ensure_remote origin-cursor "$CURSOR_URL"
    ;;
esac

# Canonical remotes: origin and github both point at GitHub.
ensure_remote github "$GITHUB_URL"
ensure_remote origin "$GITHUB_URL"

# Prefer pushing the current branch to GitHub for plain `git push`.
git config --local --unset-all remote.pushDefault 2>/dev/null || true
git config --local remote.pushDefault github 2>/dev/null || true
# Also make origin track GitHub so `git push -u origin HEAD` is correct.
git config --local --unset-all branch."$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)".remote 2>/dev/null || true

echo "Git remotes configured (GitHub is canonical; Origin is origin-cursor only):"
git remote -v
echo "Default push remote: $(git config --local --get remote.pushDefault 2>/dev/null || echo '(unset)')"
