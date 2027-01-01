import type { ReactNode } from "react"
import { useEffect, useMemo, useState } from "react"
import { CodeBlock } from "./components/CodeBlock"
import { SkillSurvey, TopNav } from "./components/Chrome"
import { ShellTabs } from "./components/ShellTabs"
import { VramBudget } from "./components/VramBudget"
import { SettingsPanel } from "./components/Settings"
import { ChatPanel } from "./components/Chat"
import { DevicesPanel, PairPanel } from "./components/Devices"
import { HubNav } from "./components/HubShell"
import { HomePanel } from "./components/Home"
import { InboxPanel } from "./components/Inbox"
import { OrchestratorPanel } from "./components/OrchestratorPanel"
import { FILES, LINKS, PACKINGS } from "./data"
import {
  buildCommands,
  CUDA_RECOVERY_CMD,
  CUDA_RECOVERY_PS,
  planSummary,
  readPlannerFromUrl,
  SMOKE_UNIX,
  SMOKE_WIN,
  writePlannerToUrl,
  type PlannerSettings,
} from "./planner"

const gpuCheck = `nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv
# Expect: NVIDIA GeForce RTX 4080 SUPER, 16376 MiB, driver ≥ 550, compute 8.9`

function useHash() {
  const [hash, setHash] = useState(() =>
    typeof window === "undefined" ? "" : window.location.hash,
  )
  useEffect(() => {
    const onHash = () => setHash(window.location.hash)
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])
  return hash
}

function hashRoute(hash: string) {
  const raw = hash.replace(/^#/, "")
  const path = raw.split("?")[0] ?? ""
  if (!path || path === "chat" || path === "top") return "chat"
  if (path === "handoff") return "orchestrator"
  if (
    path === "settings" ||
    path === "orchestrator" ||
    path === "pair" ||
    path === "inbox" ||
    path === "home"
  ) {
    return path
  }
  return "docs"
}

/** Optional shell chrome: #chat?chrome=widget densifies the HUD for the floating widget. */
function hashChrome(hash: string): string | null {
  const raw = hash.replace(/^#/, "")
  const query = raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : ""
  return new URLSearchParams(query).get("chrome")
}

export default function App() {
  const hash = useHash()
  const route = hashRoute(hash)
  const widgetChrome = hashChrome(hash) === "widget"
  const [settings, setSettings] = useState<PlannerSettings>(() =>
    readPlannerFromUrl(),
  )
  const commands = useMemo(() => buildCommands(settings), [settings])

  function patch(next: Partial<PlannerSettings>) {
    setSettings((current) => {
      const merged = { ...current, ...next }
      writePlannerToUrl(merged)
      return merged
    })
  }

  if (route === "docs") {
    return (
      <div id="top" className="hud-grid min-h-screen">
        <TopNav />
        <main className="relative z-10 mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-14">
          <p className="mb-6 text-sm text-muted">
            <a href="#chat" className="text-moss">
              ← Back to hub
            </a>
          </p>
          <Hero settings={settings} />
          <Fit />
          <HardRules />
          <StuckHang />
          <div className="mt-14">
            <VramBudget settings={settings} onChange={patch} />
          </div>
          <CommandPlan settings={settings} commands={commands} />
          <Setup settings={settings} commands={commands} />
          <Serve />
          <Skills />
          <Fix />
          <Footer />
        </main>
      </div>
    )
  }

  if (route === "pair") {
    return (
      <div id="top" className="hud-grid min-h-screen">
        {!widgetChrome ? <HubNav active="pair" /> : null}
        <main className="relative z-10 mx-auto max-w-3xl px-4 py-6 md:px-6">
          <PairPanel />
        </main>
      </div>
    )
  }

  return (
    <div
      id="top"
      className={
        route === "chat"
          ? "hud-grid flex h-dvh flex-col overflow-hidden"
          : "hud-grid min-h-screen"
      }
    >
      {!widgetChrome ? <HubNav active={route} /> : null}
      {widgetChrome ? (
        <div
          data-tauri-drag-region
          className="relative z-20 flex shrink-0 items-center justify-between border-b border-line/80 bg-ink/90 px-3 py-1.5"
        >
          <span
            data-tauri-drag-region
            className="font-display text-[11px] font-semibold tracking-[0.14em] text-moss uppercase"
          >
            AGInt
          </span>
          <a
            href="#chat"
            className="font-mono text-[10px] text-muted hover:text-moss"
            title="Open full hub chrome"
          >
            Expand
          </a>
        </div>
      ) : null}
      <main
        className={
          route === "chat"
            ? widgetChrome
              ? "relative z-10 mx-auto flex min-h-0 w-full flex-1 flex-col px-2 py-2"
              : "relative z-10 mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-3 py-3 md:px-5 md:py-4"
            : "relative z-10 mx-auto max-w-3xl px-4 py-6 md:max-w-5xl md:px-6 md:py-10"
        }
      >
        {route === "settings" ? (
          <>
            <SettingsPanel />
            <DevicesPanel hubUrl={typeof window !== "undefined" ? window.location.origin : ""} />
          </>
        ) : null}
        {route === "orchestrator" ? <OrchestratorPanel /> : null}
        {route === "inbox" ? <InboxPanel /> : null}
        {route === "home" ? <HomePanel /> : null}
        {route === "chat" ? <ChatPanel /> : null}
      </main>
    </div>
  )
}

function Hero({ settings }: { settings: PlannerSettings }) {
  const packing = PACKINGS[settings.packing]
  const think =
    settings.reasoningBudget < 0
      ? "unlimited"
      : settings.reasoningBudget === 0
        ? "off"
        : String(settings.reasoningBudget)
  return (
    <section className="grid gap-10 lg:grid-cols-[1.4fr_0.9fr] lg:items-end">
      <div>
        <p className="font-mono text-[11px] tracking-[0.22em] text-copper uppercase">
          AGInt · orchestration · ternary large local model · Ada 16 GB
        </p>
        <h1 className="font-display mt-3 text-4xl leading-[1.08] font-medium tracking-tight md:text-6xl">
          AGInt orchestrates local AI.
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-muted">
          <span className="font-mono text-paper">%USERPROFILE%\Developer\AGInt</span>{" "}
          is the source of truth. AGInt is the orchestration program: decision kernel
          decides, PrismML Bonsai 2 generates on this 4080 Super, and
          AGInt compiles one reply. The walkthrough was only the outline
          used to get this skeleton running. The trap is the runtime: stock
          llama.cpp, Ollama, and LM Studio GGUF will not run these files
          correctly. AGInt pins PrismML&apos;s fork, the Ada-favored packing,
          and the knobs that actually matter on 16 GB. Pair it with{" "}
          <a href={LINKS.kernel} className="text-copper">
            decision kernel
          </a>{" "}
          so classification does not wake the large local model —{" "}
          <a href="#orchestrator" className="text-copper">
            decision kernel decides, Bonsai writes, AGInt compiles
          </a>
          . If the chat UI is already stuck at Processing 0%, skip ahead to{" "}
          <a href="#stuck" className="text-copper">
            the Vulkan recovery
          </a>
          .
        </p>
      </div>
      <aside className="hud-panel hud-brackets p-5">
        <p className="font-mono text-[11px] text-moss tracking-widest uppercase">
          Live plan
        </p>
        <p className="mt-1 text-xs text-muted">
          Follows the VRAM planner. Copy the rewritten commands below.
        </p>
        <ul className="mt-3 space-y-2 text-sm leading-6">
          <li>
            Packing{" "}
            <span className="font-mono text-paper">{packing.label}</span> (
            {packing.gb} GB)
          </li>
          <li>
            Runtime{" "}
            <span className="font-mono text-paper">CUDA llama-server</span>{" "}
            prism-b10658+
          </li>
          <li>
            Offload <span className="font-mono text-paper">-ngl 99</span>
            {" · "}
            <span className="font-mono text-paper">-np 1</span>
            {" · "}
            <span className="font-mono text-paper">--agent</span>
          </li>
          <li>
            Context{" "}
            <span className="font-mono text-paper">{settings.ctx}</span>
          </li>
          <li>
            Thinking{" "}
            <span className="font-mono text-paper">{think}</span>
          </li>
        </ul>
      </aside>
    </section>
  )
}

function Fit() {
  return (
    <section id="fit" className="mt-16">
      <h2 className="font-display text-3xl">It fits. The packing still matters.</h2>
      <p className="mt-3 max-w-3xl text-muted leading-7">
        Bonsai 2 is derived from Qwen3.8-27B. Language weights are ternary
        with a Hadamard-rotated basis. On disk that is 5.95 GB (
        {PACKINGS.PTQ1_0.label}) or 7.21 GB ({PACKINGS.PQ2_0.label}), plus an
        optional 0.63 GB vision tower. FP16 of the same model is ~54 GB and does
        not fit this card.
      </p>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="text-muted">
            <tr className="border-b border-line">
              <th className="py-2 font-medium">File</th>
              <th className="py-2 font-medium">Size</th>
              <th className="py-2 font-medium">On a 4080 Super</th>
            </tr>
          </thead>
          <tbody className="font-mono text-[13px]">
            <tr className="border-b border-line">
              <td className="py-3">{FILES.ptq1}</td>
              <td>5.95 GB</td>
              <td className="font-sans text-moss">Decode pick for Ada</td>
            </tr>
            <tr className="border-b border-line">
              <td className="py-3">{FILES.pq2}</td>
              <td>7.21 GB</td>
              <td className="font-sans text-muted">Faster prefill, demo default</td>
            </tr>
            <tr>
              <td className="py-3">{FILES.mmproj}</td>
              <td>0.63 GB</td>
              <td className="font-sans text-muted">Load only for images</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-5 max-w-3xl text-sm leading-6 text-muted">
        PrismML&apos;s own table shows PTQ1_0 winning decode on Ada cards (RTX
        4090: 91.1 vs 81.2 tok/s) and PQ2_0 winning prompt processing everywhere
        (4090: 3124 vs 1645 tok/s). A 4080 Super has the same architecture with
        less bandwidth (736 GB/s vs 1008 GB/s). Expect roughly two-thirds of
        4090 decode, so about 60–70 tok/s interactive if thinking is capped.
        Thinking tokens are usually the bulk of wall-clock time, not matrix
        math.
      </p>
    </section>
  )
}

function HardRules() {
  return (
    <section id="rules" className="mt-16">
      <h2 className="font-display text-3xl">Hard rules agents keep missing</h2>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Rule title="Use the PrismML llama.cpp fork">
          Bonsai 2 stores weights in a rotated basis. The runtime must apply a
          Walsh–Hadamard transform on activations. That is in{" "}
          <a href={LINKS.fork} className="text-moss">
            PrismML-Eng/llama.cpp
          </a>{" "}
          (<span className="font-mono">prism</span> branch, release{" "}
          <span className="font-mono">prism-b10658</span> or newer), not in
          ggml-org/llama.cpp.
        </Rule>
        <Rule title="Do not load this on stock binaries">
          <span className="font-mono">PQ2_0</span> and{" "}
          <span className="font-mono">PTQ1_0</span> are refused by mainline. A{" "}
          <span className="font-mono">Q2_0</span> file loads with no warning and
          emits gibberish. PrismML keeps that band in a separate -dev repo for a
          reason. If output is nonsense, check the binary first.
        </Rule>
        <Rule title="Ollama, vLLM, and LM Studio GGUF are the wrong stack">
          Current Ollama and other apps that bundle stock llama.cpp cannot run
          Ternary Bonsai 2. vLLM does not consume these GGUF types. LM Studio
          Bonsai docs are MLX-on-Apple-Silicon only. On NVIDIA, use the demo
          repo or the fork binaries.
        </Rule>
        <Rule title="Never pass bare -c 0">
          That requests the full 262,144 training context. KV is 64 KiB/token
          in FP16, so full context is tens of gigabytes. Demo scripts now pick a
          RAM-tiered default. On this card pin{" "}
          <span className="font-mono">BONSAI_CTX=32768</span> until you measure.
          Also pass <span className="font-mono">-np 1</span>: llama-server
          defaults to four unified slots, which multiplies KV by four.
        </Rule>
        <Rule title="Refuse Vulkan on an NVIDIA card">
          <span className="font-mono">start_llama_server.ps1</span> picks the
          first binary it finds: CUDA, then HIP, then Vulkan, then CPU. Windows{" "}
          <span className="font-mono">setup.ps1</span> installs Vulkan when{" "}
          <span className="font-mono">nvidia-smi</span> is missing from PATH.
          A large local model PQ2_0 prompt on Vulkan never leaves{" "}
          <span className="font-mono">Processing 0%</span>. The banner must
          print <span className="font-mono">bin\cuda\llama-server.exe</span>.
        </Rule>
        <Rule title="Do not load decision kernel onto the 4080 Super">
          decision kernel is Apache 2.0 ModernBERT on CPU (
          <span className="font-mono">CUDA_VISIBLE_DEVICES=-1</span>, port 18081)
          so the large local model keeps the GPU. Putting a second large model next to Bonsai
          would OOM the card. decision kernel is a decision engine, not the orchestrator.
        </Rule>
        <Rule title="Pass --agent or the model denies it is local">
          Inference already runs on your GPU. The built-in chat UI still injects
          a browser-sandbox system prompt unless llama-server is started with{" "}
          <span className="font-mono">--agent</span>. That enables local
          read/write/shell tools and CORS-locks to localhost. Also replace the
          demo web UI config so Hugging Face and DeepWiki MCP stay off. Start a
          new chat after restarting — the old thread keeps the sandbox prompt.
        </Rule>
      </div>
    </section>
  )
}

function Rule({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <article className="hud-panel hud-brackets p-5">
      <h3 className="font-display text-xl tracking-wide">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{children}</p>
    </article>
  )
}

function StuckHang() {
  return (
    <section
      id="stuck"
      className="mt-16 hud-panel hud-brackets border-copper/80 bg-copper/10 p-5 md:p-7"
    >
      <p className="font-mono text-[11px] tracking-[0.18em] text-copper uppercase">
        Windows hang
      </p>
      <h2 className="font-display mt-1 text-3xl">
        Processing 0% means Vulkan, not a dead model
      </h2>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
        If the built-in chat sits at Processing 0% after a short prompt, the
        server already loaded. Prefill never reports progress. On a 4080 Super
        the log almost always shows{" "}
        <span className="font-mono text-paper">bin\vulkan\llama-server.exe</span>
        , a huge <span className="font-mono text-paper">BONSAI_CTX</span> (77K
        is a common self-set value), and{" "}
        <span className="font-mono text-paper">n_slots = 4</span>. Vulkan pages
        that KV into system RAM instead of CUDA-OOMing, so the UI never moves.
        <span className="font-mono"> --reasoning-budget 8192</span> is
        irrelevant until the first token appears.{" "}
        <span className="font-mono">start_llama_server.ps1</span> also ignores{" "}
        <span className="font-mono">BONSAI_GGUF</span> — it loads{" "}
        <span className="font-mono">models\bonsai2-gguf\27B</span> and prefers
        PQ2_0.
      </p>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
        <li>Ctrl+C the hung server.</li>
        <li>Paste the PowerShell block. It installs CUDA llama-server and restarts at 32K with one slot.</li>
        <li>
          The next banner must print{" "}
          <span className="font-mono text-paper">bin\cuda\llama-server.exe</span>
          . If it still says Vulkan, stop.
        </li>
        <li>Smoke-test with thinking off before opening the web UI again.</li>
      </ol>
      <div className="mt-6">
        <ShellTabs
          defaultId="powershell"
          panes={[
            { id: "powershell", label: "PowerShell recovery", code: CUDA_RECOVERY_PS },
            { id: "cmd", label: "Windows CMD", code: CUDA_RECOVERY_CMD },
            { id: "smoke", label: "Smoke test", code: SMOKE_WIN },
          ]}
        />
      </div>
    </section>
  )
}

function CommandPlan({
  settings,
  commands,
}: {
  settings: PlannerSettings
  commands: ReturnType<typeof buildCommands>
}) {
  return (
    <section id="commands" className="mt-10 hud-panel hud-brackets border-moss/30 bg-ink-2/40 p-5 md:p-7">
      <p className="font-mono text-[11px] tracking-[0.18em] text-moss uppercase">
        Commands for this plan
      </p>
      <h2 className="font-display mt-1 text-3xl">Copy these for the machine or an agent</h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        {planSummary(settings)}. The URL query string tracks the same knobs so
        you can paste this page into a chat and keep the plan.
      </p>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 font-display text-xl">Install weights</h3>
          <ShellTabs
            defaultId="cmd"
            panes={[
              { id: "cmd", label: "Windows CMD", code: commands.cmdInstall },
              { id: "powershell", label: "PowerShell", code: commands.windowsInstall },
              { id: "bash", label: "Linux / WSL", code: commands.linuxInstall },
            ]}
          />
        </div>
        <div>
          <h3 className="mb-2 font-display text-xl">Start the server</h3>
          <ShellTabs
            defaultId="cmd"
            panes={[
              { id: "cmd", label: "Windows CMD", code: commands.cmdStart },
              { id: "powershell", label: "PowerShell", code: commands.psStart },
              { id: "bash", label: "Linux / WSL", code: commands.linuxStart },
            ]}
          />
        </div>
      </div>
    </section>
  )
}

function Setup({
  settings,
  commands,
}: {
  settings: PlannerSettings
  commands: ReturnType<typeof buildCommands>
}) {
  const packing = PACKINGS[settings.packing]
  const ctxLabel = `${Math.round(settings.ctx / 1024)}K`
  const thinkLabel =
    settings.reasoningBudget < 0
      ? "unlimited thinking"
      : settings.reasoningBudget === 0
        ? "thinking off"
        : `a ${settings.reasoningBudget}-token thinking cap`
  const visionBlurb =
    settings.mmproj === "off"
      ? "Skip the mmproj; this plan is text-only."
      : settings.mmproj === "cpu"
        ? `Download ${FILES.mmproj} and keep it in system RAM.`
        : `Download ${FILES.mmproj} and offload it to the GPU.`

  return (
    <section id="setup" className="mt-16">
      <h2 className="font-display text-3xl">Install the workers on the 4080 Super</h2>
      <p className="mt-3 max-w-3xl text-muted leading-7">
        On the GPU machine, <span className="font-mono">./setup</span> then{" "}
        <span className="font-mono">./deploy</span> is enough. Setup reads
        nvidia-smi, installs Node/Git/Python only if they are missing, writes{" "}
        <span className="font-mono">.env</span>, and pulls CUDA llama-server
        plus PTQ1_0 only when those files are not already on disk. Rerun is
        cheap. The steps below are what that command does, and how to
        override the planner:{" "}
        <span className="font-mono text-paper">{planSummary(settings)}</span>.
      </p>

      <ol className="mt-8 space-y-10">
        <Step n="01" title="Confirm the GPU, driver, and disk">
          <p>
            You want the discrete RTX 4080 Super visible, a driver that can load
            CUDA 12.4 or 12.8 binaries, and about 12 GB free for weights plus
            the demo venv. 32 GB system RAM is comfortable; the launch scripts
            size context from RAM if you do not pin it.
          </p>
          <CodeBlock code={gpuCheck} />
          <p className="mt-3 text-sm text-muted">
            If <span className="font-mono">nvidia-smi</span> is missing, install
            the NVIDIA driver before anything else. You do not need a full CUDA
            toolkit unless you are compiling the fork yourself.
          </p>
        </Step>

        <Step n="02" title={`Clone the demo and download ${packing.label}`}>
          <p>
            Skip the demo default GGUF, then pull{" "}
            <span className="font-mono">{packing.file}</span>. {visionBlurb}{" "}
            <strong className="font-medium text-copper">
              Command Prompt is not bash.
            </strong>{" "}
            <span className="font-mono">VAR=value ./setup.sh</span> fails on
            Windows with &quot;not recognized as an internal or external
            command.&quot; Use the CMD or PowerShell tab. Do not re-clone if
            bonsai-2 already exists.
          </p>
          <div className="mt-4">
            <ShellTabs
              defaultId="cmd"
              panes={[
                { id: "cmd", label: "Windows CMD", code: commands.cmdInstall },
                { id: "powershell", label: "PowerShell", code: commands.windowsInstall },
                { id: "bash", label: "Linux / WSL", code: commands.linuxInstall },
              ]}
            />
          </div>
        </Step>

        <Step n="03" title={`Serve with ${ctxLabel} context and ${thinkLabel}`}>
          <p>
            Full layer offload. Flash attention is on in the demo wrappers.
            The start command below already includes the planner flags
            (context, KV, vision, speculative, thinking) and pins{" "}
            <span className="font-mono">-np 1</span>. On Windows the official
            launcher ignores <span className="font-mono">BONSAI_GGUF</span> —
            files must live in{" "}
            <span className="font-mono">models\bonsai2-gguf\27B</span>. The
            banner must print <span className="font-mono">bin\cuda</span>, not{" "}
            <span className="font-mono">bin\vulkan</span>.{" "}
            <span className="font-mono">--agent</span> is required so the model
            does not claim it is a browser-only session. Start a new chat after
            you add that flag.
          </p>
          <ShellTabs
            defaultId="cmd"
            panes={[
              { id: "cmd", label: "Windows CMD", code: commands.cmdStart },
              { id: "powershell", label: "PowerShell", code: commands.psStart },
              { id: "bash", label: "Linux / WSL", code: commands.linuxStart },
            ]}
          />
        </Step>

        <Step n="04" title="Smoke-test the OpenAI endpoint">
          <p>
            Bind stays on 127.0.0.1. Any non-empty API key works; the server
            does not check it. Disable thinking for the probe so you are timing
            decode, not a chain of thought.
          </p>
          <ShellTabs
            defaultId="cmd"
            panes={[
              { id: "cmd", label: "Windows CMD", code: SMOKE_WIN },
              { id: "bash", label: "curl (Unix)", code: SMOKE_UNIX },
            ]}
          />
          <p className="mt-3 text-sm text-muted">
            Then open{" "}
            <span className="font-mono">http://127.0.0.1:8080</span> for the
            built-in chat. The lightbulb picker overrides the server thinking
            default per browser — if replies stay slow after{" "}
            <span className="font-mono">BONSAI_THINKING=0</span>, that picker is
            why.
          </p>
        </Step>

        <Step n="05" title="Optional knobs are in the planner">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
            <li>
              Toggle packing, context, KV4, vision, speculative decode, and
              thinking in the VRAM planner. Steps 02–03 rewrite immediately.
            </li>
            <li>
              100K context still fits PTQ1_0 with FP16 KV if the display is not
              hogging VRAM. Full 262K needs KV4.
            </li>
            <li>
              Speculative decoding is a CUDA win and disables prompt-cache
              reuse. Leave it off for multi-turn agent UIs.
            </li>
            <li>
              Images are uncapped on CUDA. Fine for OCR. Large photos cost
              vision tokens on the first turn; the prompt cache makes follow-ups
              cheap.
            </li>
          </ul>
        </Step>

        <Step n="06" title="Let AGInt orchestrate decision kernel and Bonsai">
          <p>
            decision kernel answers typed questions (route / score / yes-no) in tens of
            milliseconds and cannot write a reply. Bonsai 2 does the opposite
            on this GPU, with <span className="font-mono">--agent</span> as the
            generation harness. AGInt is the orchestrator: it asks decision kernel for a
            job list, dispatches workers, and compiles one answer. The AGInt
            console exposes{" "}
            <span className="font-mono">/handoff/route</span> while you browse.
            On the GPU machine, everything lives in{" "}
            <span className="font-mono">Developer\AGInt</span>: this program,
            decision kernel, and <span className="font-mono">bonsai-2</span> with the
            large local model weights. Run{" "}
            <span className="font-mono">./deploy</span> there (not inside
            a leftover Developer\Bonsai-demo). The hub on{" "}
            <span className="font-mono">:8080</span> classifies with decision kernel (
            <span className="font-mono">:18081</span>) automatically.
            Destructive shell prompts are
            blocked before they reach llama-server. Mixed prompts (classify,
            then write) run both workers. Try it live in{" "}
            <a href="#chat" className="text-moss">
              hub chat
            </a>
            .
          </p>
        </Step>
      </ol>
    </section>
  )
}

function Step({
  n,
  title,
  children,
}: {
  n: string
  title: string
  children: ReactNode
}) {
  return (
    <li className="grid gap-4 md:grid-cols-[5.5rem_1fr]">
      <div className="font-mono text-sm text-moss">{n}</div>
      <div>
        <h3 className="font-display text-2xl">{title}</h3>
        <div className="mt-3 space-y-3 text-[15px] leading-7">{children}</div>
      </div>
    </li>
  )
}

function Serve() {
  return (
    <section id="serve" className="mt-16">
      <h2 className="font-display text-3xl">Wire it into tools</h2>
      <p className="mt-3 max-w-3xl text-muted leading-7">
        After <span className="font-mono">./deploy</span>, decision kernel sits in
        front of{" "}
        <span className="font-mono text-paper">http://127.0.0.1:8080/v1</span>.
        Chat, curl, and OpenAI clients keep that URL; classification is
        automatic. Raw llama-server is on :18080. Sampling for thinking mode:
        temperature 1.0, top_p 0.95, top_k 20. For instruct with thinking off:
        temperature 0.7, top_p 0.80, presence_penalty 1.5. Do not bind to
        0.0.0.0 unless the machine is on a trusted network.
      </p>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <article className="hud-panel hud-brackets p-4">
          <h3 className="font-display text-xl tracking-wide">Open WebUI</h3>
          <p className="mt-2 text-sm leading-6 text-muted">
            Re-run setup without the skip flags, then{" "}
            <span className="font-mono">./scripts/start_openwebui.sh</span>. UI
            on :9090 so it does not collide with llama-server on :8080.
          </p>
        </article>
        <article className="hud-panel hud-brackets p-4">
          <h3 className="font-display text-xl tracking-wide">Hermes / OpenClaw</h3>
          <p className="mt-2 text-sm leading-6 text-muted">
            Point the OpenAI-compatible client at{" "}
            <span className="font-mono">http://127.0.0.1:8080/v1</span> after
            deploy so decision kernel classifies first. Native{" "}
            <span className="font-mono">tool_calls</span> still hit Bonsai when
            the server was started with <span className="font-mono">--agent</span>.
          </p>
        </article>
        <article className="hud-panel hud-brackets p-4">
          <h3 className="font-display text-xl tracking-wide">Build from source</h3>
          <p className="mt-2 text-sm leading-6 text-muted">
            Only if no prebuilt matches.{" "}
            <span className="font-mono">./scripts/build_cuda_linux.sh</span>. On
            16 GB VRAM the script should cap compile at -j 2. Target sm_89 for
            Ada.
          </p>
        </article>
      </div>
    </section>
  )
}

function Skills() {
  return (
    <section id="skills" className="mt-16">
      <h2 className="font-display text-3xl">Skills that should guide agents</h2>
      <p className="mt-3 max-w-3xl text-muted leading-7">
        Generic local-LLM skills will happily install Ollama and a Q4_K_M GGUF.
        That is correct for most models and wrong here. This repo ships Bonsai 2
        + decision kernel skills that override those defaults, plus a mobile UI router
        distilled from Expo, Appllama, Emil Kowalski, Vercel RN, and SwiftUI
        Pro packs.
      </p>
      <div className="mt-6">
        <SkillSurvey />
      </div>
      <p className="mt-6 text-sm text-muted">
        App skills live under{" "}
        <span className="font-mono text-paper">skills/</span>. Cursor agent
        skills are the same folders via{" "}
        <span className="font-mono text-paper">.cursor/skills/</span> symlinks
        <span className="font-mono text-paper">agint-hub-ui</span>,{" "}
        <span className="font-mono text-paper">run-bonsai2</span>,{" "}
        <span className="font-mono text-paper">kernel-bonsai-handoff</span>,{" "}
        <span className="font-mono text-paper">mobile-ui-agent</span>,{" "}
        <span className="font-mono text-paper">agint-loop-discover</span>). Copy any
        of them to{" "}
        <span className="font-mono text-paper">~/.cursor/skills/</span> for
        every workspace.
      </p>
    </section>
  )
}

function Fix() {
  return (
    <section id="fix" className="mt-16">
      <h2 className="font-display text-3xl">If it fails</h2>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-muted">
            <tr className="border-b border-line">
              <th className="py-2 font-medium">Symptom</th>
              <th className="py-2 font-medium">Likely cause</th>
              <th className="py-2 font-medium">Fix</th>
            </tr>
          </thead>
          <tbody className="text-muted">
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                Model says it is a browser session, not local
              </td>
              <td>
                Web UI sandbox prompt. llama-server started without --agent
              </td>
              <td>
                Ctrl+C. Restart with --agent and empty MCP config. Open a new
                chat. Keep --host 127.0.0.1.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                Processing 0% / &quot;are you connected?&quot; never replies
              </td>
              <td>
                Vulkan binary, 4 default slots, and a huge context (often 77K)
              </td>
              <td>
                Ctrl+C. Install CUDA llama-server. Restart with BONSAI_CTX=32768
                and -np 1. See #stuck.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">Unknown type PQ2_0 / PTQ1_0</td>
              <td>Stock llama.cpp</td>
              <td>Use PrismML binaries prism-b10658+</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">Fluent gibberish</td>
              <td>Q2_0 loaded without Hadamard runtime</td>
              <td>Stop. Switch binary. Do not tune sampling.</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">OOM at start or first prompt</td>
              <td>Context too large, or -c 0</td>
              <td>BONSAI_CTX=8192, then 32768. Try KV4.</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">Slow replies, GPU is busy</td>
              <td>Unlimited thinking</td>
              <td>Reasoning effort Medium, or --reasoning-budget 2048</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">Layers not on GPU</td>
              <td>CPU build, or -ngl 0</td>
              <td>Load log must show all layers offloaded. -ngl 99</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">Port 8080 in use</td>
              <td>Another llama-server / Open WebUI</td>
              <td>kill the process, or pass --port 8090</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                BONSAI_SKIP_GGUF is not recognized
              </td>
              <td>Bash env prefix pasted into Windows CMD</td>
              <td>Use setup.ps1 with set / $env: — never ./setup.sh in cmd.exe</td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                ./deploy is not recognized
              </td>
              <td>
                Ran it inside the bonsai-2 clone, or from a leftover
                Developer\Bonsai-demo. PrismML does not ship that file.
              </td>
              <td>
                Move everything into %USERPROFILE%\Developer\AGInt
                (.\scripts\install-agint.ps1). That relocates the runtime to
                AGInt\bonsai-2. Then ./deploy from AGInt.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                spawn EINVAL after Waiting for Bonsai
              </td>
              <td>
                Node 20+ on Windows. Hidden console plus inherit stdio, or
                spawning npm.cmd without a shell.
              </td>
              <td>
                git pull in Developer\AGInt, then ./deploy again. Deploy now
                starts powershell.exe and node directly.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                ./setup prints its own source / &quot;weights is not recognized&quot;
              </td>
              <td>
                PowerShell 5.1. UTF-8 em-dash inside a double-quoted string is
                read as a closing quote
              </td>
              <td>
                git pull in Developer\AGInt, then ./setup again. Windows scripts
                are ASCII-only.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                Agent does not know decision kernel / searches bonsai-2 for CLASSIFIER
              </td>
              <td>
                That llama.cpp window is Bonsai --agent (the harness). decision kernel is a
                CPU classifier, not a file in bonsai-2. Chat on :18080 never hits
                AGInt.
              </td>
              <td>
                git pull, ./deploy from Developer\AGInt, then chat at
                http://127.0.0.1:8080. Ask &quot;Which AI is taking this
                prompt, decision kernel or Bonsai-2?&quot; AGInt answers; Bonsai stays idle.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">Handoff always calls Bonsai</td>
              <td>
                Prompt looks like generation, or decision kernel confidence is low
              </td>
              <td>
                Start with &quot;Classify only&quot; / a yes-no. Check #orchestrator
                health chips. decision kernel is the default; hosted classifier needs HOSTED_CLASSIFIER_API_KEY.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                Classify, then generate returns 503
              </td>
              <td>AGInt routed to Bonsai but the internal llama-server is down</td>
              <td>
                ./deploy puts Bonsai on :18080 and decision kernel on :18081 behind the hub on :8080. Start
                CUDA llama-server first. Classify-only tickets still work
                without it.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                Browser does not open the orchestrator
              </td>
              <td>
                Homepage policy not applied, or the browser was already open
              </td>
              <td>
                ./deploy registers Chrome/Edge/Firefox to{" "}
                http://127.0.0.1:8080/#chat. Restart the browser. Toggle it
                in ./settings.
              </td>
            </tr>
            <tr className="border-b border-line align-top">
              <td className="py-3 text-paper">
                AGInt did not start after power-on
              </td>
              <td>
                Sign-in task missing, or CUDA waiting for an interactive logon
              </td>
              <td>
                ./deploy registers a Windows AtLogOn task (not a SYSTEM boot
                service). Check Task Scheduler for AGInt, or ./settings → Start
                AGInt when this PC signs in.
              </td>
            </tr>
            <tr className="align-top">
              <td className="py-3 text-paper">
                BONSAI_GGUF is set, wrong GGUF still loads
              </td>
              <td>
                start_llama_server.ps1 ignores BONSAI_GGUF and prefers PQ2_0 in
                models\bonsai2-gguf\27B
              </td>
              <td>
                Put the file in that folder. Park PQ2_0 if you want PTQ1_0.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-sm text-muted">
        Vendor FAQ:{" "}
        <a href={LINKS.troubleshooting} className="text-moss">
          docs.prismml.com/resources/troubleshooting
        </a>
        .
      </p>
    </section>
  )
}

function Footer() {
  return (
    <footer className="mt-20 border-t border-line pt-8 text-sm text-muted">
      <p>
        On this machine,{" "}
        <span className="font-mono text-paper">Developer\AGInt</span> is the
        source of truth for local AI. Vendor references:{" "}
        <a href={LINKS.docs} className="text-moss">
          Bonsai 2 docs
        </a>
        ,{" "}
        <a href={LINKS.gguf} className="text-moss">
          GGUF model card
        </a>
        ,{" "}
        <a href={LINKS.demo} className="text-moss">
          Bonsai-demo
        </a>
        . AGInt is not affiliated with PrismML, Convai Innovations, or hosted classifier;
        commands
        were checked against those pages in September 2026. decision kernel:{" "}
        <a href={LINKS.kernel} className="text-moss">
          convaiinnovations/laya
        </a>
        .
      </p>
    </footer>
  )
}
