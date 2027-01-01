#!/usr/bin/env bash
# Canonical paths: ~/Developer/AGInt is the source of truth for local AI.
# Local runtime folder is bonsai-2. Upstream GitHub remains PrismML-Eng/Bonsai-demo.
# Source from other scripts:  # shellcheck source=agint-home.sh
#                             source "$(dirname "${BASH_SOURCE[0]}")/agint-home.sh"

agint_home() {
  local raw="${AGINT_HOME:-}"
  # AGINT_HOME is the program path. Ignore boolean leftovers (HA uses AGINT_HA).
  case "$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]')" in
    "" | 0 | 1 | true | false | on | off) ;;
    *)
      printf '%s\n' "$raw"
      return
      ;;
  esac
  printf '%s\n' "$HOME/Developer/AGInt"
}

is_bonsai_2() {
  local dir="${1:-}"
  [[ -n "$dir" ]] || return 1
  [[ -f "$dir/scripts/start_llama_server.sh" || -f "$dir/scripts/start_llama_server.ps1" ]]
}

_bonsai2_leftovers() {
  local repo_root="${1:-}" dest="${2:-}"
  local home
  home="$(agint_home)"
  local dirs=(
    "$home/Bonsai-demo"
    "$HOME/Developer/Bonsai-demo"
    "$HOME/Developer/bonsai-2"
  )
  if [[ -n "$repo_root" ]]; then
    dirs+=("$repo_root/bonsai-2" "$repo_root/Bonsai-demo" "$repo_root/1/bonsai-2")
  fi
  local d
  for d in "${dirs[@]}"; do
    if [[ -n "$d" && "$d" != "$dest" ]]; then
      printf '%s\n' "$d"
    fi
  done
}

agint_bonsai2_dir() {
  local repo_root="${1:-}"
  if [[ -n "${BONSAI_DEMO_DIR:-}" ]] && is_bonsai_2 "$BONSAI_DEMO_DIR"; then
    printf '%s\n' "$BONSAI_DEMO_DIR"
    return
  fi
  local dest
  dest="$(agint_home)/bonsai-2"
  local dir
  if is_bonsai_2 "$dest"; then
    printf '%s\n' "$dest"
    return
  fi
  while IFS= read -r dir; do
    if is_bonsai_2 "$dir"; then
      printf '%s\n' "$dir"
      return
    fi
  done < <(_bonsai2_leftovers "$repo_root" "$dest")
  printf '%s\n' "$dest"
}

migrate_legacy_bonsai2_into_agint() {
  local repo_root="${1:-}"
  local home dest
  home="$(agint_home)"
  dest="$home/bonsai-2"
  mkdir -p "$home"
  if is_bonsai_2 "$dest"; then
    local leftover leftover_real dest_real
    dest_real="$(cd "$dest" && pwd)"
    while IFS= read -r leftover; do
      if is_bonsai_2 "$leftover"; then
        leftover_real="$(cd "$leftover" && pwd)"
        if [[ "$leftover_real" != "$dest_real" ]]; then
          echo "Local AI already lives at $dest" >&2
          echo "Leftover folder still at $leftover — AGInt/bonsai-2 is the source of truth." >&2
          break
        fi
      fi
    done < <(_bonsai2_leftovers "$repo_root" "$dest")
    printf '%s\n' "$dest"
    return
  fi
  local src src_real
  while IFS= read -r src; do
    if ! is_bonsai_2 "$src"; then
      continue
    fi
    src_real="$(cd "$src" && pwd)"
    if [[ "$src_real" == "$(cd "$home" && pwd)/bonsai-2" ]]; then
      continue
    fi
    echo "Moving local AI $src_real -> $dest" >&2
    mv "$src_real" "$dest"
    printf '%s\n' "$dest"
    return
  done < <(_bonsai2_leftovers "$repo_root" "$dest")
  printf '%s\n' "$dest"
}

# Back-compat aliases
is_bonsai_demo() { is_bonsai_2 "$@"; }
agint_demo_dir() { agint_bonsai2_dir "$@"; }
migrate_legacy_demo_into_agint() { migrate_legacy_bonsai2_into_agint "$@"; }
