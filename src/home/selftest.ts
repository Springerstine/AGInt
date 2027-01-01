import { groupEntities, isDashboardEntity, statusChips } from "./areas.ts"
import {
  defaultService,
  haCallService,
  haHealth,
  haStates,
  homeStatus,
  normalizeEntity,
} from "./client.ts"
import { haConfigured, haUrlHost, homeEnabled } from "./config.ts"
import { HOME_TOOL_NAMES, runHomeTool } from "./tools.ts"
import type { HomeEntity } from "./types.ts"

export function selftestHome(): string[] {
  const failures: string[] = []

  const ent = normalizeEntity({
    entity_id: "light.kitchen",
    state: "on",
    attributes: { friendly_name: "Kitchen", brightness: 200, area_id: "kitchen" },
    last_changed: "2026-01-01T00:00:00Z",
  })
  if (!ent || ent.domain !== "light" || ent.area !== "kitchen") {
    failures.push("normalizeEntity")
  }

  const groups = groupEntities([
    ent!,
    normalizeEntity({
      entity_id: "lock.front_door",
      state: "locked",
      attributes: { friendly_name: "Front Door" },
    })!,
    normalizeEntity({
      entity_id: "sensor.sun_next_dawn",
      state: "2026-01-01",
      attributes: {},
    })!,
  ])
  if (!groups.some((g) => g.id === "area:kitchen")) failures.push("group by area")
  if (!groups.some((g) => g.entities.some((e) => e.id === "lock.front_door"))) {
    failures.push("ungrouped lock")
  }
  if (groups.some((g) => g.entities.some((e) => e.id === "sensor.sun_next_dawn"))) {
    failures.push("sun sensor should be filtered")
  }

  const chips = statusChips([
    ent!,
    normalizeEntity({
      entity_id: "lock.front_door",
      state: "unlocked",
      attributes: { friendly_name: "Front" },
    })!,
  ])
  if (!chips.some((c) => c.id === "lights")) failures.push("lights chip")
  if (!chips.some((c) => c.id === "locks" && c.tone === "warn")) failures.push("locks chip")

  const svc = defaultService("light.x")
  if (svc.service !== "toggle") failures.push("default light toggle")
  if (defaultService("lock.x").service !== "lock") failures.push("default lock")

  if (!HOME_TOOL_NAMES.has("home_list_entities")) failures.push("tool names")
  if (!isDashboardEntity(ent!)) failures.push("dashboard entity")

  // Config helpers with a fake env.
  const env = {
    AGINT_HA: "1",
    HA_URL: "http://homeassistant.local:8123/",
    HA_TOKEN: "test-token",
  }
  if (!homeEnabled(env) || !haConfigured(env)) failures.push("config enabled")
  if (haUrlHost(env) !== "homeassistant.local:8123") failures.push(`host ${haUrlHost(env)}`)

  // Mocked fetch round-trip fixtures (async path uses the real fetcher).
  const states: HomeEntity[] = [
    {
      id: "light.den",
      domain: "light",
      name: "Den",
      state: "off",
      attrs: { friendly_name: "Den" },
    },
  ]

  return failures.concat(states.length !== 1 ? ["fixture"] : [])
}

export async function selftestHomeAsync(): Promise<string[]> {
  const failures: string[] = []
  const env = {
    AGINT_HA: "1",
    HA_URL: "http://homeassistant.local:8123",
    HA_TOKEN: "test-token",
  }
  const fetcher: typeof fetch = async (input) => {
    const url = String(input)
    if (url.endsWith("/api/")) {
      return new Response(JSON.stringify({ message: "API running." }), { status: 200 })
    }
    if (url.endsWith("/api/states")) {
      return new Response(
        JSON.stringify([
          {
            entity_id: "light.den",
            state: "off",
            attributes: { friendly_name: "Den" },
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes("/api/services/light/toggle")) {
      return new Response(
        JSON.stringify([
          {
            entity_id: "light.den",
            state: "on",
            attributes: { friendly_name: "Den" },
          },
        ]),
        { status: 200 },
      )
    }
    return new Response(`unexpected ${url}`, { status: 500 })
  }

  const health = await haHealth(env, fetcher)
  if (!health.ok) failures.push(`health ${health.error}`)
  const list = await haStates(env, fetcher)
  if (list.length !== 1 || list[0]?.id !== "light.den") failures.push("states")
  const status = await homeStatus(env, fetcher)
  if (!status.reachable || status.entityCount !== 1) failures.push(`status ${JSON.stringify(status)}`)
  const called = await haCallService({ entity_id: "light.den", service: "toggle" }, env, fetcher)
  if (!called.ok || called.states?.[0]?.state !== "on") failures.push(`call ${JSON.stringify(called)}`)

  // runHomeTool needs real env — temporarily set
  const prev = {
    AGINT_HA: process.env.AGINT_HA,
    AGINT_HOME: process.env.AGINT_HOME,
    HA_URL: process.env.HA_URL,
    HA_TOKEN: process.env.HA_TOKEN,
  }
  process.env.AGINT_HA = "1"
  delete process.env.AGINT_HOME
  process.env.HA_URL = "http://homeassistant.local:8123"
  process.env.HA_TOKEN = "test-token"
  // Monkeypatch global fetch for tool path
  const realFetch = globalThis.fetch
  globalThis.fetch = fetcher
  try {
    const listed = await runHomeTool("home_list_entities", {})
    if (!listed.ok || !listed.result.includes("light.den")) failures.push("home_list_entities tool")
  } finally {
    globalThis.fetch = realFetch
    if (prev.AGINT_HA === undefined) delete process.env.AGINT_HA
    else process.env.AGINT_HA = prev.AGINT_HA
    if (prev.AGINT_HOME === undefined) delete process.env.AGINT_HOME
    else process.env.AGINT_HOME = prev.AGINT_HOME
    if (prev.HA_URL === undefined) delete process.env.HA_URL
    else process.env.HA_URL = prev.HA_URL
    if (prev.HA_TOKEN === undefined) delete process.env.HA_TOKEN
    else process.env.HA_TOKEN = prev.HA_TOKEN
  }

  return failures
}
