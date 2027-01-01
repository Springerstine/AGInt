/** Group Home Assistant entities into rooms / domains for the dashboard. */

import type { HomeEntity, HomeGroup } from "./types.ts"

const DASHBOARD_DOMAINS = new Set([
  "light",
  "switch",
  "lock",
  "cover",
  "climate",
  "fan",
  "media_player",
  "sensor",
  "binary_sensor",
  "weather",
  "person",
  "vacuum",
  "input_boolean",
])

const DOMAIN_LABELS: Record<string, string> = {
  light: "Lights",
  switch: "Switches",
  lock: "Locks",
  cover: "Covers",
  climate: "Climate",
  fan: "Fans",
  media_player: "Media",
  sensor: "Sensors",
  binary_sensor: "Binary sensors",
  weather: "Weather",
  person: "People",
  vacuum: "Vacuums",
  input_boolean: "Toggles",
}

function titleCase(raw: string) {
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Drop noisy HA internal entities from the dashboard. */
export function isDashboardEntity(entity: HomeEntity): boolean {
  if (!DASHBOARD_DOMAINS.has(entity.domain)) return false
  if (entity.id.startsWith("sensor.sun_")) return false
  if (entity.domain === "sensor" && /(_rssi|_linkquality|_battery_state)$/i.test(entity.id)) {
    return false
  }
  return true
}

export function groupEntities(entities: HomeEntity[]): HomeGroup[] {
  const visible = entities.filter(isDashboardEntity)
  const byArea = new Map<string, HomeEntity[]>()
  const noArea: HomeEntity[] = []
  for (const ent of visible) {
    if (ent.area?.trim()) {
      const key = ent.area.trim()
      const list = byArea.get(key) ?? []
      list.push(ent)
      byArea.set(key, list)
    } else {
      noArea.push(ent)
    }
  }

  const groups: HomeGroup[] = []
  const areaKeys = [...byArea.keys()].sort((a, b) => a.localeCompare(b))
  for (const key of areaKeys) {
    groups.push({
      id: `area:${key}`,
      name: titleCase(key),
      entities: sortEntities(byArea.get(key) ?? []),
    })
  }

  if (noArea.length) {
    const byDomain = new Map<string, HomeEntity[]>()
    for (const ent of noArea) {
      const list = byDomain.get(ent.domain) ?? []
      list.push(ent)
      byDomain.set(ent.domain, list)
    }
    const domains = [...byDomain.keys()].sort((a, b) => a.localeCompare(b))
    for (const domain of domains) {
      groups.push({
        id: `domain:${domain}`,
        name: DOMAIN_LABELS[domain] ?? titleCase(domain),
        entities: sortEntities(byDomain.get(domain) ?? []),
      })
    }
  }
  return groups
}

function sortEntities(list: HomeEntity[]): HomeEntity[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/** Compact chips for the dashboard hero strip. */
export function statusChips(entities: HomeEntity[]): {
  id: string
  label: string
  value: string
  tone?: "ok" | "warn" | "bad" | "muted"
}[] {
  const chips: { id: string; label: string; value: string; tone?: "ok" | "warn" | "bad" | "muted" }[] = []
  const lights = entities.filter((e) => e.domain === "light")
  const lightsOn = lights.filter((e) => e.state === "on").length
  if (lights.length) {
    chips.push({
      id: "lights",
      label: "Lights",
      value: `${lightsOn}/${lights.length} on`,
      tone: lightsOn ? "ok" : "muted",
    })
  }
  const locks = entities.filter((e) => e.domain === "lock")
  if (locks.length) {
    const unlocked = locks.filter((e) => e.state === "unlocked").length
    chips.push({
      id: "locks",
      label: "Locks",
      value: unlocked ? `${unlocked} unlocked` : "secured",
      tone: unlocked ? "warn" : "ok",
    })
  }
  const climate = entities.find((e) => e.domain === "climate")
  if (climate) {
    const cur = climate.attrs.current_temperature
    const tgt = climate.attrs.temperature
    const unit = typeof climate.attrs.temperature_unit === "string" ? climate.attrs.temperature_unit : "°"
    chips.push({
      id: "climate",
      label: climate.name,
      value:
        cur !== undefined
          ? `${cur}${unit}${tgt !== undefined ? ` → ${tgt}${unit}` : ""}`
          : climate.state,
      tone: "ok",
    })
  }
  const weather = entities.find((e) => e.domain === "weather")
  if (weather) {
    const temp = weather.attrs.temperature
    chips.push({
      id: "weather",
      label: weather.name,
      value: temp !== undefined ? `${weather.state} · ${temp}°` : weather.state,
      tone: "muted",
    })
  }
  return chips
}
