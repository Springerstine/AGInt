import { hubLanEnabled, isPrivateLanIp } from "../access/auth.ts"

export const HUB_HOSTNAME = "agint.local"
export const HUB_TLS_PORT_PRIMARY = 443
export const HUB_TLS_PORT_FALLBACK = 8443

export function hubTlsEnabled() {
  const flag = process.env.AGINT_HUB_TLS?.trim()
  if (flag === "0" || flag === "false") return false
  if (flag === "1" || flag === "true") return true
  // TLS follows Hub LAN; loopback-only deploys stay plain HTTP for local smoke.
  return hubLanEnabled()
}

/** Hostname for operator-facing URLs. Loopback-only deploys must not advertise agint.local (no mDNS). */
export function hubPublicHostname() {
  return hubLanEnabled() ? HUB_HOSTNAME : "127.0.0.1"
}

export function hubPort() {
  // Loopback HTTP default 8080; deploy/settings set HANDOFF_PORT. LAN TLS prefers 443/8443 via handoff-cli.
  return Number(process.env.HANDOFF_PORT ?? 8080)
}

/**
 * Ports to try when binding the hub.
 * Hub LAN + TLS wants portless https://agint.local → prefer 443, then 8443.
 * A leftover HANDOFF_PORT=8080 from loopback mode is upgraded automatically.
 */
export function hubPreferredBindPorts(
  env: NodeJS.ProcessEnv = process.env,
): number[] {
  const lan = env.AGINT_HUB_LAN === "1" || env.AGINT_HUB_LAN === "true"
  const tlsFlag = env.AGINT_HUB_TLS?.trim()
  const tls =
    tlsFlag === "0" || tlsFlag === "false"
      ? false
      : tlsFlag === "1" || tlsFlag === "true"
        ? true
        : lan
  const raw = Number(env.HANDOFF_PORT ?? (tls ? HUB_TLS_PORT_PRIMARY : 8080))
  const preferred = Number.isFinite(raw) && raw > 0 ? raw : tls ? HUB_TLS_PORT_PRIMARY : 8080

  if (lan && tls) {
    // Explicit custom TLS port (e.g. 8443) — honor it only.
    if (preferred === HUB_TLS_PORT_FALLBACK) return [HUB_TLS_PORT_FALLBACK]
    if (preferred === HUB_TLS_PORT_PRIMARY || preferred === 8080 || preferred === 80) {
      return [HUB_TLS_PORT_PRIMARY, HUB_TLS_PORT_FALLBACK]
    }
    // Unusual explicit port with LAN+TLS: try it, then portless defaults.
    return [...new Set([preferred, HUB_TLS_PORT_PRIMARY, HUB_TLS_PORT_FALLBACK])]
  }

  if (tls && preferred === HUB_TLS_PORT_PRIMARY) {
    return [HUB_TLS_PORT_PRIMARY, HUB_TLS_PORT_FALLBACK]
  }
  return [preferred]
}

/** Normalize .env so Hub LAN deploys target 443 for portless agint.local. */
export function normalizeHubLanPortEnv(env: NodeJS.ProcessEnv = process.env): number | null {
  const lan = env.AGINT_HUB_LAN === "1" || env.AGINT_HUB_LAN === "true"
  if (!lan) return null
  const ports = hubPreferredBindPorts(env)
  const next = ports[0]
  if (!next) return null
  const current = Number(env.HANDOFF_PORT ?? 8080)
  if (current === next) return null
  env.HANDOFF_PORT = String(next)
  return next
}

export function hubUrl(port = hubPort(), hostname = hubPublicHostname()) {
  const tls = hubTlsEnabled()
  const scheme = tls ? "https" : "http"
  if ((tls && (port === 443 || port === HUB_TLS_PORT_PRIMARY)) || (!tls && port === 80)) {
    return `${scheme}://${hostname}`
  }
  return `${scheme}://${hostname}:${port}`
}

export function hubOrigin(port = hubPort(), hostname = hubPublicHostname()) {
  return hubUrl(port, hostname)
}

function originHost(origin: string) {
  try {
    return new URL(origin).hostname
  } catch {
    return ""
  }
}

export function corsOriginAllowed(origin: string | undefined, port = hubPort()) {
  if (!origin) return true
  const allowed = new Set([
    hubOrigin(port),
    hubOrigin(port, "localhost"),
    hubOrigin(port, "127.0.0.1"),
    hubOrigin(port, HUB_HOSTNAME),
    `http://127.0.0.1:${process.env.CONSOLE_PORT ?? 43173}`,
    `http://localhost:${process.env.CONSOLE_PORT ?? 43173}`,
  ])
  allowed.add(`http://${HUB_HOSTNAME}`)
  allowed.add(`http://${HUB_HOSTNAME}:80`)
  allowed.add(`http://${HUB_HOSTNAME}:${port}`)
  allowed.add(`https://${HUB_HOSTNAME}`)
  allowed.add(`https://${HUB_HOSTNAME}:${port}`)
  allowed.add(`https://${HUB_HOSTNAME}:${HUB_TLS_PORT_FALLBACK}`)
  allowed.add(hubUrl(HUB_TLS_PORT_FALLBACK, HUB_HOSTNAME))
  allowed.add(hubUrl(HUB_TLS_PORT_PRIMARY, HUB_HOSTNAME))
  allowed.add(`https://127.0.0.1:${port}`)
  allowed.add(`https://localhost:${port}`)
  allowed.add(`http://127.0.0.1:${port}`)
  allowed.add(`http://localhost:${port}`)
  if (allowed.has(origin)) return true

  // When Hub LAN is on, browsers that open https://192.168.x.x:port must pass CORS.
  if (!hubLanEnabled()) return false
  const host = originHost(origin)
  if (host === HUB_HOSTNAME || host === "localhost" || isPrivateLanIp(host)) {
    return origin.startsWith("https://") || origin.startsWith("http://")
  }
  return false
}

export function selftestHubUrls(): string[] {
  const failures: string[] = []
  const prev = process.env.AGINT_HUB_TLS
  const prevLan = process.env.AGINT_HUB_LAN
  const prevPort = process.env.HANDOFF_PORT

  process.env.AGINT_HUB_TLS = "0"
  process.env.AGINT_HUB_LAN = "0"
  if (hubUrl(8080) !== "http://127.0.0.1:8080") {
    failures.push(`loopback url ${hubUrl(8080)}`)
  }

  process.env.AGINT_HUB_TLS = "1"
  process.env.AGINT_HUB_LAN = "1"
  if (hubUrl(443) !== "https://agint.local") failures.push(`url 443 ${hubUrl(443)}`)
  if (hubUrl(8443) !== "https://agint.local:8443") failures.push(`url 8443 ${hubUrl(8443)}`)
  process.env.HANDOFF_PORT = "8080"
  const lanPorts = hubPreferredBindPorts()
  if (lanPorts[0] !== 443 || !lanPorts.includes(8443)) {
    failures.push(`lan bind ports ${JSON.stringify(lanPorts)}`)
  }
  const bumped = normalizeHubLanPortEnv({
    HANDOFF_PORT: "8080",
    AGINT_HUB_LAN: "1",
    AGINT_HUB_TLS: "1",
  })
  if (bumped !== 443) failures.push(`normalize lan port ${bumped}`)
  if (!corsOriginAllowed("https://192.168.1.20:8443", 8443)) {
    failures.push("cors private lan")
  }
  if (corsOriginAllowed("https://8.8.8.8:8443", 8443)) {
    failures.push("cors public ip should fail")
  }
  if (prev === undefined) delete process.env.AGINT_HUB_TLS
  else process.env.AGINT_HUB_TLS = prev
  if (prevLan === undefined) delete process.env.AGINT_HUB_LAN
  else process.env.AGINT_HUB_LAN = prevLan
  if (prevPort === undefined) delete process.env.HANDOFF_PORT
  else process.env.HANDOFF_PORT = prevPort
  return failures
}
