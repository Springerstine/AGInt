import { useEffect, useState } from "react"

type Status = {
  classifier: {
    mode: string
    model: string
    configured: boolean
    backend?: string
    mockFallback?: boolean
    local?: { reachable: boolean; url: string }
  }
  kernel?: { mode?: string; reachable?: boolean; mockFallback?: boolean; url?: string }
  bonsai: { reachable: boolean; url: string }
  hub?: { auth?: boolean; lan?: boolean; url?: string; ownerClaimed?: boolean }
  lastClassifier?: { mode: string; at: string; fallbackError?: string }
  bonsaiDebug?: boolean
}

type LoopView = {
  state?: {
    lastTask: string
    lastHandler: string
    lastGate: string
    lastGateOk: boolean | null
    lastVerify?: string
    lastVerifyOk?: boolean | null
    leftovers: string[]
    nextActions: string[]
    gateFails?: number
    gatePasses?: number
  }
  caps?: { gate: boolean; maxAgentTurns: number; maxWallClockSec: number }
}

type RunSummary = {
  id: string
  updatedAt: string
  status: string
  task: string
  handler: string
  toolCalls: number
  finishReason: string
}

export function OrchestratorPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [loop, setLoop] = useState<LoopView | null>(null)
  const [runs, setRuns] = useState<RunSummary[]>([])
  const [harnessHint, setHarnessHint] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetch("/handoff/status", { credentials: "include" }).then((res) =>
        res.ok ? res.json() : null,
      ),
      fetch("/handoff/loop", { credentials: "include" }).then((res) =>
        res.ok ? res.json() : null,
      ),
      fetch("/handoff/runs", { credentials: "include" }).then((res) =>
        res.ok ? res.json() : null,
      ),
    ]).then(([s, l, r]) => {
      if (cancelled) return
      setStatus(s as Status | null)
      setLoop(l as LoopView | null)
      setRuns(((r as { runs?: RunSummary[] } | null)?.runs ?? []).slice(0, 8))
      try {
        setHarnessHint(sessionStorage.getItem("agint-last-harness"))
      } catch {
        setHarnessHint(null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const mock =
    Boolean(status?.kernel?.mockFallback) ||
    Boolean(status?.classifier?.mockFallback) ||
    status?.classifier?.mode === "mock" ||
    status?.lastClassifier?.mode === "mock-fallback"

  return (
    <section>
      <p className="font-mono text-[11px] tracking-[0.22em] text-copper uppercase">
        Live
      </p>
      <h1 className="font-display mt-2 text-4xl tracking-tight">Orchestrator</h1>
      <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
        decision kernel decides on CPU, Bonsai 2 generates on the GPU, AGInt compiles. Chat
        stays on the hub — this panel shows route health.
      </p>

      {mock ? (
        <p className="mt-4 hud-panel border-copper/40 bg-copper/10 px-3 py-2 font-mono text-[11px] text-copper">
          Mock-fallback active
          {status?.lastClassifier?.fallbackError
            ? ` — ${status.lastClassifier.fallbackError}`
            : " — decision kernel not reachable"}
        </p>
      ) : null}

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <StatusChip
          label="decision kernel"
          ok={Boolean(status?.kernel?.reachable || status?.classifier.local?.reachable) && !mock}
          detail={
            mock
              ? "mock-fallback"
              : status?.kernel?.mode ?? status?.classifier.mode ?? "…"
          }
        />
        <StatusChip
          label="Bonsai"
          ok={Boolean(status?.bonsai.reachable)}
          detail={status?.bonsai.reachable ? "reachable" : "down"}
        />
        <StatusChip
          label="Hub"
          ok={Boolean(status?.hub)}
          detail={
            status?.hub?.lan
              ? "LAN"
              : status?.hub?.auth
                ? "auth"
                : "local"
          }
        />
      </div>

      {status?.lastClassifier ? (
        <p className="mt-6 font-mono text-[11px] text-muted">
          last classify · {status.lastClassifier.mode} · {status.lastClassifier.at}
        </p>
      ) : null}

      {harnessHint ? (
        <p className="mt-2 font-mono text-[11px] text-moss">harness · {harnessHint}</p>
      ) : null}

      {loop?.caps ? (
        <p className="mt-2 font-mono text-[11px] text-muted">
          caps · gate {loop.caps.gate ? "on" : "off"} · turns≤{loop.caps.maxAgentTurns} ·
          wall≤{loop.caps.maxWallClockSec}s
        </p>
      ) : null}

      {loop?.state ? (
        <div className="mt-8 hud-panel hud-brackets bg-panel/40 p-4">
          <p className="font-mono text-[11px] text-muted uppercase tracking-[0.15em]">Last loop</p>
          <p className="mt-2 text-sm text-paper">
            {loop.state.lastHandler} · {loop.state.lastTask} · gate{" "}
            {loop.state.lastGateOk === null
              ? "n/a"
              : loop.state.lastGateOk
                ? "pass"
                : "fail"}
            {loop.state.lastVerify
              ? ` · verify ${
                  loop.state.lastVerifyOk === null
                    ? "n/a"
                    : loop.state.lastVerifyOk
                      ? "pass"
                      : "fail"
                }`
              : ""}
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted">
            {loop.state.lastGate}
            {typeof loop.state.gatePasses === "number"
              ? ` · passes ${loop.state.gatePasses} / fails ${loop.state.gateFails ?? 0}`
              : ""}
          </p>
          {loop.state.nextActions?.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
              {loop.state.nextActions.slice(0, 4).map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
          ) : null}
          <a href="#inbox" className="mt-4 inline-block text-sm text-moss">
            Open review inbox →
          </a>
        </div>
      ) : null}

      {runs.length ? (
        <div className="mt-8 hud-panel hud-brackets bg-panel/40 p-4">
          <p className="font-mono text-[11px] text-muted uppercase tracking-[0.15em]">Recent runs</p>
          <ul className="mt-2 space-y-1">
            {runs.map((run) => (
              <li key={run.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-paper">
                  {run.handler} · {run.task}
                  {run.toolCalls ? ` · ${run.toolCalls} tool${run.toolCalls > 1 ? "s" : ""}` : ""}
                </span>
                <span
                  className={`shrink-0 font-mono text-[11px] ${
                    run.status === "done"
                      ? "text-moss"
                      : run.status === "blocked" || run.status === "error"
                        ? "text-bad"
                        : "text-copper"
                  }`}
                >
                  {run.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="mt-8 text-sm text-muted">
        Install / VRAM notes live under{" "}
        <a href="#docs" className="text-moss">
          Docs
        </a>
        . Raw Bonsai debug UI needs{" "}
        <span className="font-mono">AGINT_BONSAI_DEBUG=1</span> or{" "}
        <span className="font-mono">/_bonsai</span>.
      </p>
    </section>
  )
}

function StatusChip({
  label,
  ok,
  detail,
}: {
  label: string
  ok: boolean
  detail: string
}) {
  return (
    <div className="hud-panel hud-brackets bg-ink-2/50 px-4 py-3">
      <p className="font-mono text-[11px] text-muted uppercase tracking-[0.15em]">{label}</p>
      <p className={`mt-1 font-mono text-sm ${ok ? "text-moss" : "text-bad"}`}>
        {ok ? "ONLINE" : "CHECK"} · {detail}
      </p>
    </div>
  )
}
