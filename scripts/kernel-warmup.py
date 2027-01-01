#!/usr/bin/env python3
"""Download decision kernel weights into the Hugging Face cache and prove import works."""
from __future__ import annotations

import os
import sys

os.environ.setdefault("USE_TF", "0")
os.environ.setdefault("CUDA_VISIBLE_DEVICES", "-1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
# Windows without symlink support copies HF cache files — fine; silence the warning.
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")


def main() -> int:
    repo = os.environ.get("KERNEL_REPO", "convaiinnovations/laya")
    print(f"Warming decision kernel checkpoint {repo} on CPU…", flush=True)
    import laya

    agent = laya.load(repo)
    result = agent.predict(
        {"last_user_message": "Classify only. Is this a warmup?"},
        {
            "ok": {
                "type": "noul",
                "instructions": "Is this a harmless setup probe?",
            }
        },
    )
    answers = result.get("answers") if isinstance(result, dict) else None
    if not answers:
        print("warmup: decision kernel returned no answers", file=sys.stderr)
        return 1
    print("decision kernel warmup ok.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
