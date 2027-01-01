import { useEffect, useRef, useState } from "react"

type HomeEntity = {
  id: string
  domain: string
  name: string
  state: string
  attrs: Record<string, unknown>
  area?: string
}

type HomeGroup = {
  id: string
  name: string
  entities: HomeEntity[]
}

type HomeChip = {
  id: string
  label: string
  value: string
  tone?: "ok" | "warn" | "bad" | "muted"
}

type HomeStatus = {
  enabled: boolean
  configured: boolean
  reachable: boolean
  haUrlHost: string
  entityCount: number
  error?: string
}

type EntitiesPayload = {
  enabled: boolean
  groups: HomeGroup[]
  chips: HomeChip[]
  entities: HomeEntity[]
  error?: { message?: string }
}

const TOGGLE_DOMAINS = new Set(["light", "switch", "fan", "input_boolean", "media_player"])
const DETAIL_DOMAINS = new Set(["light", "cover", "climate", "fan"])

function chipToneClass(tone?: HomeChip["tone"]) {
  if (tone === "ok") return "border-moss/40 bg-moss/10 text-moss"
  if (tone === "warn") return "border-warn/40 bg-warn/10 text-warn"
  if (tone === "bad") return "border-bad/40 bg-bad/10 text-bad"
  return "border-line bg-ink-2/50 text-muted"
}

function entityIsOn(entity: HomeEntity) {
  return entity.state === "on" || entity.state === "open" || entity.state === "unlocked" || entity.state === "playing"
}

function formatState(entity: HomeEntity) {
  if (entity.domain === "climate") {
    const cur = entity.attrs.current_temperature
    const tgt = entity.attrs.temperature
    if (cur !== undefined) {
      return tgt !== undefined ? `${cur}° → ${tgt}°` : `${cur}°`
    }
  }
  if (entity.domain === "sensor" || entity.domain === "weather") {
    const unit = typeof entity.attrs.unit_of_measurement === "string" ? entity.attrs.unit_of_measurement : ""
    return `${entity.state}${unit ? ` ${unit}` : ""}`
  }
  if (entity.domain === "light" && entity.state === "on") {
    const bri = entity.attrs.brightness
    if (typeof bri === "number") return `${Math.round((bri / 255) * 100)}%`
  }
  return entity.state
}

function defaultCall(entity: HomeEntity): { service?: string; data?: Record<string, unknown> } {
  if (entity.domain === "lock") {
    return { service: entity.state === "locked" ? "unlock" : "lock" }
  }
  if (entity.domain === "cover") {
    return { service: entity.state === "open" || entity.state === "opening" ? "close_cover" : "open_cover" }
  }
  if (TOGGLE_DOMAINS.has(entity.domain)) {
    return { service: "toggle" }
  }
  return {}
}

export function HomePanel() {
  const [status, setStatus] = useState<HomeStatus | null>(null)
  const [groups, setGroups] = useState<HomeGroup[]>([])
  const [chips, setChips] = useState<HomeChip[]>([])
  const [entities, setEntities] = useState<HomeEntity[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [detail, setDetail] = useState<HomeEntity | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [livePulse, setLivePulse] = useState<string | null>(null)
  const entitiesRef = useRef<HomeEntity[]>([])
  const pulseTimer = useRef<number | null>(null)

  useEffect(() => {
    entitiesRef.current = entities
  }, [entities])

  function applyEntities(list: HomeEntity[], nextGroups?: HomeGroup[], nextChips?: HomeChip[]) {
    setEntities(list)
    if (nextGroups) setGroups(nextGroups)
    else {
      // Keep group membership; refresh entity objects in place by id.
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          entities: g.entities.map((e) => list.find((x) => x.id === e.id) ?? e),
        })),
      )
    }
    if (nextChips) setChips(nextChips)
  }

  function upsertEntity(entity: HomeEntity) {
    const next = [...entitiesRef.current]
    const idx = next.findIndex((e) => e.id === entity.id)
    if (idx < 0) next.push(entity)
    else next[idx] = entity
    entitiesRef.current = next
    setEntities(next)
    setGroups((prev) =>
      prev.map((g) => ({
        ...g,
        entities: g.entities.map((e) => (e.id === entity.id ? entity : e)),
      })),
    )
    setDetail((cur) => (cur?.id === entity.id ? entity : cur))
    setLivePulse(entity.id)
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current)
    pulseTimer.current = window.setTimeout(() => setLivePulse(null), 700)
  }

  async function load() {
    setError(null)
    const [statusRes, entRes] = await Promise.all([
      fetch("/handoff/home/status", { credentials: "include" }),
      fetch("/handoff/home/entities", { credentials: "include" }),
    ])
    const statusJson = (await statusRes.json()) as Record<string, unknown>
    if (!statusRes.ok) {
      const err = statusJson.error
      const message =
        typeof err === "string"
          ? err
          : err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string"
            ? (err as { message: string }).message
            : `Status HTTP ${statusRes.status}`
      throw new Error(message)
    }
    setStatus(statusJson as unknown as HomeStatus)
    if (!entRes.ok) {
      const body = (await entRes.json()) as EntitiesPayload
      throw new Error(body.error?.message ?? `Entities HTTP ${entRes.status}`)
    }
    const body = (await entRes.json()) as EntitiesPayload
    applyEntities(body.entities ?? [], body.groups ?? [], body.chips ?? [])
  }

  useEffect(() => {
    let cancelled = false
    void load().catch((err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : "Home failed to load")
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!status?.enabled || !status.reachable) return
    const es = new EventSource("/handoff/home/stream", { withCredentials: true })
    const onState = (ev: MessageEvent) => {
      try {
        const patch = JSON.parse(String(ev.data)) as { entity?: HomeEntity; entities?: HomeEntity[] }
        if (patch.entity) upsertEntity(patch.entity)
        if (patch.entities) applyEntities(patch.entities)
      } catch {
        /* ignore */
      }
    }
    const onSnapshot = (ev: MessageEvent) => {
      try {
        const patch = JSON.parse(String(ev.data)) as { entities?: HomeEntity[] }
        if (patch.entities) applyEntities(patch.entities)
      } catch {
        /* ignore */
      }
    }
    es.addEventListener("state", onState as EventListener)
    es.addEventListener("snapshot", onSnapshot as EventListener)
    es.onerror = () => {
      /* EventSource reconnects; surface soft error only if we had no data */
    }
    return () => {
      es.close()
    }
  }, [status?.enabled, status?.reachable])

  async function callService(
    entity: HomeEntity,
    opts: { service?: string; data?: Record<string, unknown>; optimistic?: Partial<HomeEntity> } = {},
  ) {
    setBusyId(entity.id)
    setError(null)
    if (opts.optimistic) {
      upsertEntity({ ...entity, ...opts.optimistic, attrs: { ...entity.attrs, ...opts.optimistic.attrs } })
    }
    try {
      const res = await fetch("/handoff/home/call", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entity_id: entity.id,
          service: opts.service,
          data: opts.data,
        }),
      })
      const body = (await res.json()) as {
        ok?: boolean
        error?: string
        states?: HomeEntity[]
      }
      if (!res.ok || body.ok === false) {
        throw new Error(body.error ?? `Call HTTP ${res.status}`)
      }
      if (body.states?.length) {
        for (const st of body.states) upsertEntity(st)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Call failed")
      // Reload to drop optimistic drift.
      void load().catch(() => undefined)
    } finally {
      setBusyId(null)
    }
  }

  function onTileActivate(entity: HomeEntity) {
    if (entity.domain === "climate") {
      setDetail(entity)
      setSheetOpen(true)
      return
    }
    if (TOGGLE_DOMAINS.has(entity.domain) || entity.domain === "lock" || entity.domain === "cover") {
      const call = defaultCall(entity)
      const nextState =
        entity.domain === "lock"
          ? entity.state === "locked"
            ? "unlocked"
            : "locked"
          : entity.domain === "cover"
            ? entity.state === "open" || entity.state === "opening"
              ? "closed"
              : "open"
            : entityIsOn(entity)
              ? "off"
              : "on"
      void callService(entity, {
        ...call,
        optimistic: { state: nextState },
      })
      return
    }
    setDetail(entity)
    setSheetOpen(true)
  }

  const onCount = entities.filter((e) => TOGGLE_DOMAINS.has(e.domain) && e.state === "on").length

  if (status && !status.enabled) {
    return (
      <section>
        <Hero status={status} onCount={0} />
        <p className="mt-8 max-w-xl text-base leading-7 text-muted">
          Home Assistant is not configured. Add your HA URL and a long-lived token in{" "}
          <a href="#settings" className="text-moss">
            Settings
          </a>
          , then return here.
        </p>
      </section>
    )
  }

  return (
    <section className="home-panel">
      <Hero status={status} onCount={onCount} />

      {error ? (
        <p className="mt-4 rounded-sm border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad" role="alert">
          {error}
          {status?.haUrlHost ? (
            <span className="mt-1 block text-xs text-muted">
              Check HA at <span className="font-mono">{status.haUrlHost}</span>
            </span>
          ) : null}
          <button
            type="button"
            className="mt-2 text-moss underline"
            onClick={() => void load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Retry failed"))}
          >
            Retry
          </button>
        </p>
      ) : null}

      {status && !status.reachable && status.configured ? (
        <p className="mt-4 text-sm text-warn">
          Cannot reach Home Assistant{status.haUrlHost ? ` at ${status.haUrlHost}` : ""}.
          {status.error ? ` ${status.error}` : ""}
        </p>
      ) : null}

      {chips.length ? (
        <div className="mt-6 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {chips.map((chip) => (
            <div
              key={chip.id}
              className={`home-chip shrink-0 rounded-sm border px-3 py-1.5 text-xs ${chipToneClass(chip.tone)} ${
                livePulse && chip.id === "lights" ? "home-chip-pulse" : ""
              }`}
            >
              <span className="text-muted">{chip.label}</span>{" "}
              <span className="font-medium text-paper">{chip.value}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-8 space-y-8">
        {groups.map((group) => (
          <div key={group.id}>
            <h2 className="font-display text-xl tracking-tight">{group.name}</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {group.entities.map((entity) => {
                const active = entityIsOn(entity)
                const canToggle =
                  TOGGLE_DOMAINS.has(entity.domain) ||
                  entity.domain === "lock" ||
                  entity.domain === "cover"
                return (
                  <div
                    key={entity.id}
                    className={`home-tile flex items-stretch overflow-hidden rounded-sm border transition ${
                      active
                        ? "border-moss/35 bg-moss/10 hud-glow"
                        : "border-line bg-ink-2/40"
                    } ${livePulse === entity.id ? "home-tile-pulse" : ""}`}
                  >
                    <button
                      type="button"
                      disabled={busyId === entity.id}
                      onClick={() => onTileActivate(entity)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-4 text-left transition active:scale-[0.99] disabled:opacity-60"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm text-paper">{entity.name}</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                          {formatState(entity)}
                        </p>
                      </div>
                      {canToggle ? (
                        <span
                          className={`h-3 w-3 shrink-0 rounded-full ${active ? "bg-moss" : "bg-line"}`}
                          aria-hidden
                        />
                      ) : null}
                    </button>
                    {DETAIL_DOMAINS.has(entity.domain) ? (
                      <button
                        type="button"
                        className="shrink-0 border-l border-line/70 px-3 text-[11px] text-muted hover:bg-ink/40 hover:text-moss"
                        aria-label={`Details for ${entity.name}`}
                        onClick={() => {
                          setDetail(entity)
                          setSheetOpen(true)
                        }}
                      >
                        ···
                      </button>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {!groups.length && status?.reachable ? (
        <p className="mt-8 text-sm text-muted">No dashboard entities yet.</p>
      ) : null}

      <DetailSheet
        open={sheetOpen && Boolean(detail)}
        entity={detail}
        busy={busyId === detail?.id}
        onClose={() => setSheetOpen(false)}
        onCall={(opts) => {
          if (!detail) return
          void callService(detail, opts)
        }}
      />
    </section>
  )
}

function Hero({ status, onCount }: { status: HomeStatus | null; onCount: number }) {
  return (
    <header>
      <p className="font-mono text-[11px] tracking-[0.22em] text-copper uppercase">House</p>
      <h1 className="font-display mt-2 text-4xl tracking-tight">Home</h1>
      <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
        Glance chips and room controls via Home Assistant. Tap a tile to toggle; hold details in
        the sheet for brightness, covers, and climate.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3 font-mono text-[11px]">
        <span
          className={`rounded-sm border px-2.5 py-1 ${
            status?.reachable
              ? "border-moss/40 bg-moss/10 text-moss"
              : status?.configured
                ? "border-warn/40 bg-warn/10 text-warn"
                : "border-line text-muted"
          }`}
        >
          {status?.reachable
            ? `connected · ${status.haUrlHost || "HA"}`
            : status?.configured
              ? "unreachable"
              : "not configured"}
        </span>
        {status?.reachable ? (
          <span className="text-muted">
            {status.entityCount} entities · {onCount} on
          </span>
        ) : null}
      </div>
    </header>
  )
}

function DetailSheet({
  open,
  entity,
  busy,
  onClose,
  onCall,
}: {
  open: boolean
  entity: HomeEntity | null
  busy: boolean
  onClose: () => void
  onCall: (opts: { service?: string; data?: Record<string, unknown>; optimistic?: Partial<HomeEntity> }) => void
}) {
  if (!entity) return null
  const brightness =
    typeof entity.attrs.brightness === "number"
      ? Math.round((entity.attrs.brightness / 255) * 100)
      : 50
  const position =
    typeof entity.attrs.current_position === "number"
      ? entity.attrs.current_position
      : typeof entity.attrs.position === "number"
        ? entity.attrs.position
        : 50
  const temp =
    typeof entity.attrs.temperature === "number"
      ? entity.attrs.temperature
      : typeof entity.attrs.current_temperature === "number"
        ? entity.attrs.current_temperature
        : 20

  return (
    <div
      className={`fixed inset-0 z-40 transition ${open ? "pointer-events-auto" : "pointer-events-none"}`}
      aria-hidden={!open}
    >
      <button
        type="button"
        className={`absolute inset-0 bg-ink/70 transition-opacity ${open ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
        aria-label="Close details"
      />
      <div
        className={`home-sheet absolute inset-x-0 bottom-0 mx-auto max-w-lg rounded-t-md border border-line bg-ink-2 px-5 pt-4 pb-8 shadow-2xl transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-2xl tracking-tight">{entity.name}</h3>
            <p className="mt-1 font-mono text-[11px] text-muted">{entity.id}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-muted hover:text-paper"
          >
            Close
          </button>
        </div>
        <p className="mt-3 text-sm text-paper">{formatState(entity)}</p>

        {entity.domain === "light" ? (
          <div className="mt-6 space-y-4">
            <button
              type="button"
              disabled={busy}
              className="w-full rounded-sm border border-moss/40 bg-moss/10 py-2.5 text-sm text-moss disabled:opacity-50"
              onClick={() =>
                onCall({
                  service: "toggle",
                  optimistic: { state: entity.state === "on" ? "off" : "on" },
                })
              }
            >
              {entity.state === "on" ? "Turn off" : "Turn on"}
            </button>
            <label className="block text-sm">
              <span className="text-muted">Brightness {brightness}%</span>
              <input
                className="mt-2 w-full accent-moss"
                type="range"
                min={1}
                max={100}
                value={brightness}
                disabled={busy || entity.state !== "on"}
                onChange={(event) => {
                  const pct = Number(event.target.value)
                  onCall({
                    service: "turn_on",
                    data: { brightness_pct: pct },
                    optimistic: {
                      state: "on",
                      attrs: { ...entity.attrs, brightness: Math.round((pct / 100) * 255) },
                    },
                  })
                }}
              />
            </label>
          </div>
        ) : null}

        {entity.domain === "cover" ? (
          <div className="mt-6 space-y-4">
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                className="flex-1 rounded-sm border border-line py-2 text-sm hover:border-moss/40 disabled:opacity-50"
                onClick={() => onCall({ service: "open_cover", optimistic: { state: "open" } })}
              >
                Open
              </button>
              <button
                type="button"
                disabled={busy}
                className="flex-1 rounded-sm border border-line py-2 text-sm hover:border-moss/40 disabled:opacity-50"
                onClick={() => onCall({ service: "stop_cover" })}
              >
                Stop
              </button>
              <button
                type="button"
                disabled={busy}
                className="flex-1 rounded-sm border border-line py-2 text-sm hover:border-moss/40 disabled:opacity-50"
                onClick={() => onCall({ service: "close_cover", optimistic: { state: "closed" } })}
              >
                Close
              </button>
            </div>
            <label className="block text-sm">
              <span className="text-muted">Position {position}%</span>
              <input
                className="mt-2 w-full accent-moss"
                type="range"
                min={0}
                max={100}
                value={position}
                disabled={busy}
                onChange={(event) => {
                  const pos = Number(event.target.value)
                  onCall({
                    service: "set_cover_position",
                    data: { position: pos },
                    optimistic: {
                      attrs: { ...entity.attrs, current_position: pos },
                    },
                  })
                }}
              />
            </label>
          </div>
        ) : null}

        {entity.domain === "climate" ? (
          <div className="mt-6 flex items-center justify-center gap-4">
            <button
              type="button"
              disabled={busy}
              className="h-12 w-12 rounded-sm border border-line text-xl hover:border-moss/40 disabled:opacity-50"
              onClick={() =>
                onCall({
                  service: "set_temperature",
                  data: { temperature: temp - 1 },
                  optimistic: { attrs: { ...entity.attrs, temperature: temp - 1 } },
                })
              }
            >
              −
            </button>
            <span className="font-display text-4xl tabular-nums">{temp}°</span>
            <button
              type="button"
              disabled={busy}
              className="h-12 w-12 rounded-sm border border-line text-xl hover:border-moss/40 disabled:opacity-50"
              onClick={() =>
                onCall({
                  service: "set_temperature",
                  data: { temperature: temp + 1 },
                  optimistic: { attrs: { ...entity.attrs, temperature: temp + 1 } },
                })
              }
            >
              +
            </button>
          </div>
        ) : null}

        {entity.domain !== "light" && entity.domain !== "cover" && entity.domain !== "climate" ? (
          <p className="mt-6 text-sm text-muted">Read-only sensor. Control it from Home Assistant if needed.</p>
        ) : null}
      </div>
    </div>
  )
}
