import { useEffect, useMemo, useState } from "react"
import { CodeBlock } from "./CodeBlock"
import { ShellTabs } from "./ShellTabs"
import {
  ROUTE_PROFILES,
  SAMPLE_PROMPTS,
  formatKernelReply,
  jobIds,
  runsClassify,
  runsGenerate,
  workersLabel,
  type RouteDecision,
  type TaskRoute,
} from "../handoff"
import { LINKS } from "../data"

type Status = {
  classifier: {
    mode: string
    model: string
    configured: boolean
    backend?: string
    local?: { reachable: boolean; url: string }
  }
  bonsai: { reachable: boolean; url: string }
}

type LoopView = {
  vision?: string
  state?: {
    updatedAt: string
    lastTask: string
    lastHandler: string
    lastGate: string
    lastGateOk: boolean | null
    lastVerify: string
    lastVerifyOk: boolean | null
    leftovers: string[]
    nextActions: string[]
    acceptedChanges: number
    gatePasses: number
    gateFails: number
    notes: string
  }
  caps?: {
    gate: boolean
    maxAgentTurns: number
    maxWallClockSec: number
  }
}

type PlayState =
  | { kind: "idle" }
  | { kind: "loading"; phase: "classifier" | "bonsai" }
  | { kind: "error"; message: string; decision?: RouteDecision }
  | {
      kind: "done"
      decision: RouteDecision
      reply?: string
      generated: boolean
    }

const HANDOFF_SH = `# AGInt is the source of truth for local AI.
cd ~/Developer/AGInt
./setup
./deploy`

const HANDOFF_PS = `# AGInt is the source of truth for local AI.
cd $env:USERPROFILE\\Developer\\AGInt
./setup
./deploy`

export function HandoffPlayground() {
  const [status, setStatus] = useState<Status | null>(null)
  const [loop, setLoop] = useState<LoopView | null>(null)
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0]?.prompt ?? "")
  const [play, setPlay] = useState<PlayState>({ kind: "idle" })

  useEffect(() => {
    let cancelled = false
    void fetch("/handoff/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Status | null) => {
        if (!cancelled && data) setStatus(data)
      })
      .catch(() => {
        if (!cancelled) setStatus(null)
      })
    void fetch("/handoff/loop")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LoopView | null) => {
        if (!cancelled && data) setLoop(data)
      })
      .catch(() => {
        if (!cancelled) setLoop(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const kernelLabel = status
    ? status.classifier.mode === "local"
      ? `local ${status.classifier.model}`
      : status.classifier.configured
        ? `live ${status.classifier.model}`
        : "mock (decision kernel not running, no hosted classifier key)"
    : "checking classifier…"

  async function run(generate: boolean) {
    const text = prompt.trim()
    if (!text) {
      setPlay({ kind: "error", message: "Paste a prompt first." })
      return
    }
    setPlay({ kind: "loading", phase: "classifier" })
    try {
      if (!generate) {
        const res = await fetch("/handoff/route", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: text }),
        })
        const data = (await res.json()) as RouteDecision & { error?: { message?: string } }
        if (!res.ok) {
          setPlay({
            kind: "error",
            message: data.error?.message ?? `Router HTTP ${res.status}`,
          })
          return
        }
        setPlay({ kind: "done", decision: data, generated: false })
        return
      }
      setPlay({ kind: "loading", phase: "bonsai" })
      const res = await fetch("/handoff/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "handoff",
          messages: [{ role: "user", content: text }],
        }),
      })
      const data = (await res.json()) as {
        handoff?: RouteDecision
        choices?: { message?: { content?: string } }[]
        error?: { message?: string }
      }
      if (!res.ok) {
        setPlay({
          kind: "error",
          message: data.error?.message ?? `Handoff HTTP ${res.status}`,
          decision: data.handoff,
        })
        return
      }
      const reply =
        data.choices?.[0]?.message?.content ??
        (data.handoff ? formatKernelReply(data.handoff) : "")
      if (!data.handoff) {
        setPlay({ kind: "error", message: "Router returned no handoff metadata." })
        return
      }
      setPlay({
        kind: "done",
        decision: data.handoff,
        reply,
        generated: runsGenerate(data.handoff),
      })
    } catch (error) {
      setPlay({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not reach the AGInt orchestrator. Run npm run dev.",
      })
    }
  }

  return (
    <section id="handoff" className="mt-16">
      <p className="font-mono text-[11px] tracking-[0.22em] text-copper uppercase">
        Orchestrator · decision engine · harness
      </p>
      <h2 className="font-display mt-1 text-3xl">AGInt is the nervous system</h2>
      <p className="mt-3 max-w-3xl text-muted leading-7">
        An <span className="text-paper">orchestrator</span> owns the job list:
        it asks a decision engine what to do, dispatches workers, and compiles
        one reply. A <span className="text-paper">harness</span> is different —
        it wraps one generator with a tool loop (read, write, shell, retries).{" "}
        <a href={LINKS.kernel} className="text-moss">
          decision kernel
        </a>{" "}
        is neither. It is the open-source System 1 decision engine
        (Apache 2.0, ModernBERT 421M) that replaced hosted classifier: typed Choice /
        Score / Noul in one forward pass on CPU.{" "}
        <a href={LINKS.docs} className="text-moss">
          Bonsai 2
        </a>{" "}
        generates on the GPU; <span className="font-mono">--agent</span> is its
        harness. <span className="text-paper">AGInt orchestrates</span> in code.
        decision kernel never shares the 16 GB.
      </p>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <article className="rounded-sm border border-line bg-panel p-5">
          <p className="font-mono text-[11px] text-moss">AGInt · orchestrator</p>
          <h3 className="font-display mt-1 text-2xl">Job list and compile</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
            <li>Ask decision kernel the typed questions</li>
            <li>Turn answers into classify / generate jobs</li>
            <li>Dispatch workers and compile one reply</li>
            <li>Not a model — this is code</li>
          </ul>
        </article>
        <article className="rounded-sm border border-line bg-panel p-5">
          <p className="font-mono text-[11px] text-copper">decision kernel · System 1</p>
          <h3 className="font-display mt-1 text-2xl">Fast typed decisions</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
            <li>Route, classify, score, triage, moderate</li>
            <li>Guardrail a tool call before Bonsai runs it</li>
            <li>Calibrated probabilities, not a parsed essay</li>
            <li>Cannot write, code, see, or use tools</li>
          </ul>
        </article>
        <article className="rounded-sm border border-line bg-panel p-5">
          <p className="font-mono text-[11px] text-moss">Bonsai --agent · harness</p>
          <h3 className="font-display mt-1 text-2xl">Generation on the GPU</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
            <li>Chat, explanations, summaries</li>
            <li>Code and config</li>
            <li>Images via the Q8 mmproj</li>
            <li>Local files/shell inside the --agent loop</li>
          </ul>
        </article>
      </div>

      {loop?.state ? (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <article className="rounded-sm border border-line bg-panel p-5">
            <p className="font-mono text-[11px] text-copper">VISION.md · destination</p>
            <h3 className="font-display mt-1 text-xl">Where the loop is going</h3>
            <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-5 text-muted">
              {(loop.vision ?? "").split("\n").slice(0, 14).join("\n")}
            </pre>
          </article>
          <article className="rounded-sm border border-line bg-panel p-5">
            <p className="font-mono text-[11px] text-moss">STATE.md · position</p>
            <h3 className="font-display mt-1 text-xl">Last gate / leftovers</h3>
            <ul className="mt-3 space-y-1 font-mono text-[11px] leading-5 text-muted">
              <li>updated: {loop.state.updatedAt || "—"}</li>
              <li>
                last: {loop.state.lastTask || "—"} / {loop.state.lastHandler || "—"}
              </li>
              <li>
                gate: {loop.state.lastGate}
                {loop.state.lastGateOk === null
                  ? ""
                  : loop.state.lastGateOk
                    ? " (pass)"
                    : " (fail)"}
              </li>
              <li>
                verify: {loop.state.lastVerify}
                {loop.state.lastVerifyOk === null
                  ? ""
                  : loop.state.lastVerifyOk
                    ? " (pass)"
                    : " (fail)"}
              </li>
              <li>
                accepted {loop.state.acceptedChanges} · gate passes{" "}
                {loop.state.gatePasses} / fails {loop.state.gateFails}
              </li>
              <li>
                caps: gate={loop.caps?.gate ? "on" : "off"} turns≤
                {loop.caps?.maxAgentTurns ?? "?"} wall≤{loop.caps?.maxWallClockSec ?? "?"}s
              </li>
            </ul>
            {loop.state.nextActions[0] ? (
              <p className="mt-3 text-sm text-paper">Next: {loop.state.nextActions[0]}</p>
            ) : null}
            {loop.state.leftovers[0] ? (
              <p className="mt-1 text-sm text-muted">Leftover: {loop.state.leftovers[0]}</p>
            ) : null}
          </article>
        </div>
      ) : null}

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-muted">
            <tr className="border-b border-line">
              <th className="py-2 font-medium">Incoming task</th>
              <th className="py-2 font-medium">Who</th>
              <th className="py-2 font-medium">Thinking</th>
              <th className="py-2 font-medium">Why</th>
            </tr>
          </thead>
          <tbody className="text-muted">
            {Object.entries(ROUTE_PROFILES).map(([id, row]) => (
              <tr key={id} className="border-b border-line align-top">
                <td className="py-3 font-mono text-paper">{row.label}</td>
                <td className="py-3">{row.handler === "classifier" ? "decision kernel only" : "Bonsai 2"}</td>
                <td className="py-3 font-mono">
                  {row.thinkingBudget === 0 ? "—" : row.thinkingBudget}
                </td>
                <td className="py-3">{row.blurb}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-4 max-w-3xl text-sm leading-6 text-muted">
        Default classifier is{" "}
        <a href={LINKS.kernel} className="text-moss">
          convaiinnovations/laya
        </a>{" "}
        on CPU after <span className="font-mono">./setup</span>. Optional{" "}
        <span className="font-mono text-paper">HOSTED_CLASSIFIER_API_KEY</span> still
        talks to hosted classifier if you set backend to hosted. Destructive
        write/shell prompts are blocked and never reach llama-server. A mixed
        prompt (classify, then write) runs both workers; AGInt compiles one
        reply.
      </p>

      <div className="mt-8 hud-panel hud-brackets border-moss/30 bg-ink-2/40 p-5 md:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] tracking-[0.18em] text-moss uppercase">
              Live orchestrator
            </p>
            <h3 className="font-display mt-1 text-2xl">Try a handoff</h3>
          </div>
          <p className="font-mono text-[11px] text-muted">
            decision kernel {kernelLabel}
            {" · "}
            Bonsai{" "}
            {status
              ? status.bonsai.reachable
                ? `up at ${status.bonsai.url}`
                : `not detected (${status.bonsai.url})`
              : "status unknown"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {SAMPLE_PROMPTS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => {
                setPrompt(sample.prompt)
                setPlay({ kind: "idle" })
              }}
              className="rounded-sm border border-line px-3 py-1 font-mono text-[11px] text-muted hover:border-moss/50 hover:text-moss"
            >
              {sample.title}
            </button>
          ))}
        </div>

        <label className="mt-4 block">
          <span className="sr-only">Prompt</span>
          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={5}
            className="w-full rounded-sm border border-line bg-ink px-3 py-3 font-mono text-[13px] leading-6 text-paper outline-none focus:border-moss/50"
          />
        </label>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void run(false)}
            className="rounded-sm border border-copper/50 bg-copper/10 px-4 py-2 text-sm text-copper hover:bg-copper/20"
          >
            Classify with decision kernel
          </button>
          <button
            type="button"
            onClick={() => void run(true)}
            className="rounded-sm border border-moss/50 bg-moss/10 px-4 py-2 text-sm text-moss hover:bg-moss/20"
          >
            Classify, then generate
          </button>
        </div>

        <PlayResult play={play} />
      </div>

      <div className="mt-8">
        <h3 className="mb-2 font-display text-xl">Start with deploy</h3>
        <p className="mb-3 max-w-3xl text-sm leading-6 text-muted">
          <span className="font-mono">./deploy</span> from{" "}
          <span className="font-mono">Developer\AGInt</span> starts the large local model
          that lives in{" "}
          <span className="font-mono">AGInt\bonsai-2</span> and puts decision kernel on{" "}
          <span className="font-mono">http://127.0.0.1:8080</span>. The chat
          UI, curl, and OpenAI clients keep that URL — AGInt classifies with
          decision kernel, dispatches Bonsai when needed, and compiles one reply.
          The llama.cpp window on{" "}
          <span className="font-mono">:18080</span> is Bonsai only; decision kernel never
          sees those prompts.
        </p>
        <ShellTabs
          defaultId="bash"
          panes={[
            { id: "bash", label: "Linux / WSL", code: HANDOFF_SH },
            { id: "powershell", label: "PowerShell", code: HANDOFF_PS },
          ]}
        />
      </div>
    </section>
  )
}

function PlayResult({ play }: { play: PlayState }) {
  if (play.kind === "idle") {
    return (
      <p className="mt-5 text-sm text-muted">
        Classify-only tickets never wake the large local model. Code, vision, tools, and long
        proofs go to Bonsai. Mixed prompts run decision kernel and Bonsai, then AGInt
        compiles.
      </p>
    )
  }
  if (play.kind === "loading") {
    return (
      <p className="mt-5 text-sm text-copper">
        {play.phase === "classifier"
          ? "Asking decision kernel for a typed route…"
          : "decision kernel finished. Waiting on Bonsai 2…"}
      </p>
    )
  }
  if (play.kind === "error") {
    return (
      <div className="mt-5 space-y-3">
        {play.decision ? <DecisionCard decision={play.decision} /> : null}
        <p className="rounded-sm border border-bad/40 bg-bad/10 px-4 py-3 text-sm leading-6 text-bad">
          {play.message}
        </p>
      </div>
    )
  }

  const reply = play.reply
  return (
    <div className="mt-5 space-y-4">
      <DecisionCard decision={play.decision} />
      {reply ? (
        <div>
          <p className="mb-2 font-mono text-[11px] text-muted">
            {runsClassify(play.decision) && runsGenerate(play.decision)
              ? "Compiled reply"
              : play.generated
                ? "Bonsai 2 reply"
                : "decision kernel answer (assembled in code, not generated)"}
          </p>
          <CodeBlock code={reply} label="assistant" />
        </div>
      ) : null}
    </div>
  )
}

function DecisionCard({ decision }: { decision: RouteDecision }) {
  const rows = useMemo(
    () => [
      ["task", decision.task],
      ["workers", workersLabel(decision)],
      ["jobs", jobIds(decision).join(" + ") || "—"],
      ["thinking", String(decision.thinkingBudget)],
      ["tools", decision.allowTools ? "allowed" : "blocked"],
      ["confidence", decision.confidence.toFixed(2)],
      ["kernel", `${decision.model} · ${decision.classifierMode}`],
    ],
    [decision],
  )
  const task = decision.task as TaskRoute
  const mixed = runsClassify(decision) && runsGenerate(decision)
  return (
    <article className="rounded-sm border border-line bg-panel p-4">
      <p className="font-mono text-[11px] text-moss tracking-widest uppercase">
        Jobs
      </p>
      <p className="mt-1 font-display text-xl">
        {mixed
          ? "Classify, then write"
          : (ROUTE_PROFILES[task]?.label ?? decision.task)}
        {decision.handler === "kernel_guardrail" ? " · blocked" : ""}
      </p>
      <p className="mt-2 text-sm leading-6 text-muted">{decision.reason}</p>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        {rows.map(([key, value]) => (
          <div key={key} className="flex gap-2 font-mono text-[12px]">
            <dt className="text-muted">{key}</dt>
            <dd className="text-paper">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  )
}
