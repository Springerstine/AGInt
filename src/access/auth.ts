import type { IncomingMessage, ServerResponse } from "node:http"
import {
  claimOwner,
  consumePairingCode,
  createPairingCode,
  findOwner,
  hasOwner,
  listPublicDevices,
  loadStore,
  pairingStatus,
  renameDevice,
  resolveToken,
  revokeDevice,
  touchDevice,
} from "./store.ts"
import type { AuthDecision, AuthSession } from "./types.ts"

export const SESSION_COOKIE = "agint_session"

const pairAttempts = new Map<string, { count: number; resetAt: number }>()

export function hubAuthEnabled() {
  const flag = process.env.AGINT_HUB_AUTH?.trim()
  if (flag === "0" || flag === "false") {
    // Non-loopback bind cannot disable auth — force on for OpSec.
    if (hubBindIsNonLoopback()) return true
    return false
  }
  if (flag === "1" || flag === "true") return true
  return process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true"
}

export function hubLanEnabled() {
  return process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true"
}

export function hubBindHost() {
  return (process.env.HANDOFF_HOST ?? "127.0.0.1").trim() || "127.0.0.1"
}

export function hubBindIsNonLoopback() {
  const host = hubBindHost().toLowerCase()
  if (host === "0.0.0.0" || host === "::" || host === "[::]") return true
  if (isLoopbackIp(host)) return false
  // Binding a specific NIC IP also exposes the hub on the LAN.
  return host !== "localhost"
}

export function clientIp(req: IncomingMessage) {
  // Never trust X-Forwarded-For — only the TCP peer.
  const raw = req.socket.remoteAddress ?? ""
  if (raw.startsWith("::ffff:")) return raw.slice(7)
  return raw
}

export function isLoopbackIp(ip: string) {
  const v = ip.trim().toLowerCase()
  return (
    v === "127.0.0.1" ||
    v === "::1" ||
    v === "localhost" ||
    v === "0:0:0:0:0:0:0:1" ||
    v.startsWith("127.")
  )
}

/** RFC1918 + IPv6 ULA + link-local (not CGNAT 100.64/10 — that can be ISP NAT). */
export function isPrivateLanIp(ip: string) {
  const v = ip.trim().toLowerCase()
  if (!v) return false
  if (v.includes(":")) {
    // IPv6 unique local fc00::/7 and link-local fe80::/10
    if (v.startsWith("fc") || v.startsWith("fd")) return true
    if (v.startsWith("fe80:")) return true
    return false
  }
  const parts = v.split(".").map((n) => Number(n))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false
  }
  const [a, b] = parts as [number, number, number, number]
  if (a === 10) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  // Link-local IPv4
  if (a === 169 && b === 254) return true
  return false
}

export function isAllowedClientIp(ip: string) {
  return isLoopbackIp(ip) || isPrivateLanIp(ip)
}

/** Refuse to start the hub if it would bind publicly without auth. */
export function assertSafeHubBind(): { ok: true } | { ok: false; message: string } {
  if (!hubBindIsNonLoopback()) return { ok: true }
  const flag = process.env.AGINT_HUB_AUTH?.trim()
  if (flag === "0" || flag === "false") {
    return {
      ok: false,
      message:
        "Refusing to bind the hub on a non-loopback address with AGINT_HUB_AUTH=0. Enable Hub LAN (auth+TLS) or bind 127.0.0.1.",
    }
  }
  return { ok: true }
}

export function parseCookies(header: string | undefined) {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(";")) {
    const idx = part.indexOf("=")
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (key) out[key] = decodeURIComponent(value)
  }
  return out
}

export function extractBearer(req: IncomingMessage) {
  const header = req.headers.authorization
  if (!header || typeof header !== "string") return ""
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() ?? ""
}

export function extractSessionToken(req: IncomingMessage) {
  const bearer = extractBearer(req)
  if (bearer) return bearer
  const cookies = parseCookies(req.headers.cookie)
  return cookies[SESSION_COOKIE]?.trim() ?? ""
}

export function setSessionCookie(res: ServerResponse, token: string, secure: boolean) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=31536000",
  ]
  if (secure) parts.push("Secure")
  res.setHeader("set-cookie", parts.join("; "))
}

export function clearSessionCookie(res: ServerResponse, secure: boolean) {
  const parts = [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ]
  if (secure) parts.push("Secure")
  res.setHeader("set-cookie", parts.join("; "))
}

function rateLimitPair(ip: string) {
  const now = Date.now()
  const row = pairAttempts.get(ip)
  if (!row || row.resetAt < now) {
    pairAttempts.set(ip, { count: 1, resetAt: now + 60_000 })
    return true
  }
  row.count += 1
  if (row.count > 20) return false
  return true
}

export function resetPairRateLimit() {
  pairAttempts.clear()
}

export function resolveSession(root: string, req: IncomingMessage): AuthSession | null {
  const token = extractSessionToken(req)
  if (!token) return null
  const hit = resolveToken(root, token)
  if (!hit) return null
  touchDevice(root, hit.device.id)
  return {
    deviceId: hit.device.id,
    label: hit.device.label,
    role: hit.role,
    token,
  }
}

/** Paths that never require a session cookie (pairing + bootstrap + minimal health). */
export function isPublicApiPath(path: string) {
  return (
    path === "/handoff/devices/claim-owner" ||
    path === "/handoff/devices/pair" ||
    path === "/handoff/devices/status" ||
    path === "/handoff/health" ||
    path === "/health"
  )
}

/** Static SPA shell so phones can reach #pair without a session. */
export function isPublicStaticPath(path: string, method: string) {
  const m = method.toUpperCase()
  if (m !== "GET" && m !== "HEAD") return false
  if (path === "/" || path === "/index.html") return true
  if (path.startsWith("/assets/")) return true
  if (path === "/favicon.svg" || path === "/favicon.ico") return true
  return false
}

export function authorizeRequest(
  root: string,
  req: IncomingMessage,
  path: string,
): AuthDecision {
  const ip = clientIp(req)
  const loopback = isLoopbackIp(ip)
  const method = req.method ?? "GET"

  // When the hub is LAN-facing, drop internet / non-private peers immediately.
  if ((hubLanEnabled() || hubBindIsNonLoopback()) && !isAllowedClientIp(ip)) {
    return {
      ok: false,
      status: 403,
      message: "AGInt only accepts private LAN or loopback clients. Do not port-forward the hub.",
    }
  }

  if (!hubAuthEnabled()) {
    return { ok: true, session: resolveSession(root, req), loopback }
  }

  const store = loadStore(root)
  const owner = hasOwner(store)
  const session = resolveSession(root, req)

  if (isPublicApiPath(path) || isPublicStaticPath(path, method)) {
    return { ok: true, session, loopback }
  }

  if (!owner) {
    if (loopback) return { ok: true, session: null, loopback: true }
    return {
      ok: false,
      status: 403,
      message: "AGInt is not set up yet. Open the hub on the host machine and claim ownership.",
    }
  }

  if (session) return { ok: true, session, loopback }

  // Host machine is trusted after ownership is claimed — phones still need pairing.
  // Lets stock ./deploy smoke scripts and local curl work without a cookie.
  if (loopback) return { ok: true, session: null, loopback: true }

  return {
    ok: false,
    status: 401,
    message: "Sign in with a paired device token, or open Settings → Devices for an invite.",
  }
}

export function devicesOverview(root: string) {
  const store = loadStore(root)
  const owner = findOwner(store)
  return {
    ownerClaimed: Boolean(owner),
    owner: owner
      ? { id: owner.id, label: owner.label, createdAt: owner.createdAt }
      : null,
    devices: listPublicDevices(store).filter((d) => !d.revoked),
    pairing: pairingStatus(store),
    hubAuth: hubAuthEnabled(),
    hubLan: hubLanEnabled(),
  }
}

/** Minimal public bootstrap payload — no device list or pairing secrets. */
export function devicesPublicStatus(root: string) {
  const store = loadStore(root)
  return {
    ownerClaimed: hasOwner(store),
    hubAuth: hubAuthEnabled(),
    hubLan: hubLanEnabled(),
  }
}

export function handleClaimOwner(
  root: string,
  req: IncomingMessage,
  body: { label?: string },
) {
  if (!isLoopbackIp(clientIp(req))) {
    return { status: 403 as const, body: { error: { message: "Claim ownership only from the host machine (loopback)." } } }
  }
  const result = claimOwner(root, body.label ?? "Owner")
  if (!result.ok) {
    return { status: 409 as const, body: { error: { message: result.message } } }
  }
  return {
    status: 200 as const,
    body: { device: result.device, token: result.token, ...devicesOverview(root) },
    token: result.token,
  }
}

export function handleCreateInvite(
  root: string,
  session: AuthSession | null,
  body: { label?: string },
) {
  if (!session || session.role !== "owner") {
    return { status: 403 as const, body: { error: { message: "Only the owner can invite devices." } } }
  }
  const result = createPairingCode(root, body.label ?? "Phone")
  if (!result.ok) {
    return { status: 400 as const, body: { error: { message: result.message } } }
  }
  return {
    status: 200 as const,
    body: {
      code: result.code,
      expiresAt: result.expiresAt,
      label: result.label,
      ...devicesOverview(root),
    },
  }
}

export function handlePair(
  root: string,
  req: IncomingMessage,
  body: { code?: string; label?: string },
) {
  const ip = clientIp(req)
  if (!rateLimitPair(ip)) {
    return { status: 429 as const, body: { error: { message: "Too many pairing attempts. Wait a minute." } } }
  }
  const code = body.code?.trim() ?? ""
  if (!code) {
    return { status: 400 as const, body: { error: { message: "Provide a pairing code." } } }
  }
  const result = consumePairingCode(root, code, body.label)
  if (!result.ok) {
    return { status: 400 as const, body: { error: { message: result.message } } }
  }
  return {
    status: 200 as const,
    body: { device: result.device, token: result.token, ...devicesOverview(root) },
    token: result.token,
  }
}

export function handleRevoke(
  root: string,
  session: AuthSession | null,
  deviceId: string,
) {
  if (!session || session.role !== "owner") {
    return { status: 403 as const, body: { error: { message: "Only the owner can revoke devices." } } }
  }
  if (session.deviceId === deviceId) {
    return { status: 400 as const, body: { error: { message: "Cannot revoke the device you are using." } } }
  }
  const result = revokeDevice(root, deviceId)
  if (!result.ok) {
    return { status: 400 as const, body: { error: { message: result.message } } }
  }
  return { status: 200 as const, body: { ...devicesOverview(root), devices: result.devices } }
}

export function handleRename(
  root: string,
  session: AuthSession | null,
  deviceId: string,
  label: string,
) {
  if (!session) {
    return { status: 401 as const, body: { error: { message: "Authentication required." } } }
  }
  if (session.role !== "owner" && session.deviceId !== deviceId) {
    return { status: 403 as const, body: { error: { message: "You can only rename your own device." } } }
  }
  const result = renameDevice(root, deviceId, label)
  if (!result.ok) {
    return { status: 400 as const, body: { error: { message: result.message } } }
  }
  return { status: 200 as const, body: { ...devicesOverview(root), devices: result.devices } }
}
