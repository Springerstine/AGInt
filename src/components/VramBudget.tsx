import {
  estimateVram,
  formatGb,
  VRAM_GB,
} from "../vram-estimate"
import {
  REASONING_OPTIONS,
  type MmprojMode,
  type PackingId,
  type PlannerSettings,
} from "../planner"

export function VramBudget({
  settings,
  onChange,
  variant = "docs",
  ngl,
  onNglChange,
}: {
  settings: PlannerSettings
  onChange: (patch: Partial<PlannerSettings>) => void
  /** Docs page is a full section; settings embeds inside the settings bay. */
  variant?: "docs" | "settings"
  ngl?: number
  onNglChange?: (ngl: number) => void
}) {
  const { packing, ctx, kv4, mmproj, speculative, displayReserve, reasoningBudget } =
    settings
  const budget = estimateVram(settings)

  const shell =
    variant === "settings"
      ? "hud-panel hud-brackets bg-ink-2/40 p-5 lg:col-span-2"
      : "hud-panel hud-brackets bg-panel/80 p-5 md:p-7"

  return (
    <section id="vram" className={shell}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] tracking-[0.18em] text-moss uppercase">
            4080 Super budget
          </p>
          <h2
            className={
              variant === "settings"
                ? "font-display mt-1 text-xl tracking-wide"
                : "font-display mt-1 text-3xl font-medium tracking-tight"
            }
          >
            {variant === "settings" ? "VRAM planner" : "16 GB VRAM planner"}
          </h2>
        </div>
        <p
          className={`rounded-sm px-3 py-1 font-mono text-xs ${
            budget.status === "ok"
              ? "bg-moss/15 text-moss"
              : budget.status === "tight"
                ? "bg-warn/15 text-warn"
                : "bg-bad/15 text-bad"
          }`}
        >
          {budget.status === "ok" && "fits with headroom"}
          {budget.status === "tight" && "fits, little slack"}
          {budget.status === "over" && "likely OOM"}
        </p>
      </div>

      <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
        {variant === "settings" ? (
          <>
            Weights stay packed. The KV cache is what grows. Context, KV4, GPU
            layers, and thinking write to <span className="font-mono">.env</span>{" "}
            on Apply changes (restarts Bonsai). Packing, vision, speculative, and
            display reserve update this estimate only.
          </>
        ) : (
          <>
            Weights stay packed. The KV cache is what grows. Change packing,
            context, vision, KV, speculative decode, and thinking here — the
            install and serve commands below rewrite to match, including what you
            copy for an agent. Commands pin <span className="font-mono">-np 1</span>{" "}
            so this budget is one slot, not the server default of four.
          </>
        )}
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <label className="block text-sm">
          <span className="text-muted">Packing</span>
          <select
            className="mt-1 w-full rounded-lg border border-line bg-ink-2 px-3 py-2 font-mono text-sm"
            value={packing}
            onChange={(e) => onChange({ packing: e.target.value as PackingId })}
          >
            <option value="PTQ1_0">PTQ1_0 — 5.95 GB, Ada decode pick</option>
            <option value="PQ2_0">PQ2_0 — 7.21 GB, faster prefill</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-muted">Vision projector</span>
          <select
            className="mt-1 w-full rounded-lg border border-line bg-ink-2 px-3 py-2 font-mono text-sm"
            value={mmproj}
            onChange={(e) => onChange({ mmproj: e.target.value as MmprojMode })}
          >
            <option value="gpu">GPU — images fast, −0.63 GB</option>
            <option value="cpu">CPU — BONSAI_MMPROJ_CPU=1</option>
            <option value="off">Off — text only, do not load mmproj</option>
          </select>
        </label>
      </div>

      <label className="mt-5 block text-sm">
        <span className="flex justify-between text-muted">
          <span>Context</span>
          <span className="font-mono text-paper">{ctx.toLocaleString()} tokens</span>
        </span>
        <input
          type="range"
          min={4096}
          max={262144}
          step={4096}
          value={ctx}
          onChange={(e) => onChange({ ctx: Number(e.target.value) })}
          className="mt-2 w-full accent-moss"
        />
        <div className="mt-1 flex justify-between font-mono text-[11px] text-muted">
          <span>4K</span>
          <span>32K</span>
          <span>128K</span>
          <span>262K</span>
        </div>
      </label>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <label className="block text-sm">
          <span className="text-muted">Thinking budget</span>
          <select
            className="mt-1 w-full rounded-lg border border-line bg-ink-2 px-3 py-2 font-mono text-sm"
            value={reasoningBudget}
            onChange={(e) => onChange({ reasoningBudget: Number(e.target.value) })}
          >
            {REASONING_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {onNglChange !== undefined && ngl !== undefined ? (
          <label className="block text-sm">
            <span className="text-muted">GPU layers (-ngl)</span>
            <input
              type="number"
              min={0}
              max={99}
              className="mt-1 w-full rounded-lg border border-line bg-ink-2 px-3 py-2 font-mono text-sm"
              value={ngl}
              onChange={(e) => onNglChange(Number(e.target.value))}
            />
          </label>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={kv4}
            onChange={(e) => onChange({ kv4: e.target.checked })}
            className="accent-moss"
          />
          4-bit KV cache (BONSAI_KV4=1)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={speculative}
            onChange={(e) => onChange({ speculative: e.target.checked })}
            className="accent-moss"
          />
          Speculative drafter (~0.6 GB)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={displayReserve}
            onChange={(e) => onChange({ displayReserve: e.target.checked })}
            className="accent-moss"
          />
          Reserve 0.6 GB for the display
        </label>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
        <Stat label="Weights" value={formatGb(budget.weights)} />
        <Stat label="Vision on GPU" value={formatGb(budget.vision)} />
        <Stat label="Runtime overhead" value={formatGb(budget.overhead)} />
        <Stat label="KV cache" value={formatGb(budget.kv)} />
        <Stat label="Drafter" value={formatGb(budget.drafter)} />
        <Stat label="Display reserve" value={formatGb(budget.desktop)} />
      </dl>

      <div className="mt-5">
        <div className="mb-2 flex justify-between text-sm">
          <span className="text-muted">Estimated peak</span>
          <span className="font-mono">
            {formatGb(budget.total)} / {VRAM_GB} GB
          </span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-ink-2">
          <div
            className={`h-full ${
              budget.status === "ok"
                ? "bg-moss"
                : budget.status === "tight"
                  ? "bg-warn"
                  : "bg-bad"
            }`}
            style={{ width: `${Math.min(100, (budget.total / VRAM_GB) * 100)}%` }}
          />
        </div>
      </div>

      <p className="mt-4 text-sm leading-6 text-muted">
        Headroom {formatGb(budget.headroom)}. At this packing and KV setting the
        card can hold about{" "}
        <span className="font-mono text-paper">{budget.maxCtx.toLocaleString()}</span>{" "}
        tokens before it is out of VRAM.
      </p>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-ink-2/70 px-3 py-2">
      <dt className="text-[11px] tracking-wide text-muted uppercase">{label}</dt>
      <dd className="mt-1 font-mono text-sm">{value}</dd>
    </div>
  )
}
