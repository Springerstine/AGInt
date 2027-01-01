#!/usr/bin/env bash
# Deprecated name. decision kernel replaced the Qwen local-classifier GGUF.
exec "$(dirname "${BASH_SOURCE[0]}")/start-kernel.sh" "$@"
