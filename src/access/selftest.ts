import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  assertSafeHubBind,
  authorizeRequest,
  devicesPublicStatus,
  extractSessionToken,
  handleClaimOwner,
  handleCreateInvite,
  handlePair,
  handleRevoke,
  hubAuthEnabled,
  isAllowedClientIp,
  isPrivateLanIp,
  parseCookies,
  resetPairRateLimit,
} from "./auth.ts"
import {
  claimOwner,
  consumePairingCode,
  createPairingCode,
  hasOwner,
  loadStore,
  resolveToken,
  revokeDevice,
} from "./store.ts"

export function selftestAccess(): string[] {
  const failures: string[] = []
  const dir = mkdtempSync(join(tmpdir(), "agint-access-"))
  const prevAuth = process.env.AGINT_HUB_AUTH
  const prevLan = process.env.AGINT_HUB_LAN
  const prevHost = process.env.HANDOFF_HOST
  process.env.AGINT_HUB_AUTH = "1"
  delete process.env.AGINT_HUB_LAN
  process.env.HANDOFF_HOST = "127.0.0.1"
  resetPairRateLimit()

  try {
    if (!hubAuthEnabled()) failures.push("hub auth should be on")
    if (!isPrivateLanIp("192.168.1.10")) failures.push("private 192.168")
    if (!isPrivateLanIp("10.0.0.5")) failures.push("private 10")
    if (!isPrivateLanIp("172.16.0.2")) failures.push("private 172")
    if (isPrivateLanIp("8.8.8.8")) failures.push("8.8.8.8 not private")
    if (!isAllowedClientIp("127.0.0.1")) failures.push("loopback allowed")
    if (isAllowedClientIp("1.1.1.1")) failures.push("public not allowed")

    const cookies = parseCookies("a=1; agint_session=tok%2B1; b=2")
    if (cookies.agint_session !== "tok+1") failures.push(`cookie parse ${cookies.agint_session}`)

    if (hasOwner(loadStore(dir))) failures.push("empty store has owner")

    const denied = authorizeRequest(dir, fakeReq("10.0.0.8"), "/v1/chat/completions")
    if (denied.ok) failures.push("lan without owner should fail")
    if (!denied.ok && denied.status !== 403) failures.push(`lan status ${denied.status}`)

    const loop = authorizeRequest(dir, fakeReq("127.0.0.1"), "/v1/chat/completions")
    if (!loop.ok) failures.push("loopback without owner should pass")

    process.env.AGINT_HUB_LAN = "1"
    process.env.HANDOFF_HOST = "0.0.0.0"
    const wan = authorizeRequest(dir, fakeReq("203.0.113.9"), "/health")
    if (wan.ok) failures.push("public ip should be blocked on hub lan")
    if (!wan.ok && wan.status !== 403) failures.push(`wan status ${wan.status}`)
    const spa = authorizeRequest(dir, fakeReq("192.168.0.20", {}, "GET"), "/")
    if (!spa.ok) failures.push("private lan should load spa")
    delete process.env.AGINT_HUB_LAN
    process.env.HANDOFF_HOST = "127.0.0.1"

    process.env.AGINT_HUB_AUTH = "0"
    process.env.HANDOFF_HOST = "0.0.0.0"
    if (!hubAuthEnabled()) failures.push("auth forced on for non-loopback bind")
    const unsafe = assertSafeHubBind()
    if (unsafe.ok) failures.push("assertSafeHubBind should fail auth=0 + 0.0.0.0")
    process.env.AGINT_HUB_AUTH = "1"
    const safe = assertSafeHubBind()
    if (!safe.ok) failures.push("assertSafeHubBind should pass with auth on")
    process.env.HANDOFF_HOST = "127.0.0.1"

    const claim = handleClaimOwner(dir, fakeReq("10.0.0.2"), { label: "Nope" })
    if (claim.status !== 403) failures.push("remote claim should 403")

    const owner = handleClaimOwner(dir, fakeReq("127.0.0.1"), { label: "Desk" })
    if (owner.status !== 200 || !("token" in owner) || !owner.token) {
      failures.push(`claim owner ${owner.status}`)
    }
    const ownerToken = "token" in owner && owner.token ? owner.token : "missing-owner-token"
    if (!resolveToken(dir, ownerToken)) failures.push("owner token missing")

    const pub = devicesPublicStatus(dir)
    if (!pub.ownerClaimed) failures.push("public status ownerClaimed")
    if ("devices" in pub) failures.push("public status leaked devices")
    if ("pairing" in pub) failures.push("public status leaked pairing")

    const claim2 = claimOwner(dir, "Other")
    if (claim2.ok) failures.push("second owner claim should fail")

    const invite = handleCreateInvite(
      dir,
      { deviceId: "x", label: "Desk", role: "owner", token: ownerToken },
      { label: "Phone" },
    )
    if (invite.status !== 200 || !("body" in invite)) failures.push("invite failed")
    const code =
      invite.status === 200 && invite.body && "code" in invite.body
        ? String(invite.body.code)
        : ""
    if (code.length < 6) failures.push(`pair code ${code}`)

    const pairBad = handlePair(dir, fakeReq("10.0.0.9"), { code: "WRONGCOD" })
    if (pairBad.status !== 400) failures.push("bad pair should 400")

    const pair = handlePair(dir, fakeReq("10.0.0.9"), { code, label: "Pixel" })
    if (pair.status !== 200 || !("token" in pair) || !pair.token) {
      failures.push(`pair ${pair.status}`)
    }
    const memberToken = "token" in pair && pair.token ? pair.token : "missing-member-token"

    const pairReuse = consumePairingCode(dir, code)
    if (pairReuse.ok) failures.push("pairing code should be single-use")

    const authed = authorizeRequest(
      dir,
      fakeReq("10.0.0.9", { authorization: `Bearer ${memberToken}` }),
      "/v1/chat/completions",
    )
    if (!authed.ok || !authed.session) failures.push("member bearer should auth")

    const unauthed = authorizeRequest(dir, fakeReq("10.0.0.9"), "/v1/chat/completions")
    if (unauthed.ok) failures.push("unauthed lan should fail after owner")

    const loopAfterOwner = authorizeRequest(dir, fakeReq("127.0.0.1"), "/v1/chat/completions")
    if (!loopAfterOwner.ok) failures.push("loopback should stay trusted after owner claim")

    const publicPair = authorizeRequest(dir, fakeReq("10.0.0.9"), "/handoff/devices/pair")
    if (!publicPair.ok) failures.push("pair path should stay public")

    const store = loadStore(dir)
    const ownerRow = store.devices.find((d) => d.role === "owner" && !d.revokedAt)
    const member = store.devices.find((d) => d.role === "member")
    if (!member || !ownerRow) failures.push("missing member")
    else {
      const revoked = handleRevoke(
        dir,
        {
          deviceId: ownerRow.id,
          label: "Desk",
          role: "owner",
          token: ownerToken,
        },
        member.id,
      )
      if (revoked.status !== 200) failures.push(`revoke ${revoked.status}`)
      if (resolveToken(dir, memberToken)) failures.push("revoked token still works")
    }

    const inviteDirect = createPairingCode(dir, "Tablet")
    if (!inviteDirect.ok) failures.push("createPairingCode after revoke")
    else {
      const again = consumePairingCode(dir, inviteDirect.code, "iPad")
      if (!again.ok) failures.push("second pair failed")
    }

    const onlyOwner = loadStore(dir).devices.find((d) => d.role === "owner" && !d.revokedAt)
    if (onlyOwner) {
      const bad = revokeDevice(dir, onlyOwner.id)
      if (bad.ok) failures.push("should not revoke only owner")
    }

    const tokenFromCookie = extractSessionToken(
      fakeReq("127.0.0.1", {
        cookie: `agint_session=${encodeURIComponent(ownerToken)}`,
      }),
    )
    if (tokenFromCookie !== ownerToken) failures.push("cookie token extract")
  } finally {
    rmSync(dir, { recursive: true, force: true })
    if (prevAuth === undefined) delete process.env.AGINT_HUB_AUTH
    else process.env.AGINT_HUB_AUTH = prevAuth
    if (prevLan === undefined) delete process.env.AGINT_HUB_LAN
    else process.env.AGINT_HUB_LAN = prevLan
    if (prevHost === undefined) delete process.env.HANDOFF_HOST
    else process.env.HANDOFF_HOST = prevHost
    resetPairRateLimit()
  }

  return failures
}

function fakeReq(
  ip: string,
  headers: Record<string, string> = {},
  method = "GET",
): import("node:http").IncomingMessage {
  return {
    socket: { remoteAddress: ip },
    headers,
    method,
  } as import("node:http").IncomingMessage
}
