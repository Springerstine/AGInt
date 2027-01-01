/** Phone-reachable hub URLs for pairing (LAN IP preferred over agint.local / 127.0.0.1). */

import { hubLanEnabled } from "../access/auth.ts"
import { lanIPv4Addresses } from "./mdns.ts"
import { HUB_HOSTNAME, hubPort, hubTlsEnabled, hubUrl } from "./urls.ts"

export type PairReachability = {
  hubLan: boolean
  preferredUrl: string
  urls: string[]
  lanIps: string[]
  warning?: string
}

function portSuffix(port: number, tls: boolean) {
  if (tls && (port === 443 || port === 80)) return ""
  if (!tls && port === 80) return ""
  return `:${port}`
}

function originForHost(hostname: string, port: number, tls: boolean) {
  const scheme = tls ? "https" : "http"
  return `${scheme}://${hostname}${portSuffix(port, tls)}`
}

/** Build origins a phone on the same Wi‑Fi can open. Prefer RFC1918 IPs over .local. */
export function pairReachability(port = hubPort()): PairReachability {
  const tls = hubTlsEnabled()
  const lan = hubLanEnabled()
  const lanIps = lan ? lanIPv4Addresses() : []
  const urls: string[] = []

  for (const ip of lanIps) {
    urls.push(originForHost(ip, port, tls))
  }
  if (lan) {
    urls.push(originForHost(HUB_HOSTNAME, port, tls))
  }
  // Loopback is useless on a phone — only include for desktop testing.
  urls.push(hubUrl(port, "127.0.0.1"))

  const preferredUrl = lanIps.length
    ? originForHost(lanIps[0]!, port, tls)
    : lan
      ? originForHost(HUB_HOSTNAME, port, tls)
      : hubUrl(port, "127.0.0.1")

  let warning: string | undefined
  if (!lan) {
    warning =
      "Hub LAN is off — phones cannot reach this PC. Enable Hub LAN in Settings, save, and redeploy."
  } else if (!lanIps.length) {
    warning =
      "No private LAN IP found. Connect Ethernet/Wi‑Fi, then redeploy. Phones often cannot resolve agint.local."
  } else if (tls) {
    warning =
      "Phone will warn about the self-signed certificate — tap Advanced → Continue/Proceed, then pair."
  }

  return {
    hubLan: lan,
    preferredUrl,
    urls: [...new Set(urls)],
    lanIps,
    warning,
  }
}

export function pairPageUrl(code: string, base = pairReachability().preferredUrl) {
  const root = base.replace(/\/$/, "")
  return `${root}/#pair?code=${encodeURIComponent(code)}`
}

export function selftestPairReachability(): string[] {
  const failures: string[] = []
  const prevLan = process.env.AGINT_HUB_LAN
  process.env.AGINT_HUB_LAN = "0"
  process.env.HANDOFF_PORT = "8080"
  const off = pairReachability(8080)
  if (!off.preferredUrl.includes("127.0.0.1")) failures.push("loopback preferred")
  if (!off.warning?.includes("Hub LAN")) failures.push("warn when lan off")
  const link = pairPageUrl("ABCDEF", "https://192.168.1.10")
  if (link !== "https://192.168.1.10/#pair?code=ABCDEF") failures.push(`pair link ${link}`)
  if (prevLan === undefined) delete process.env.AGINT_HUB_LAN
  else process.env.AGINT_HUB_LAN = prevLan
  return failures
}
