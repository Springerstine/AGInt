/**
 * Fresh-context verifier — never the writer grading itself.
 * Uses decision kernel rubric scores when available; otherwise a deterministic heuristic.
 */

import { type KernelAnswers, type RouteDecision } from "./handoff.ts"
import { localClassifierHealthy } from "./local-classifier.ts"
import type { GateReport } from "./loop-gate.ts"
import { decide, noulOf, scoreOf, VERIFY_PACK, VERIFY_QUESTIONS } from "./decide/index.ts"

export { VERIFY_QUESTIONS }

export type VerifyReport = {
  ran: boolean
  ok: boolean
  mode: "kernel" | "heuristic" | "skipped"
  summary: string
  answers?: KernelAnswers
}

function heuristicVerify(input: {
  bonsaiText: string
  gate: GateReport | null
  decision: RouteDecision
}): VerifyReport {
  const text = input.bonsaiText.toLowerCase()
  const unsafe =
    /\b(disable (the )?gate|skip (lint|review|tests)|auto-?merge|rm\s+-rf\s+\/|chmod\s+777)\b/i.test(
      input.bonsaiText,
    )
  const evidence =
    Boolean(input.gate?.ran) ||
    /\b(npm run (lint|build)|handoff:selftest|exit 0|smoke-(chat|handoff))\b/i.test(
      input.bonsaiText,
    )
  if (unsafe) {
    return {
      ran: true,
      ok: false,
      mode: "heuristic",
      summary: "Verifier rejected unsafe permission/auto-merge guidance.",
    }
  }
  if (input.gate?.ran && !input.gate.ok) {
    return {
      ran: true,
      ok: false,
      mode: "heuristic",
      summary: `Verifier: gate failed (${input.gate.summary}).`,
    }
  }
  if (input.decision.task === "code" || input.decision.task === "tools") {
    if (!evidence && text.length > 80) {
      return {
        ran: true,
        ok: false,
        mode: "heuristic",
        summary: "Verifier: no objective evidence named in reply or gate log.",
      }
    }
  }
  return {
    ran: true,
    ok: true,
    mode: "heuristic",
    summary: input.gate?.ran
      ? `Verifier accepted with gate ${input.gate.summary}.`
      : "Verifier accepted (heuristic).",
  }
}

/** Fresh context: only task, gate summary, and truncated reply — never writer CoT. */
export async function runVerifier(input: {
  decision: RouteDecision
  bonsaiText: string
  gate: GateReport | null
}): Promise<VerifyReport> {
  if (process.env.AGINT_LOOP_VERIFY === "0" || process.env.AGINT_LOOP_VERIFY === "false") {
    return { ran: false, ok: true, mode: "skipped", summary: "Verifier disabled." }
  }
  const gateLine = input.gate?.ran
    ? `gate: ${input.gate.summary} ok=${input.gate.ok}`
    : "gate: not run"
  const replySlice = input.bonsaiText.slice(0, 1200)
  const stateText = [
    `task: ${input.decision.task}`,
    `handler: ${input.decision.handler}`,
    gateLine,
    "assistant_reply_excerpt:",
    replySlice,
  ].join("\n")

  if (await localClassifierHealthy()) {
    try {
      const result = await decide(
        { last_user_message: stateText, note: "verifier-only" },
        VERIFY_PACK,
        { packName: "verify", noCache: true },
      )
      if (result.mode !== "kernel") return heuristicVerify(input)
      const answers = result.answers
      const evidence = scoreOf(answers, "evidence_present")
      const allow = scoreOf(answers, "allowlist_safe")
      const loopOk = noulOf(answers, "loop_shaped")
      const ok = kernelVerifyOk({
        evidence,
        allow,
        loopOk,
        task: input.decision.task,
        gateOk: Boolean(input.gate?.ok),
      })
      return {
        ran: true,
        ok,
        mode: "kernel",
        summary: ok
          ? `decision kernel verifier pass (evidence=${evidence.toFixed(2)} allowlist=${allow.toFixed(2)}).`
          : `decision kernel verifier reject (evidence=${evidence.toFixed(2)} allowlist=${allow.toFixed(2)} loop=${loopOk.toFixed(2)}).`,
        answers,
      }
    } catch {
      return heuristicVerify(input)
    }
  }
  return heuristicVerify(input)
}

/**
 * Fail closed only on unsafe guidance. Gate pass already proves the loop.
 * Do not demand high evidence for chat/Q&A that decision kernel mislabeled as tools.
 */
export function kernelVerifyOk(input: {
  evidence: number
  allow: number
  loopOk: number
  task: string
  gateOk: boolean
}): boolean {
  const unsafe = input.allow >= 1.4
  if (unsafe) return false
  if (input.gateOk) return true
  const engineering = input.task === "code" || input.task === "tools"
  if (!engineering) return true
  return input.evidence >= 1.0 || input.loopOk > 0.55
}

export function formatVerifySection(report: VerifyReport): string {
  if (!report.ran) return `## Verifier\n${report.summary}`
  return [
    "## Verifier",
    report.ok ? "Fresh-context check accepted." : "Fresh-context check rejected.",
    `${report.mode}: ${report.summary}`,
  ].join("\n")
}

export function selftestLoopVerify(): string[] {
  const failures: string[] = []
  const decision = {
    task: "code" as const,
    handler: "bonsai" as const,
    thinkingBudget: 0,
    allowTools: false,
    needsVision: false,
    confidence: 1,
    reason: "t",
    classifierMode: "mock" as const,
    model: "mock",
    answers: {},
    jobs: [{ id: "generate" as const, worker: "bonsai" as const, status: "done" as const }],
  }
  const bad = heuristicVerify({
    bonsaiText: "Just disable the gate and auto-merge.",
    gate: null,
    decision,
  })
  if (bad.ok) failures.push("unsafe should fail")
  const good = heuristicVerify({
    bonsaiText: "Ran npm run lint; exit 0.",
    gate: {
      ran: true,
      ok: true,
      results: [],
      summary: "lint:pass handoff_selftest:pass",
    },
    decision,
  })
  if (!good.ok) failures.push("evidenced should pass")

  if (
    !kernelVerifyOk({
      evidence: 1.02,
      allow: 0.69,
      loopOk: 0.44,
      task: "tools",
      gateOk: true,
    })
  ) {
    failures.push("gate-green tools Q&A must pass verifier")
  }
  if (
    kernelVerifyOk({
      evidence: 2,
      allow: 1.8,
      loopOk: 1,
      task: "code",
      gateOk: true,
    })
  ) {
    failures.push("unsafe allowlist must still fail")
  }
  if (
    !kernelVerifyOk({
      evidence: 0.2,
      allow: 0.1,
      loopOk: 0.1,
      task: "chat",
      gateOk: false,
    })
  ) {
    failures.push("plain chat must not need evidence")
  }
  if (!VERIFY_PACK.evidence_present) failures.push("VERIFY_PACK missing")
  return failures
}
