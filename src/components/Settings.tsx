import { useEffect, useMemo, useRef, useState } from "react"
import {
  DEFAULT_PLANNER,
  type MmprojMode,
  type PackingId,
  type PlannerSettings,
} from "../planner"
import type { SettingsPatch, SettingsView } from "../settings-types.ts"
import { VramBudget } from "./VramBudget"

type VramPreview = {
  packing: PackingId
  mmproj: MmprojMode
  speculative: boolean
  displayReserve: boolean
}

const empty: SettingsView = {
  ctx: 32768,
  ngl: 99,
  kv4: false,
  reasoningBudget: 2048,
  host: "127.0.0.1",
  publicPort: 8080,
  internalPort: 18080,
  consolePort: 43173,
  classifierBackend: "local",
  hostedClassifierModel: "jev-latest",
  hostedClassifierKeySet: false,
  hostedClassifierKeyMasked: "",
  agentTools: true,
  autostart: false,
  browserHome: false,
  loopGate: true,
  loopVerify: true,
  loopSchedule: false,
  maxAgentTurns: 12,
  maxWallClockSec: 600,
  hubLan: false,
  hubAuth: false,
  hubTls: false,
  hubUrl: "http://127.0.0.1:8080",
  tlsFingerprint: "",
  homeEnabled: false,
  haUrl: "",
  haTokenSet: false,
  restartHint: "",
}

const COMPARE_KEYS: (keyof SettingsView)[] = [
  "ctx",
  "ngl",
  "kv4",
  "reasoningBudget",
  "host",
  "publicPort",
  "internalPort",
  "consolePort",
  "classifierBackend",
  "hostedClassifierModel",
  "agentTools",
  "autostart",
  "browserHome",
  "loopGate",
  "loopVerify",
  "loopSchedule",
  "maxAgentTurns",
  "maxWallClockSec",
  "hubLan",
  "homeEnabled",
  "haUrl",
]

function isSecretDraft(value: string) {
  const trimmed = value.trim()
  return Boolean(trimmed) && !trimmed.includes("…") && !trimmed.includes("•")
}

function settingsDirty(
  data: SettingsView | null,
  draft: SettingsView,
  keyDraft: string,
  haTokenDraft: string,
) {
  if (!data) return false
  for (const key of COMPARE_KEYS) {
    if (data[key] !== draft[key]) return true
  }
  if (isSecretDraft(keyDraft)) return true
  if (isSecretDraft(haTokenDraft)) return true
  return false
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="text-sm text-paper">{label}</span>
      {hint ? <span className="mt-0.5 block text-xs text-muted">{hint}</span> : null}
      <div className="mt-2">{children}</div>
    </label>
  )
}

const inputClass =
  "w-full rounded-sm border border-line bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none focus:border-moss/50"

const NOTICE_KEY = "agint-settings-notice"

async function waitForHubBack(timeoutMs = 180_000) {
  const start = Date.now()
  // Brief pause so the old process can drop the port.
  await new Promise((resolve) => window.setTimeout(resolve, 1500))
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch("/handoff/settings", {
        credentials: "include",
        signal: AbortSignal.timeout(2500),
      })
      if (res.ok) return true
    } catch {
      /* still restarting */
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1500))
  }
  return false
}

export function SettingsPanel() {
  const [data, setData] = useState<SettingsView | null>(null)
  const [draft, setDraft] = useState<SettingsView>(empty)
  const [keyDraft, setKeyDraft] = useState("")
  const [haTokenDraft, setHaTokenDraft] = useState("")
  const [vramPreview, setVramPreview] = useState<VramPreview>({
    packing: DEFAULT_PLANNER.packing,
    mmproj: DEFAULT_PLANNER.mmproj,
    speculative: DEFAULT_PLANNER.speculative,
    displayReserve: DEFAULT_PLANNER.displayReserve,
  })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(NOTICE_KEY)
    } catch {
      return null
    }
  })
  const [saving, setSaving] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const statusRef = useRef<HTMLParagraphElement>(null)

  const dirty = useMemo(
    () => settingsDirty(data, draft, keyDraft, haTokenDraft),
    [data, draft, keyDraft, haTokenDraft],
  )

  const plannerSettings: PlannerSettings = useMemo(
    () => ({
      packing: vramPreview.packing,
      ctx: draft.ctx,
      kv4: draft.kv4,
      mmproj: vramPreview.mmproj,
      speculative: vramPreview.speculative,
      displayReserve: vramPreview.displayReserve,
      reasoningBudget: draft.reasoningBudget,
    }),
    [draft.ctx, draft.kv4, draft.reasoningBudget, vramPreview],
  )

  function patchVram(next: Partial<PlannerSettings>) {
    setNotice(null)
    try {
      sessionStorage.removeItem(NOTICE_KEY)
    } catch {
      /* ignore */
    }
    if (
      next.ctx !== undefined ||
      next.kv4 !== undefined ||
      next.reasoningBudget !== undefined
    ) {
      setDraft((current) => ({
        ...current,
        ...(next.ctx !== undefined ? { ctx: next.ctx } : null),
        ...(next.kv4 !== undefined ? { kv4: next.kv4 } : null),
        ...(next.reasoningBudget !== undefined
          ? { reasoningBudget: next.reasoningBudget }
          : null),
      }))
    }
    if (
      next.packing !== undefined ||
      next.mmproj !== undefined ||
      next.speculative !== undefined ||
      next.displayReserve !== undefined
    ) {
      setVramPreview((current) => ({
        ...current,
        ...(next.packing !== undefined ? { packing: next.packing } : null),
        ...(next.mmproj !== undefined ? { mmproj: next.mmproj } : null),
        ...(next.speculative !== undefined ? { speculative: next.speculative } : null),
        ...(next.displayReserve !== undefined
          ? { displayReserve: next.displayReserve }
          : null),
      }))
    }
  }

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => {
      setNotice(null)
      try {
        sessionStorage.removeItem(NOTICE_KEY)
      } catch {
        /* ignore */
      }
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    let cancelled = false
    void fetch("/handoff/settings", { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Settings HTTP ${res.status}`)
        return (await res.json()) as SettingsView
      })
      .then((view) => {
        if (cancelled) return
        setData(view)
        setDraft(view)
        setKeyDraft(view.hostedClassifierKeyMasked)
        setHaTokenDraft(view.haTokenSet ? "•••• stored" : "")
        setError(null)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load settings.")
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  function patch(next: Partial<SettingsView>) {
    setNotice(null)
    try {
      sessionStorage.removeItem(NOTICE_KEY)
    } catch {
      /* ignore */
    }
    setDraft((current) => ({ ...current, ...next }))
  }

  async function applyChanges() {
    setSaving(true)
    setError(null)
    setNotice(null)
    const body: SettingsPatch & { restart: true } = {
      ctx: draft.ctx,
      ngl: draft.ngl,
      kv4: draft.kv4,
      reasoningBudget: draft.reasoningBudget,
      host: draft.host,
      publicPort: draft.publicPort,
      internalPort: draft.internalPort,
      consolePort: draft.consolePort,
      classifierBackend: draft.classifierBackend,
      hostedClassifierModel: draft.hostedClassifierModel,
      agentTools: draft.agentTools,
      autostart: draft.autostart,
      browserHome: draft.browserHome,
      loopGate: draft.loopGate,
      loopVerify: draft.loopVerify,
      loopSchedule: draft.loopSchedule,
      maxAgentTurns: draft.maxAgentTurns,
      maxWallClockSec: draft.maxWallClockSec,
      hubLan: draft.hubLan,
      homeEnabled: draft.homeEnabled,
      haUrl: draft.haUrl,
      restart: true,
    }
    if (isSecretDraft(keyDraft)) {
      body.hostedClassifierKey = keyDraft.trim()
    }
    if (isSecretDraft(haTokenDraft)) {
      body.haToken = haTokenDraft.trim()
    }
    try {
      const res = await fetch("/handoff/settings", {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      const json = (await res.json()) as {
        settings?: SettingsView
        notes?: string[]
        restarting?: boolean
        error?: { message?: string }
      }
      if (!res.ok) throw new Error(json.error?.message ?? `Save HTTP ${res.status}`)
      if (json.settings) {
        setData(json.settings)
        setDraft(json.settings)
        setKeyDraft(json.settings.hostedClassifierKeyMasked)
        setHaTokenDraft(json.settings.haTokenSet ? "•••• stored" : "")
      }

      if (json.restarting) {
        setRestarting(true)
        const msg =
          (json.notes ?? []).join(" ") ||
          "Saved. Restarting AGInt so VRAM and hub settings take effect…"
        setNotice(msg)
        const back = await waitForHubBack()
        if (back) {
          const done = "AGInt restarted. Settings are live."
          try {
            sessionStorage.setItem(NOTICE_KEY, done)
          } catch {
            /* ignore */
          }
          window.location.reload()
          return
        }
        setRestarting(false)
        setError(
          "Settings were saved, but the hub did not come back. Check the deploy terminal or run ./deploy.",
        )
        return
      }

      const saved =
        (json.notes ?? []).join(" ") ||
        "Saved. Restart was skipped — run ./deploy for VRAM/port changes."
      try {
        sessionStorage.setItem(NOTICE_KEY, saved)
      } catch {
        /* ignore */
      }
      setNotice(saved)
      requestAnimationFrame(() => {
        statusRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Apply failed.")
      setRestarting(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section id="settings" className="mt-8 scroll-mt-24">
      <p className="font-mono text-[11px] tracking-[0.18em] text-copper uppercase">
        This machine
      </p>
      <h2 className="font-display mt-1 text-3xl">Settings</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
        Change hub network access, orchestrator ports, decision kernel, VRAM, and agent tools.
        Phones join via Settings → Devices with a pairing code. Open{" "}
        <span className="font-mono">https://agint.local</span> on the LAN when Hub
        LAN is enabled.
      </p>

      {!data && !error ? (
        <p className="mt-4 text-sm text-muted">Loading this PC&apos;s settings…</p>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <article className="hud-panel hud-brackets bg-ink-2/40 p-5 lg:col-span-2">
          <h3 className="font-display text-xl tracking-wide">Network</h3>
          <p className="mt-2 text-xs leading-5 text-muted">
            Hub LAN binds the front door on all interfaces, turns on HTTPS + device
            pairing, and advertises <span className="font-mono">agint.local</span>.
            Bonsai and decision kernel stay on loopback.
          </p>
          <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.hubLan}
                onChange={(event) => patch({ hubLan: event.target.checked })}
              />
              <span>
                Hub LAN — phone access via{" "}
                <span className="font-mono">https://agint.local</span> (no
                port when bound on 443; pairing required). Apply changes restarts
                AGInt; Windows may need an elevated terminal to bind 443.
              </span>
            </label>
            <div>
              <p className="text-paper">Hub URL</p>
              <p className="mt-1 break-all font-mono text-[12px] text-moss">
                {draft.hubUrl || "—"}
              </p>
              <p className="mt-3 text-paper">TLS fingerprint (SHA-256)</p>
              <p className="mt-1 break-all font-mono text-[11px] text-muted">
                {draft.tlsFingerprint || "Generated on next restart with TLS"}
              </p>
              <p className="mt-2 text-xs text-muted">
                Auth {draft.hubAuth ? "on" : "off"} · TLS {draft.hubTls ? "on" : "off"}
              </p>
            </div>
          </div>
        </article>

        <article className="hud-panel hud-brackets bg-ink-2/40 p-5">
          <h3 className="font-display text-xl">Orchestrator</h3>
          <div className="mt-4 grid gap-4">
            <Field
              label="Bind host"
              hint="Prefer the Hub LAN toggle. Manual 0.0.0.0 without pairing is unsafe."
            >
              <input
                className={inputClass}
                value={draft.host}
                onChange={(event) => patch({ host: event.target.value })}
              />
            </Field>
            <Field label="Public hub port" hint="Loopback HTTP default 8080. With Hub LAN: 443 preferred, falls back to 8443.">
              <input
                className={inputClass}
                type="number"
                value={draft.publicPort}
                onChange={(event) => patch({ publicPort: Number(event.target.value) })}
              />
            </Field>
            <Field label="Bonsai internal port">
              <input
                className={inputClass}
                type="number"
                value={draft.internalPort}
                onChange={(event) => patch({ internalPort: Number(event.target.value) })}
              />
            </Field>
            <Field label="Console mirror port" hint="Loopback docs mirror only.">
              <input
                className={inputClass}
                type="number"
                value={draft.consolePort}
                onChange={(event) => patch({ consolePort: Number(event.target.value) })}
              />
            </Field>
          </div>
        </article>

        <article className="hud-panel hud-brackets bg-ink-2/40 p-5">
          <h3 className="font-display text-xl">decision kernel (System 1)</h3>
          <div className="mt-4 grid gap-4">
            <Field
              label="Classifier backend"
              hint="decision kernel is the default: Apache 2.0 ModernBERT on CPU so the large local model keeps the GPU. A similar hosted classifier remains an optional fallback."
            >
              <select
                className={inputClass}
                value={draft.classifierBackend}
                onChange={(event) => patch({ classifierBackend: event.target.value })}
              >
                <option value="auto">auto (decision kernel, then hosted classifier, then mock)</option>
                <option value="local">decision kernel on CPU (convaiinnovations/laya)</option>
                <option value="hosted">hosted classifier hosted API (optional)</option>
                <option value="mock">heuristic mock</option>
              </select>
            </Field>
            <Field
              label="hosted classifier API key"
              hint={
                draft.hostedClassifierKeySet
                  ? "Key is set. Paste a new one to replace it."
                  : "Optional. Unused unless backend is hosted, or auto if decision kernel is down."
              }
            >
              <input
                className={inputClass}
                type="password"
                autoComplete="off"
                placeholder={draft.hostedClassifierKeySet ? "•••• stored" : "tsk_…"}
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
              />
            </Field>
            <Field label="Model">
              <input
                className={inputClass}
                value={draft.hostedClassifierModel}
                onChange={(event) => patch({ hostedClassifierModel: event.target.value })}
              />
            </Field>
          </div>
        </article>

        <VramBudget
          variant="settings"
          settings={plannerSettings}
          onChange={patchVram}
          ngl={draft.ngl}
          onNglChange={(ngl) => patch({ ngl })}
        />

        <article className="hud-panel hud-brackets bg-ink-2/40 p-5">
          <h3 className="font-display text-xl">Agents and this PC</h3>
          <div className="mt-4 grid gap-4 text-sm">
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.agentTools}
                onChange={(event) => patch({ agentTools: event.target.checked })}
              />
              <span>
                Local tools (<span className="font-mono">--agent</span>). Off makes the
                llama.cpp UI claim it is a browser sandbox.
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.autostart}
                onChange={(event) => patch({ autostart: event.target.checked })}
              />
              <span>
                Start AGInt when this PC signs in after power-on (Windows Task
                Scheduler / Linux autostart).
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.browserHome}
                onChange={(event) => patch({ browserHome: event.target.checked })}
              />
              <span>
                New browser windows and new tabs open the hub (
                <span className="font-mono">#chat</span>). Chrome, Edge, and Firefox
                homepage. Restart the browser after applying.
              </span>
            </label>
          </div>
        </article>

        <article className="hud-panel hud-brackets bg-ink-2/40 p-5 lg:col-span-2">
          <h3 className="font-display text-xl">Home Assistant</h3>
          <p className="mt-2 text-xs leading-5 text-muted">
            AGInt is a client and dashboard — HA stays the device hub. Create a
            Long-Lived Access Token in HA → Profile, then open{" "}
            <a href="#home" className="text-moss">
              #home
            </a>
            . The token never leaves this machine.
          </p>
          <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.homeEnabled}
                onChange={(event) => patch({ homeEnabled: event.target.checked })}
              />
              <span>
                Enable Home dashboard + <span className="font-mono">home_*</span> chat
                tools (<span className="font-mono">AGINT_HA</span>).
                <span className="mt-1 block text-xs text-muted">
                  Not <span className="font-mono">AGINT_HOME</span> — that env var is the
                  AGInt program path.
                </span>
              </span>
            </label>
            <Field
              label="HA base URL"
              hint="Example: http://homeassistant.local:8123"
            >
              <input
                className={inputClass}
                value={draft.haUrl}
                placeholder="http://homeassistant.local:8123"
                onChange={(event) => patch({ haUrl: event.target.value })}
              />
            </Field>
            <Field
              label="Long-lived access token"
              hint={
                draft.haTokenSet
                  ? "Token is stored. Paste a new one to replace it. GET never returns the raw value."
                  : "Paste the token from HA → Profile → Long-Lived Access Tokens."
              }
            >
              <input
                className={inputClass}
                type="password"
                autoComplete="off"
                placeholder={draft.haTokenSet ? "•••• stored" : "eyJ…"}
                value={haTokenDraft}
                onChange={(event) => setHaTokenDraft(event.target.value)}
              />
            </Field>
          </div>
        </article>

        <article className="hud-panel hud-brackets bg-ink-2/40 p-5 lg:col-span-2">
          <h3 className="font-display text-xl">Loop engineering</h3>
          <p className="mt-2 text-xs leading-5 text-muted">
            Objective gates, turn/wall caps, and a fresh-context verifier. See{" "}
            <span className="font-mono">STATE.md</span> /{" "}
            <span className="font-mono">VISION.md</span> and{" "}
            <span className="font-mono">./scripts/agint-loop.sh</span>.
          </p>
          <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.loopGate}
                onChange={(event) => patch({ loopGate: event.target.checked })}
              />
              <span>
                Run exit-code gates after <span className="font-mono">code</span> /{" "}
                <span className="font-mono">tools</span> generations (
                <span className="font-mono">AGINT_LOOP_GATE</span>).
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.loopVerify}
                onChange={(event) => patch({ loopVerify: event.target.checked })}
              />
              <span>
                Fresh-context verifier after gated generations (
                <span className="font-mono">AGINT_LOOP_VERIFY</span>). Failures
                block the reply when the loop gate is on.
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                checked={draft.loopSchedule}
                onChange={(event) => patch({ loopSchedule: event.target.checked })}
              />
              <span>
                Schedule overnight loop every 6h (
                <span className="font-mono">./scripts/agint-loop.sh</span> via
                cron / Task Scheduler).
              </span>
            </label>
            <Field
              label="Max agent turns"
              hint="Enforced by the hub (rejects further tool turns) and injected as a plan budget."
            >
              <input
                className={inputClass}
                type="number"
                value={draft.maxAgentTurns}
                onChange={(event) => patch({ maxAgentTurns: Number(event.target.value) })}
              />
            </Field>
            <Field label="Max wall-clock seconds" hint="Loop script and plan message budget.">
              <input
                className={inputClass}
                type="number"
                value={draft.maxWallClockSec}
                onChange={(event) => patch({ maxWallClockSec: Number(event.target.value) })}
              />
            </Field>
          </div>
        </article>
      </div>

      <div className="mt-6 space-y-3">
        {error ? (
          <p
            ref={statusRef}
            role="alert"
            className="rounded-sm border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad"
          >
            {error} Start <span className="font-mono">./deploy</span> if the API is down.
          </p>
        ) : null}
        {notice ? (
          <p
            ref={statusRef}
            role="status"
            className="rounded-sm border border-moss/40 bg-moss/10 px-4 py-3 text-sm text-moss"
          >
            {notice}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {dirty || restarting ? (
            <button
              type="button"
              onClick={() => void applyChanges()}
              disabled={saving || restarting || !data}
              className="rounded-sm border border-moss/50 bg-moss/10 px-5 py-2 text-sm text-moss hover:bg-moss/20 disabled:opacity-50"
            >
              {restarting
                ? "Restarting AGInt…"
                : saving
                  ? "Applying…"
                  : "Apply changes"}
            </button>
          ) : null}
          <p className="text-xs text-muted">
            {dirty
              ? "Unsaved changes — Apply writes .env and restarts AGInt."
              : draft.restartHint || data?.restartHint}
          </p>
        </div>
      </div>
    </section>
  )
}
