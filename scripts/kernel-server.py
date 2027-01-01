#!/usr/bin/env python3
"""decision kernel System 1 sidecar. CPU only. Listens on :18081 by default.

hosted classifier has no public weights. decision kernel (Apache 2.0, convaiinnovations/laya)
is the on-machine classifier: typed choice / score / noul, no text generation.
AGInt remains the orchestrator. Bonsai --agent remains the generation harness.
"""
from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

os.environ.setdefault("USE_TF", "0")
os.environ.setdefault("CUDA_VISIBLE_DEVICES", "-1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
# Windows without symlink support copies HF cache files — fine; silence the warning.
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

HOST = os.environ.get("KERNEL_HOST") or os.environ.get("LOCAL_CLASSIFIER_HOST") or "127.0.0.1"
PORT = int(os.environ.get("KERNEL_PORT") or os.environ.get("LOCAL_CLASSIFIER_PORT") or "18081")
REPO = os.environ.get("KERNEL_REPO", "convaiinnovations/laya")
DEVICE = os.environ.get("KERNEL_DEVICE", "cpu")
SUBFOLDER = os.environ.get("KERNEL_SUBFOLDER", "").strip() or None

AGENT = None
MODEL_ID = REPO if not SUBFOLDER else f"{REPO}/{SUBFOLDER}"


def load_agent() -> Any:
    import laya

    kwargs: dict[str, Any] = {}
    if SUBFOLDER:
        kwargs["subfolder"] = SUBFOLDER
    print(f"Loading decision kernel {MODEL_ID} on {DEVICE} (CPU so Bonsai keeps the GPU)…", flush=True)
    agent = laya.load(REPO, **kwargs)
    if DEVICE:
        try:
            agent.to(DEVICE)
        except Exception:
            cfg = getattr(agent, "cfg", None)
            if isinstance(cfg, dict):
                cfg["device"] = DEVICE
    print("decision kernel ready.", flush=True)
    return agent


def kernel_questions(raw: dict) -> dict:
    out: dict[str, Any] = {}
    for key, q in raw.items():
        if not isinstance(q, dict):
            continue
        item: dict[str, Any] = {
            "type": q.get("type", "choice"),
            "instructions": q.get("instructions", key),
        }
        if "criteria" in q:
            item["criteria"] = q["criteria"]
        out[key] = item
    return out


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args: Any) -> None:
        return

    def _read(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def _send(self, code: int, body: dict[str, Any] | str) -> None:
        if isinstance(body, str):
            raw = body.encode()
            ctype = "text/plain; charset=utf-8"
        else:
            raw = json.dumps(body).encode()
            ctype = "application/json; charset=utf-8"
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path in ("/health", "/"):
            self._send(
                200,
                {
                    "ok": AGENT is not None,
                    "model": MODEL_ID,
                    "device": DEVICE,
                    "engine": "kernel",
                },
            )
            return
        self._send(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path not in ("/classify", "/predict", "/v1/systemone"):
            self._send(404, {"error": "not found"})
            return
        if AGENT is None:
            self._send(503, {"error": "decision kernel is not loaded"})
            return
        try:
            payload = json.loads(self._read().decode() or "{}")
        except json.JSONDecodeError:
            self._send(400, {"error": "invalid JSON"})
            return
        state = payload.get("state")
        if state is None:
            state = payload.get("last_user_message") or ""
        questions = kernel_questions(payload.get("questions") or {})
        if not questions:
            self._send(400, {"error": "questions required"})
            return
        try:
            result = AGENT.predict(state, questions)
        except Exception as exc:  # noqa: BLE001
            self._send(500, {"error": str(exc)})
            return
        answers = result.get("answers") if isinstance(result, dict) else result
        model = MODEL_ID
        if isinstance(result, dict):
            routing = result.get("routing") or {}
            if isinstance(routing, dict) and routing.get("repo"):
                model = str(routing.get("repo"))
            elif result.get("model"):
                model = str(result["model"])
        self._send(200, {"answers": answers, "model": model, "engine": "kernel"})


def selftest() -> int:
    qs = kernel_questions(
        {
            "task": {
                "type": "choice",
                "instructions": "Pick a handler.",
                "criteria": {"chat": "write", "code": "source"},
            },
            "needs_generation": {"type": "noul", "instructions": "Need prose?"},
        }
    )
    if qs["task"]["type"] != "choice" or "chat" not in qs["task"]["criteria"]:
        print("question rewrite failed", file=sys.stderr)
        return 1
    print("kernel-server selftest: question rewrite ok (model not loaded)")
    return 0


def main() -> int:
    global AGENT
    if "--selftest" in sys.argv:
        return selftest()
    AGENT = load_agent()
    print(f"decision kernel System 1 on http://{HOST}:{PORT} ({DEVICE}, {MODEL_ID})", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
