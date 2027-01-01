/** Server-side Home Assistant REST client. */

import { haConfigured, haToken, haUrl, homeEnabled } from "./config.ts"
import type { HomeCallRequest, HomeCallResult, HomeEntity, HomeStatus } from "./types.ts"

export type HaFetch = typeof fetch

function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "content-type": "application/json",
  }
}

export function normalizeEntity(raw: Record<string, unknown>): HomeEntity | null {
  const id = typeof raw.entity_id === "string" ? raw.entity_id : ""
  if (!id || !id.includes(".")) return null
  const domain = id.split(".", 1)[0] ?? ""
  const attrs =
    raw.attributes && typeof raw.attributes === "object"
      ? (raw.attributes as Record<string, unknown>)
      : {}
  const name =
    (typeof attrs.friendly_name === "string" && attrs.friendly_name) ||
    id.split(".").slice(1).join(".") ||
    id
  const area =
    typeof attrs.area_id === "string"
      ? attrs.area_id
      : typeof (raw as { area_id?: string }).area_id === "string"
        ? (raw as { area_id: string }).area_id
        : undefined
  return {
    id,
    domain,
    name,
    state: String(raw.state ?? "unknown"),
    attrs,
    area,
    lastChanged: typeof raw.last_changed === "string" ? raw.last_changed : undefined,
  }
}

export async function haHealth(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: HaFetch = fetch,
): Promise<{ ok: boolean; error?: string }> {
  const base = haUrl(env)
  const token = haToken(env)
  if (!base || !token) return { ok: false, error: "HA_URL or HA_TOKEN missing" }
  try {
    const res = await fetcher(`${base}/api/`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(5_000),
    })
    if (!res.ok) return { ok: false, error: `HA HTTP ${res.status}` }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function haStates(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: HaFetch = fetch,
): Promise<HomeEntity[]> {
  const base = haUrl(env)
  const token = haToken(env)
  if (!base || !token) throw new Error("HA_URL or HA_TOKEN missing")
  const res = await fetcher(`${base}/api/states`, {
    headers: authHeaders(token),
    signal: AbortSignal.timeout(15_000),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HA states HTTP ${res.status}: ${text.slice(0, 200)}`)
  const data = JSON.parse(text) as unknown
  if (!Array.isArray(data)) throw new Error("HA states response is not an array")
  const out: HomeEntity[] = []
  for (const row of data) {
    if (!row || typeof row !== "object") continue
    const ent = normalizeEntity(row as Record<string, unknown>)
    if (ent) out.push(ent)
  }
  return out
}

export async function haGetState(
  entityId: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: HaFetch = fetch,
): Promise<HomeEntity | null> {
  const base = haUrl(env)
  const token = haToken(env)
  if (!base || !token) throw new Error("HA_URL or HA_TOKEN missing")
  const res = await fetcher(`${base}/api/states/${encodeURIComponent(entityId)}`, {
    headers: authHeaders(token),
    signal: AbortSignal.timeout(10_000),
  })
  if (res.status === 404) return null
  const text = await res.text()
  if (!res.ok) throw new Error(`HA state HTTP ${res.status}: ${text.slice(0, 200)}`)
  const data = JSON.parse(text) as Record<string, unknown>
  return normalizeEntity(data)
}

/** Infer domain.service for common toggle domains when caller omits them. */
export function defaultService(entityId: string, service?: string): { domain: string; service: string } {
  const domain = entityId.split(".", 1)[0] ?? ""
  if (service) return { domain, service }
  if (domain === "lock") return { domain, service: "lock" }
  if (domain === "cover") return { domain, service: "toggle" }
  if (domain === "climate") return { domain, service: "set_temperature" }
  if (domain === "button" || domain === "input_button") return { domain, service: "press" }
  return { domain, service: "toggle" }
}

export async function haCallService(
  input: HomeCallRequest,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: HaFetch = fetch,
): Promise<HomeCallResult> {
  const base = haUrl(env)
  const token = haToken(env)
  if (!base || !token) return { ok: false, error: "HA_URL or HA_TOKEN missing" }
  const entityId = String(input.entity_id ?? "").trim()
  if (!entityId.includes(".")) return { ok: false, error: "entity_id required" }
  const inferred = defaultService(entityId, input.service)
  const domain = (input.domain ?? inferred.domain).trim()
  const service = (input.service ?? inferred.service).trim()
  if (!domain || !service) return { ok: false, error: "domain/service required" }
  const body = {
    entity_id: entityId,
    ...(input.data && typeof input.data === "object" ? input.data : {}),
  }
  try {
    const res = await fetcher(`${base}/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    const text = await res.text()
    if (!res.ok) return { ok: false, error: `HA call HTTP ${res.status}: ${text.slice(0, 200)}` }
    let states: HomeEntity[] | undefined
    try {
      const data = JSON.parse(text) as unknown
      if (Array.isArray(data)) {
        states = data
          .map((row) =>
            row && typeof row === "object"
              ? normalizeEntity(row as Record<string, unknown>)
              : null,
          )
          .filter((e): e is HomeEntity => Boolean(e))
      }
    } catch {
      /* some services return empty */
    }
    return { ok: true, states }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function homeStatus(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: HaFetch = fetch,
): Promise<HomeStatus> {
  const enabled = homeEnabled(env)
  const configured = haConfigured(env)
  const host = (() => {
    try {
      return configured ? new URL(haUrl(env)).host : ""
    } catch {
      return ""
    }
  })()
  if (!enabled || !configured) {
    return { enabled, configured, reachable: false, haUrlHost: host, entityCount: 0 }
  }
  const health = await haHealth(env, fetcher)
  if (!health.ok) {
    return {
      enabled,
      configured,
      reachable: false,
      haUrlHost: host,
      entityCount: 0,
      error: health.error,
    }
  }
  try {
    const states = await haStates(env, fetcher)
    return {
      enabled,
      configured,
      reachable: true,
      haUrlHost: host,
      entityCount: states.length,
    }
  } catch (error) {
    return {
      enabled,
      configured,
      reachable: false,
      haUrlHost: host,
      entityCount: 0,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
