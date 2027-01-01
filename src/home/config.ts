/** Env config for Home Assistant integration.

 * Enable flag is AGINT_HA (not AGINT_HOME — that is the AGInt program root path).
 */

function flagOn(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined
  const v = raw.trim().toLowerCase()
  if (v === "0" || v === "false" || v === "off") return false
  if (v === "1" || v === "true" || v === "on") return true
  return undefined
}

export function homeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // Prefer AGINT_HA. Accept a mistaken AGINT_HOME=1/0 only when it looks like a flag,
  // never when it is a filesystem path.
  const ha = flagOn(env.AGINT_HA)
  if (ha !== undefined) return ha
  const legacy = flagOn(env.AGINT_HOME)
  if (legacy !== undefined) return legacy
  return Boolean(haUrl(env) && haToken(env))
}

export function haUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.HA_URL ?? env.HOME_ASSISTANT_URL ?? "").trim().replace(/\/+$/, "")
  return raw
}

export function haToken(env: NodeJS.ProcessEnv = process.env): string {
  return (env.HA_TOKEN ?? env.HOME_ASSISTANT_TOKEN ?? "").trim()
}

export function haConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(haUrl(env) && haToken(env))
}

export function haUrlHost(env: NodeJS.ProcessEnv = process.env): string {
  const url = haUrl(env)
  if (!url) return ""
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export function haWsUrl(env: NodeJS.ProcessEnv = process.env): string {
  const base = haUrl(env)
  if (!base) return ""
  try {
    const u = new URL(base)
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:"
    u.pathname = "/api/websocket"
    u.search = ""
    u.hash = ""
    return u.toString()
  } catch {
    return ""
  }
}
