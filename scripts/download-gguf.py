#!/usr/bin/env python3
"""Download Bonsai 2 GGUF files with huggingface_hub.

Windows: do not call the `hf` CLI. uv-installed `hf.exe` trampolines fail with
"uv trampoline failed to canonicalize script path". Invoking this file with
python.exe talks to the library directly and writes real files (no symlinks).
"""
from __future__ import annotations

import inspect
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO = "prism-ml/Ternary-Bonsai-2-27B-gguf"
PTQ_MIN = 5_000_000_000
MMPROJ_MIN = 400_000_000


def usage() -> None:
    print(
        "usage: download-gguf.py [--repo REPO] LOCAL_DIR FILE [FILE...]",
        file=sys.stderr,
    )


def min_bytes(name: str) -> int:
    upper = name.upper()
    if "MMPROJ" in upper:
        return MMPROJ_MIN
    if "PTQ" in upper or "PQ2" in upper:
        return PTQ_MIN
    return 50_000_000


def pip_install(package: str) -> None:
    print(f"Installing {package} into {sys.executable} ...", flush=True)
    cmd = [sys.executable, "-m", "pip", "install", "--upgrade", package]
    try:
        subprocess.check_call(cmd)
        return
    except (subprocess.CalledProcessError, FileNotFoundError):
        pass
    subprocess.check_call([sys.executable, "-m", "ensurepip", "--upgrade"])
    subprocess.check_call(cmd)


def load_hub_download():
    try:
        from huggingface_hub import hf_hub_download
    except ImportError:
        pip_install("huggingface_hub")
        from huggingface_hub import hf_hub_download
    return hf_hub_download


def download_one(hf_hub_download, dest: Path, name: str, repo: str) -> Path:
    kwargs = {
        "repo_id": repo,
        "filename": name,
        "local_dir": str(dest),
        "force_download": os.environ.get("AGINT_FORCE") == "1",
    }
    signature = inspect.signature(hf_hub_download)
    if "local_dir_use_symlinks" in signature.parameters:
        kwargs["local_dir_use_symlinks"] = False
    if "force_download" not in signature.parameters:
        kwargs.pop("force_download", None)
    print(f"Downloading {name}", flush=True)
    got = Path(hf_hub_download(**kwargs))
    target = dest / name
    if got.is_file() and got.resolve() != target.resolve():
        if target.is_symlink() or (target.exists() and not target.is_file()):
            target.unlink()
        if not target.is_file():
            print(f"Copying {got} -> {target}", flush=True)
            shutil.copy2(got, target)
    return target


def parse_args(argv: list[str]) -> tuple[str, Path, list[str]] | None:
    args = argv[1:]
    repo = REPO
    if args[:1] == ["--repo"] and len(args) >= 2:
        repo = args[1]
        args = args[2:]
    if len(args) < 2:
        return None
    return repo, Path(args[0]), args[1:]


def main(argv: list[str]) -> int:
    parsed = parse_args(argv)
    if parsed is None:
        usage()
        return 2
    repo, dest, names = parsed
    dest.mkdir(parents=True, exist_ok=True)
    hf_hub_download = load_hub_download()
    for name in names:
        out = download_one(hf_hub_download, dest, name, repo)
        if not out.is_file():
            print(f"download finished but {out} is missing", file=sys.stderr)
            return 1
        size = out.stat().st_size
        need = min_bytes(name)
        if size < need:
            print(
                f"{out} is {size} bytes; expected at least {need}",
                file=sys.stderr,
            )
            return 1
        print(f"Ready {out} ({size} bytes)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
