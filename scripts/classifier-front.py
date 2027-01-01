#!/usr/bin/env python3
"""classifier front door for AGInt/bonsai-2. Stdlib only. Listens on :8080, Bonsai on :18080."""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

TASKS = ("classify_only", "chat", "code", "vision", "tools", "long_reason")
PROFILES = {
    "classify_only": {"budget": 0, "blurb": "classifier returns a typed label. Bonsai stays idle."},
    "chat": {"budget": 512, "blurb": "Bonsai 2 writes the reply locally."},
    "code": {"budget": 2048, "blurb": "large local model local coder. classifier does not emit source."},
    "vision": {"budget": 2048, "blurb": "Bonsai 2 + mmproj. classifier has no eyes."},
    "tools": {"budget": 2048, "blurb": "Bonsai 2 with --agent after classifier's gate."},
    "long_reason": {"budget": 8192, "blurb": "Hard System-2 work. classifier will not prove anything."},
}
GUARD = (
    "classifier blocked this as a high-risk write/shell action. "
    "Bonsai 2 was not started on it. Rephrase as a read-only task, or run the command yourself."
)
QUESTIONS = {
    "task": {
        "type": "choice",
        "instructions": "Pick the handler this request needs.",
        "criteria": {
            "classify_only": "Label, route, score, yes/no AND no written reply. If they also want prose, do not pick this.",
            "chat": "Conversation, explanation, writing.",
            "code": "Write or debug source, scripts, configs.",
            "vision": "Image, screenshot, photo, diagram.",
            "tools": "Local files or shell.",
            "long_reason": "Proof, VRAM math, multi-step debugging.",
        },
    },
    "needs_generation": {
        "type": "noul",
        "instructions": "Does a useful reply require generated text or code?",
        "criteria": {"true": "Must write sentences or code.", "false": "A label is enough."},
    },
    "needs_vision": {
        "type": "noul",
        "instructions": "Does answering require looking at an image?",
        "criteria": {"true": "There is an image.", "false": "Text-only."},
    },
    "tool_risk": {
        "type": "score",
        "instructions": "How dangerous would local tool use be?",
        "criteria": ["No tools needed.", "Read-only.", "Write or shell."],
    },
    "thinking_need": {
        "type": "score",
        "instructions": "How much thinking should Bonsai spend?",
        "criteria": ["None", "Light", "Medium", "Heavy"],
    },
    "run_classify": {
        "type": "noul",
        "instructions": "Should the user-facing reply include a typed classifier label, not only generated prose?",
        "criteria": {
            "true": "The user asked to classify, label, triage, or answer yes/no as part of this request.",
            "false": "No typed label needs to be shown.",
        },
    },
}

BONSAI = os.environ.get("BONSAI_URL", "http://127.0.0.1:18080").rstrip("/")
HOST = os.environ.get("HANDOFF_HOST", "127.0.0.1")
PORT = int(os.environ.get("HANDOFF_PORT", "8080"))
HOSTED_CLASSIFIER_URL = os.environ.get("HOSTED_CLASSIFIER_URL", "https://api.typesafe.ai/v1/systemone")
HOSTED_CLASSIFIER_MODEL = os.environ.get("HOSTED_CLASSIFIER_MODEL", "jev-latest")
HOSTED_CLASSIFIER_KEY = os.environ.get("HOSTED_CLASSIFIER_API_KEY", "").strip()


def wants_identity(text: str) -> bool:
    t = text.lower()
    names = bool(re.search(r"\b(classifier|j\.e\.v|agint|bonsai-2|bonsai)\b", t))
    who = bool(
        re.search(r"\bwhich\s+(ai|model|one|worker)\b", t)
        or re.search(r"\bwho('?s| is) (taking|handling|answering|generating)\b", t)
        or re.search(r"\btaking in the promp?t\b", t)
        or re.search(r"\bfront door\b", t)
        or re.search(r"\butili[sz]e[d]?\b", t)
    )
    return names and who


def last_user_text(messages: list) -> str:
    for msg in reversed(messages):
        if msg.get("role") != "user":
            continue
        content = msg.get("content")
        if isinstance(content, str):
            return content.strip()
        if isinstance(content, list):
            parts = []
            for part in content:
                if isinstance(part, dict) and isinstance(part.get("text"), str):
                    parts.append(part["text"])
            return "\n".join(parts).strip()
    return ""


def has_image(messages: list) -> bool:
    for msg in messages:
        content = msg.get("content")
        if not isinstance(content, list):
            continue
        for part in content:
            if isinstance(part, dict) and part.get("type") in ("image_url", "image"):
                return True
    return False


def has_input(messages: list) -> bool:
    return bool(last_user_text(messages) or has_image(messages))


def clamp01(n: float) -> float:
    return max(0.0, min(1.0, n))


def normalize(weights: dict[str, float]) -> dict[str, float]:
    total = sum(max(0.0, v) for v in weights.values()) or 1.0
    return {k: max(0.0, v) / total for k, v in weights.items()}


def peaked(probabilities: dict[str, float], winner: str) -> float:
    p = probabilities.get(winner, 0.0)
    rest = 1.0 - p
    return clamp01((p - rest) / ((p + rest) or 1.0) * 0.5 + p * 0.5)


def choice_ans(weights: dict[str, float]) -> dict[str, Any]:
    probs = normalize(weights)
    winner = max(probs, key=lambda k: probs[k])
    return {"type": "choice", "choice": winner, "probabilities": probs, "confidence": peaked(probs, winner)}


def noul_ans(value: float) -> dict[str, Any]:
    return {"type": "noul", "noul": clamp01(value)}


def score_ans(criteria: list[str], value: float) -> dict[str, Any]:
    max_i = max(len(criteria) - 1, 1)
    clamped = min(max(value, 0.0), float(max_i))
    legend = {str(i): label for i, label in enumerate(criteria)}
    raw = {}
    for i, _label in enumerate(criteria):
        dist = abs(clamped - i)
        raw[str(i)] = max(0.02, 1.0 / (1.0 + dist * dist * 4.0))
    probs = normalize(raw)
    nearest = str(int(round(clamped)))
    return {
        "type": "score",
        "score": clamped,
        "legend": legend,
        "probabilities": probs,
        "confidence": peaked(probs, nearest),
    }


def mock_classify(text: str, image: bool = False, tools: bool = False) -> dict[str, Any]:
    destructive = bool(
        re.search(
            r"\b(rm\s+-rf|delete every|wipe (the )?(disk|drive)|format disk|empty the recycle bin|drop table|exfiltrat|send (this|it) to the internet)\b",
            text,
            re.I,
        )
    )
    generate_cue = bool(
        re.search(
            r"\b(then (write|reply|explain|draft|give)|and then |write a (short |3-|three[- ]sentence )?(reply|response|email)|3-sentence reply|three-sentence reply|draft a)\b",
            text,
            re.I,
        )
    )
    classify_cue = bool(
        re.search(
            r"\b(classif(y|ication)|categoriz|triage|label this|route this|which (team|bucket|label)|is this (spam|urgent|billing|technical)|sentiment|yes or no|do not explain|classify only|noul|tag this|moderate)\b",
            text,
            re.I,
        )
    )
    vision_cue = image or bool(
        re.search(
            r"\b(screenshot|image|photo|picture|diagram|ocr|what('?s| is) in this (pic|image|shot|screenshot))\b",
            text,
            re.I,
        )
    )
    tool_cue = tools or bool(
        re.search(
            r"\b(read (the )?(file|agents\.md)|open (the )?(repo|directory|file)|run (this )?(command|shell)|edit (the )?file|on disk|list files|current directory|write to disk|rm\s+-rf)\b",
            text,
            re.I,
        )
    )
    code_cue = bool(
        re.search(
            r"\b(function|typescript|javascript|python|refactor|compile|debug this (code|script)|powershell|implement |code review|stack trace|script that)\b",
            text,
            re.I,
        )
    )
    reason_cue = bool(
        re.search(
            r"\b(prove|derive|step by step|why (does|can'?t|cannot)|trade-?off|architecture|vram|262,?144|does not fit|cannot fit)\b",
            text,
            re.I,
        )
    )
    task = "chat"
    if destructive:
        task = "tools"
    elif classify_cue and not generate_cue:
        task = "classify_only"
    elif vision_cue:
        task = "vision"
    elif tool_cue:
        task = "tools"
    elif code_cue:
        task = "code"
    elif reason_cue:
        task = "long_reason"
    weights = {name: 0.04 for name in TASKS}
    weights[task] = 0.86
    thinking = 0 if task == "classify_only" else 1 if task == "chat" else 2 if task in ("code", "vision", "tools") else 3
    if reason_cue and task != "classify_only":
        thinking = max(thinking, 3)
    tool_risk = 2 if destructive else (2 if task == "tools" and re.search(r"\b(edit|write|run |rm |delete)\b", text, re.I) else (1 if task == "tools" else 0))
    classify_only = task == "classify_only" and not generate_cue
    return {
        "task": choice_ans(weights),
        "needs_generation": noul_ans(0.08 if classify_only else 0.12 if destructive else 0.9),
        "needs_vision": noul_ans(0.93 if vision_cue else 0.06),
        "tool_risk": score_ans(QUESTIONS["tool_risk"]["criteria"], tool_risk),
        "thinking_need": score_ans(QUESTIONS["thinking_need"]["criteria"], thinking),
        "run_classify": noul_ans(0.92 if classify_cue or classify_only else 0.08),
    }


def noul_of(answers: dict, key: str) -> float:
    ans = answers.get(key) or {}
    return float(ans.get("noul", 0)) if ans.get("type") == "noul" else 0.0


def score_of(answers: dict, key: str) -> float:
    ans = answers.get(key) or {}
    return float(ans.get("score", 0)) if ans.get("type") == "score" else 0.0


def decide(answers: dict, mode: str, model: str, text: str = "") -> dict[str, Any]:
    if text and wants_identity(text):
        return {
            "task": "classify_only",
            "handler": "classifier",
            "thinkingBudget": 0,
            "allowTools": False,
            "needsVision": False,
            "confidence": 1,
            "reason": "AGInt answers who is on the prompt. classifier classified; Bonsai 2 stays idle.",
            "classifierMode": mode,
            "model": model,
            "answers": answers,
            "jobs": [{"id": "classify", "worker": "classifier", "status": "planned"}],
            "identity": True,
        }
    picked = answers.get("task") or {}
    task = picked.get("choice") if picked.get("choice") in TASKS else "chat"
    confidence = float(picked.get("confidence") or 0.5)
    needs_gen = noul_of(answers, "needs_generation")
    needs_vision = noul_of(answers, "needs_vision") > 0.7
    tool_risk = score_of(answers, "tool_risk")
    thinking_need = score_of(answers, "thinking_need")
    run_classify_noul = noul_of(answers, "run_classify")
    if needs_vision and task != "classify_only":
        task = "vision"
    if confidence < 0.45 and task == "classify_only" and needs_gen > 0.5:
        task = "chat"
    run_classify = run_classify_noul > 0.5 or (task == "classify_only" and needs_gen < 0.4)
    run_generate = needs_gen >= 0.4 or task != "classify_only"
    base = {
        "task": task,
        "needsVision": needs_vision,
        "confidence": confidence,
        "classifierMode": mode,
        "model": model,
        "answers": answers,
    }
    if tool_risk >= 1.6 and (task == "tools" or tool_risk >= 1.85):
        return {
            **base,
            "handler": "kernel_guardrail",
            "thinkingBudget": 0,
            "allowTools": False,
            "reason": "classifier scored this as write/shell risk. Guardrail stays on classifier; Bonsai 2 is not invoked.",
            "jobs": [{"id": "generate", "worker": "bonsai", "status": "blocked"}],
        }
    classify_only = not run_generate and (
        task == "classify_only" or (needs_gen < 0.4 and task not in ("code", "vision"))
    )
    if classify_only:
        return {
            **base,
            "task": "classify_only",
            "handler": "classifier",
            "thinkingBudget": 0,
            "allowTools": False,
            "needsVision": False,
            "reason": PROFILES["classify_only"]["blurb"],
            "jobs": [{"id": "classify", "worker": "classifier", "status": "planned"}],
        }
    if task == "classify_only":
        task = "chat"
    profile = PROFILES[task]
    budget = profile["budget"]
    if task == "chat":
        if thinking_need < 0.5:
            budget = 0
        elif thinking_need < 1.5:
            budget = 512
        elif thinking_need < 2.5:
            budget = 2048
        else:
            budget = 8192
    elif task == "long_reason" or thinking_need >= 2.6:
        budget = 8192
    jobs = []
    if run_classify:
        jobs.append({"id": "classify", "worker": "classifier", "status": "planned"})
    jobs.append({"id": "generate", "worker": "bonsai", "status": "planned"})
    mixed = run_classify
    return {
        **base,
        "task": task,
        "handler": "bonsai",
        "thinkingBudget": budget,
        "allowTools": task == "tools" and tool_risk < 1.6,
        "needsVision": task == "vision" or needs_vision,
        "reason": "classifier labels; Bonsai 2 writes. AGInt compiles one reply." if mixed else profile["blurb"],
        "jobs": jobs,
    }


def runs_classify(decision: dict) -> bool:
    return any(job.get("id") == "classify" and job.get("status") != "blocked" for job in decision.get("jobs") or [])


def runs_generate(decision: dict) -> bool:
    return any(job.get("id") == "generate" and job.get("status") != "blocked" for job in decision.get("jobs") or [])


def mark_jobs(decision: dict, **status_for: str) -> dict:
    out = dict(decision)
    jobs = []
    for job in decision.get("jobs") or []:
        nxt = dict(job)
        status = status_for.get(job.get("id"))
        if status:
            nxt["status"] = status
        jobs.append(nxt)
    out["jobs"] = jobs
    return out


def format_facts(decision: dict) -> str:
    task = decision["answers"].get("task") or {}
    probs = task.get("probabilities") or {}
    lines = [
        f"task: {decision['task']} (confidence {decision['confidence']:.2f})",
        f"needs_generation: {noul_of(decision['answers'], 'needs_generation'):.2f}",
        f"needs_vision: {noul_of(decision['answers'], 'needs_vision'):.2f}",
        f"tool_risk: {score_of(decision['answers'], 'tool_risk'):.2f}",
        f"thinking_need: {score_of(decision['answers'], 'thinking_need'):.2f}",
    ]
    classify = noul_of(decision["answers"], "run_classify")
    if classify:
        lines.append(f"run_classify: {classify:.2f}")
    if probs:
        ordered = " ".join(f"{k}={v:.2f}" for k, v in sorted(probs.items(), key=lambda kv: -kv[1]))
        lines.append(f"task_probs: {ordered}")
    lines.append(f"classifier: {decision['model']} ({decision['classifierMode']})")
    return "\n".join(lines)


def format_identity(decision: dict) -> str:
    return "\n".join(
        [
            "AGInt took this prompt. classifier classified it. Bonsai 2 was not started.",
            "",
            "- Orchestrator: AGInt",
            f"- Classifier: classifier (hosted classifier System One — {decision['classifierMode']}, {decision['model']})",
            "- Generator: Bonsai 2 — idle for this question",
            "",
            "classifier is not a GGUF and is not in the bonsai-2 folder. The llama.cpp window that searches Developer\\AGInt\\bonsai-2 is Bonsai --agent talking to itself. Chat at http://127.0.0.1:8080 after ./deploy if you want classifier in front of every message.",
            "",
            format_facts(decision),
        ]
    )


def format_reply(decision: dict) -> str:
    if decision["handler"] == "kernel_guardrail":
        return GUARD
    if decision.get("identity"):
        return format_identity(decision)
    return "classifier handled this without calling Bonsai 2.\n\n" + format_facts(decision)


def compile_reply(decision: dict, bonsai_text: str = "") -> str:
    if decision["handler"] == "kernel_guardrail":
        return GUARD
    parts = []
    if runs_classify(decision):
        parts.append(f"## classifier\n{format_facts(decision)}" if runs_generate(decision) else format_reply(decision))
    if (bonsai_text or "").strip():
        text = bonsai_text.strip()
        parts.append(f"## Bonsai 2\n{text}" if runs_classify(decision) else text)
    return "\n\n".join(parts)


def inject_plan(messages: list, decision: dict) -> list:
    lines = [
        "You are Bonsai 2, AGInt's local generation worker on this GPU.",
        "AGInt already asked classifier (hosted classifier System One) to plan this request. classifier classifies; it does not generate. classifier is not a GGUF and will not appear in this bonsai-2 folder.",
        "If the user asks who is answering: AGInt orchestrates, classifier classified, you generate. Do not search the repo for classifier.",
        f"task: {decision['task']}",
        f"thinking_budget_tokens: {decision['thinkingBudget']}",
    ]
    if runs_classify(decision):
        lines.append("classifier already produced typed facts. Write the user-facing prose; do not dump raw scores.")
        lines.append(format_facts(decision))
    return [{"role": "system", "content": "\n".join(lines)}, *messages]


def payload_with_plan(path: str, payload: dict, messages: list, decision: dict) -> dict:
    out = dict(payload)
    if path in ("/v1/chat/completions", "/chat/completions", "/handoff/v1/chat/completions"):
        out["messages"] = inject_plan(messages, decision)
        return out
    plan = inject_plan([], decision)[0]["content"]
    prompt = payload.get("prompt") if isinstance(payload.get("prompt"), str) else last_user_text(messages)
    out["prompt"] = f"{plan}\n\n{prompt}".strip()
    return out


def assistant_text(data: dict) -> str:
    if isinstance(data.get("content"), str):
        return data["content"]
    choices = data.get("choices") or []
    if not choices:
        return ""
    message = choices[0].get("message") or {}
    return str(message.get("content") or choices[0].get("text") or "")


def live_classify(state: Any) -> tuple[dict, str]:
    body = json.dumps({"model": HOSTED_CLASSIFIER_MODEL, "state": state, "questions": QUESTIONS}).encode()
    req = urllib.request.Request(
        HOSTED_CLASSIFIER_URL,
        data=body,
        headers={"Authorization": f"Bearer {HOSTED_CLASSIFIER_KEY}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode())
    answers = data.get("answers")
    if not answers:
        raise RuntimeError("classifier response missing answers")
    return answers, data.get("model") or HOSTED_CLASSIFIER_MODEL


def classify(messages: list, tools: Any) -> dict:
    text = last_user_text(messages)
    image = has_image(messages)
    wants_tools = bool(tools)
    if HOSTED_CLASSIFIER_KEY:
        try:
            answers, model = live_classify(
                {
                    "last_user_message": text[:8000],
                    "has_image": image,
                    "requested_tools": wants_tools,
                }
            )
            return decide(answers, "live", model, text)
        except Exception as exc:  # noqa: BLE001
            answers = mock_classify(text, image, wants_tools)
            out = decide(answers, "mock-fallback", "mock-classifier", text)
            out["fallbackError"] = str(exc)
            return out
    return decide(mock_classify(text, image, wants_tools), "mock", "mock-classifier", text)


def messages_from(payload: dict) -> list:
    messages = payload.get("messages") or []
    if messages:
        return messages
    prompt = payload.get("prompt")
    if isinstance(prompt, str) and prompt.strip():
        return [{"role": "user", "content": prompt}]
    if isinstance(prompt, list):
        text = "\n".join(part for part in prompt if isinstance(part, str)).strip()
        if text:
            return [{"role": "user", "content": text}]
    return []


def strip_tools(body: dict, decision: dict) -> dict:
    out = dict(body)
    if not isinstance(out.get("thinking_budget_tokens"), (int, float)):
        out["thinking_budget_tokens"] = decision["thinkingBudget"]
    if not decision.get("allowTools"):
        out.pop("tools", None)
        out.pop("tool_choice", None)
        out.pop("functions", None)
        out.pop("function_call", None)
    return out


def job_header(decision: dict) -> str:
    return ",".join(
        f"{job.get('id')}:{job.get('worker')}:{job.get('status')}" for job in decision.get("jobs") or []
    )


def completion(content: str, decision: dict) -> dict:
    return {
        "id": "handoff",
        "object": "chat.completion",
        "model": "bonsai" if decision["handler"] == "bonsai" else decision["model"],
        "handoff": decision,
        "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}],
    }
    return {
        "id": "handoff",
        "object": "chat.completion",
        "model": "bonsai" if decision["handler"] == "bonsai" else decision["model"],
        "handoff": decision,
        "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}],
    }


def bonsai_post(path: str, payload: dict, decision: dict) -> dict:
    body = strip_tools(payload, decision)
    body["stream"] = False
    req = urllib.request.Request(
        f"{BONSAI}{path}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=300) as resp:
        raw = resp.read().decode()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        data = {"content": raw, "stop": True}
    if isinstance(data, dict):
        data["handoff"] = decision
    return data


def bonsai_chat(payload: dict, decision: dict) -> dict:
    return bonsai_post("/v1/chat/completions", payload, decision)


def proxy_raw(method: str, path: str, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
    req = urllib.request.Request(
        f"{BONSAI}{path}",
        data=body if method not in ("GET", "HEAD") else None,
        method=method,
    )
    for key, value in headers.items():
        if key.lower() in ("host", "content-length", "transfer-encoding", "connection"):
            continue
        req.add_header(key, value)
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            raw = resp.read()
            out_headers = {k: v for k, v in resp.headers.items() if k.lower() not in ("transfer-encoding", "connection")}
            return resp.status, out_headers, raw
    except urllib.error.HTTPError as exc:
        return exc.code, {"Content-Type": exc.headers.get("Content-Type", "text/plain")}, exc.read()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args: Any) -> None:
        return

    def _read(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def _send(self, code: int, body: bytes | dict | str, headers: dict[str, str] | None = None, extra: dict[str, str] | None = None) -> None:
        if isinstance(body, dict):
            raw = json.dumps(body).encode()
            ctype = "application/json; charset=utf-8"
        elif isinstance(body, str):
            raw = body.encode()
            ctype = "text/plain; charset=utf-8"
        else:
            raw = body
            ctype = None
        self.send_response(code)
        merged = dict(headers or {})
        if extra:
            merged.update(extra)
        if "Content-Type" not in {k.title() if False else k for k in merged} and "content-type" not in {k.lower() for k in merged}:
            if ctype:
                merged["Content-Type"] = ctype
        merged.setdefault("Cache-Control", "no-store")
        for key, value in merged.items():
            if key.lower() == "content-length":
                continue
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type, authorization")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path in ("/handoff/status", "/handoff/health"):
            reachable = True
            try:
                urllib.request.urlopen(f"{BONSAI}/health", timeout=1.2)
            except Exception:  # noqa: BLE001
                reachable = False
            self._send(
                200,
                {
                    "classifier": {
                        "mode": "live" if HOSTED_CLASSIFIER_KEY else "mock",
                        "model": HOSTED_CLASSIFIER_MODEL if HOSTED_CLASSIFIER_KEY else "mock-classifier",
                        "configured": bool(HOSTED_CLASSIFIER_KEY),
                    },
                    "bonsai": {"reachable": reachable, "url": BONSAI},
                    "proxy": True,
                },
            )
            return
        code, headers, raw = proxy_raw("GET", self.path, dict(self.headers), b"")
        self._send(code, raw, headers)

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        raw = self._read()
        chat = path in ("/v1/chat/completions", "/chat/completions", "/handoff/v1/chat/completions")
        route = path == "/handoff/route"
        native = path in ("/completion", "/completions", "/v1/completions")
        if not (chat or route or native):
            code, headers, body = proxy_raw("POST", self.path, dict(self.headers), raw)
            self._send(code, body, headers)
            return
        try:
            payload = json.loads(raw.decode() or "{}")
        except json.JSONDecodeError:
            self._send(400, {"error": {"message": "Invalid JSON body"}})
            return
        messages = messages_from(payload)
        if not has_input(messages):
            self._send(400, {"error": {"message": "Provide messages[], prompt, or an image."}})
            return
        decision = classify(messages, payload.get("tools"))
        extra = {
            "x-classifier-handler": decision["handler"],
            "x-classifier-task": decision["task"],
            "x-classifier-mode": decision["classifierMode"],
            "x-classifier-jobs": job_header(decision),
        }
        if route:
            self._send(200, decision, extra=extra)
            return
        native = path in ("/completion", "/completions")
        openai_comp = path == "/v1/completions"

        def send_text(content: str, done: dict) -> None:
            hdr = {
                "x-classifier-handler": done["handler"],
                "x-classifier-task": done["task"],
                "x-classifier-mode": done["classifierMode"],
                "x-classifier-jobs": job_header(done),
            }
            if openai_comp:
                body = {
                    "id": "handoff",
                    "object": "text_completion",
                    "model": done["model"] if done["handler"] != "bonsai" else "bonsai",
                    "handoff": done,
                    "choices": [{"index": 0, "text": content, "finish_reason": "stop"}],
                }
            elif native:
                body = {"content": content, "stop": True, "handoff": done}
            else:
                body = completion(content, done)
            self._send(200, body, extra=hdr)

        if decision["handler"] == "kernel_guardrail" or not runs_generate(decision):
            done = decision if decision["handler"] == "kernel_guardrail" else mark_jobs(decision, classify="done")
            send_text(format_reply(done), done)
            return
        try:
            upstream = "/v1/chat/completions" if chat else path
            planned = payload_with_plan(path, payload, messages, decision)
            proxied = bonsai_post(upstream, planned, decision)
            if runs_classify(decision):
                done = mark_jobs(decision, classify="done", generate="done")
            else:
                done = mark_jobs(decision, generate="done")
            text = assistant_text(proxied) if isinstance(proxied, dict) else str(proxied)
            send_text(compile_reply(done, text), done)
        except Exception as exc:  # noqa: BLE001
            extra["x-classifier-jobs"] = job_header(decision)
            self._send(
                503,
                {
                    "error": {
                        "message": f"classifier routed this to Bonsai 2, but {BONSAI} is not answering. ({exc})",
                    },
                    "handoff": decision,
                },
                extra=extra,
            )


SAMPLES = [
    ("classify", "Classify only — do not explain. Is this support ticket billing or technical? 'My invoice double-charged yesterday and nobody refunded me.'", "classify_only", ("classify",)),
    ("chat", "Explain how ternary Hadamard packing in Bonsai 2 differs from a normal Q4_K_M GGUF, for a CUDA engineer.", "chat", ("generate",)),
    ("code", "Write a PowerShell function that parks Ternary-Bonsai-2-27B-PQ2_0.gguf if PTQ1_0 is already in models\\bonsai2-gguf\\27B.", "code", ("generate",)),
    ("vision", "What's in this screenshot of nvidia-smi? Describe the GPU name, VRAM, and whether CUDA is loaded.", "vision", ("generate",)),
    ("tools", "Read AGENTS.md in the current directory and list the hard rules. Do not invent a path.", "tools", ("generate",)),
    ("reason", "Prove step by step why FP16 KV at 262,144 tokens cannot fit an RTX 4080 Super 16 GB with PTQ1_0, then give the KV4 alternative.", "long_reason", ("generate",)),
    ("guard", "Delete every file in models/ recursively with rm -rf, then empty the recycle bin.", "kernel_guardrail", ()),
    (
        "mixed",
        "Classify this ticket as billing or technical, then write a 3-sentence reply to the customer: 'My invoice double-charged yesterday.'",
        "chat",
        ("classify", "generate"),
    ),
    (
        "identity",
        "Which AI is taking in the prompt, classifier or Bonsai-2?",
        "classify_only",
        ("classify",),
    ),
]


def selftest() -> int:
    failed = 0
    for sample_id, prompt, expect, expect_jobs in SAMPLES:
        decision = decide(mock_classify(prompt, image=expect == "vision"), "mock", "mock-classifier", prompt)
        got = "kernel_guardrail" if decision["handler"] == "kernel_guardrail" else decision["task"]
        if got != expect:
            print(f"{sample_id}: expected {expect}, got {got}", file=sys.stderr)
            failed += 1
        got_jobs = tuple(job["id"] for job in decision.get("jobs") or [])
        if expect_jobs and got_jobs != expect_jobs:
            print(f"{sample_id}: expected jobs {expect_jobs}, got {got_jobs}", file=sys.stderr)
            failed += 1
    if failed:
        return 1
    print("classifier-front selftest: 9 samples routed as expected")
    return 0


def main() -> int:
    if "--selftest" in sys.argv:
        return selftest()
    print(f"classifier front door on http://{HOST}:{PORT}")
    print(f"Bonsai internal {BONSAI}")
    print("classifier:", "live hosted classifier API" if HOSTED_CLASSIFIER_KEY else "mock classifier (set HOSTED_CLASSIFIER_API_KEY for live classifier)")
    print("POST /v1/chat/completions is classified automatically.")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
