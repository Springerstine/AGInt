import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  applyAutostart,
  applyBrowserHome,
  applyLoopSchedule,
  autostartEnabled,
  browserHomeEnabled,
  consolePort,
} from "./desktop.ts"
import { fingerprintOf, hubUrl } from "./hub/index.ts"
import { parseEnvFile, writeEnvUpdates } from "./load-env.ts"
import type { SettingsPatch, SettingsView } from "./settings-types.ts"

function readTlsFingerprint(root: string) {
  try {
    const certPath = join(root, "data", "tls", "hub-cert.pem")
    if (!existsSync(certPath)) return ""
    return fingerprintOf(readFileSync(certPath, "utf8"))
  } catch {
    return ""
  }
}

export type { SettingsPatch, SettingsView }

function envFile(root: string) {
  return join(root, ".env")
}

function fileEnv(root: string) {
  const path = envFile(root)
  if (!existsSync(path)) return {}
  return parseEnvFile(readFileSync(path, "utf8"))
}

function pick(file: Record<string, string>, key: string, fallback: string) {
  return file[key] ?? process.env[key] ?? fallback
}

function clampInt(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return undefined
}

function asBool(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value
  if (value === "1" || value === "true") return true
  if (value === "0" || value === "false") return false
  return undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

export function parseSettingsPatch(body: unknown): SettingsPatch {
  if (!body || typeof body !== "object") return {}
  const row = body as Record<string, unknown>
  const patch: SettingsPatch = {}
  const ctx = asNumber(row.ctx)
  if (ctx !== undefined) patch.ctx = clampInt(ctx, 512, 262144)
  const ngl = asNumber(row.ngl)
  if (ngl !== undefined) patch.ngl = clampInt(ngl, 0, 99)
  const kv4 = asBool(row.kv4)
  if (kv4 !== undefined) patch.kv4 = kv4
  const reasoningBudget = asNumber(row.reasoningBudget)
  if (reasoningBudget !== undefined) {
    patch.reasoningBudget = clampInt(reasoningBudget, -1, 262144)
  }
  const host = asString(row.host)?.trim()
  if (host) patch.host = host
  const publicPort = asNumber(row.publicPort)
  if (publicPort !== undefined) patch.publicPort = clampInt(publicPort, 1, 65535)
  const internalPort = asNumber(row.internalPort)
  if (internalPort !== undefined) patch.internalPort = clampInt(internalPort, 1, 65535)
  const consolePortValue = asNumber(row.consolePort)
  if (consolePortValue !== undefined) {
    patch.consolePort = clampInt(consolePortValue, 1, 65535)
  }
  const hostedClassifierModel = asString(row.hostedClassifierModel)?.trim()
  if (hostedClassifierModel) patch.hostedClassifierModel = hostedClassifierModel
  const classifierBackend = asString(row.classifierBackend)?.trim().toLowerCase()
  if (classifierBackend === "auto" || classifierBackend === "local" || classifierBackend === "hosted" || classifierBackend === "mock") {
    patch.classifierBackend = classifierBackend
  }
  const hostedClassifierKey = asString(row.hostedClassifierKey)
  if (hostedClassifierKey !== undefined) patch.hostedClassifierKey = hostedClassifierKey
  const agentTools = asBool(row.agentTools)
  if (agentTools !== undefined) patch.agentTools = agentTools
  const autostart = asBool(row.autostart)
  if (autostart !== undefined) patch.autostart = autostart
  const browserHome = asBool(row.browserHome)
  if (browserHome !== undefined) patch.browserHome = browserHome
  const loopGate = asBool(row.loopGate)
  if (loopGate !== undefined) patch.loopGate = loopGate
  const loopVerify = asBool(row.loopVerify)
  if (loopVerify !== undefined) patch.loopVerify = loopVerify
  const loopSchedule = asBool(row.loopSchedule)
  if (loopSchedule !== undefined) patch.loopSchedule = loopSchedule
  const maxAgentTurns = asNumber(row.maxAgentTurns)
  if (maxAgentTurns !== undefined) patch.maxAgentTurns = clampInt(maxAgentTurns, 1, 200)
  const maxWallClockSec = asNumber(row.maxWallClockSec)
  if (maxWallClockSec !== undefined) {
    patch.maxWallClockSec = clampInt(maxWallClockSec, 30, 86_400)
  }
  const hubLan = asBool(row.hubLan)
  if (hubLan !== undefined) patch.hubLan = hubLan
  const homeEnabled = asBool(row.homeEnabled)
  if (homeEnabled !== undefined) patch.homeEnabled = homeEnabled
  const haUrl = asString(row.haUrl)?.trim()
  if (haUrl !== undefined) patch.haUrl = haUrl
  const haToken = asString(row.haToken)
  if (haToken !== undefined) patch.haToken = haToken
  return patch
}

function maskKey(key: string) {
  const trimmed = key.trim()
  if (!trimmed) return ""
  if (trimmed.length <= 8) return "••••"
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`
}

function isMasked(value: string) {
  return value.includes("…") || value.includes("•")
}

export function readSettings(root: string): SettingsView {
  const file = fileEnv(root)
  const key = pick(file, "HOSTED_CLASSIFIER_API_KEY", "").trim()
  const haToken = pick(file, "HA_TOKEN", "").trim()
  const haUrl = pick(file, "HA_URL", "").trim()
  const haFlag = pick(file, "AGINT_HA", "").trim().toLowerCase()
  const legacyHomeFlag = pick(file, "AGINT_HOME", "").trim().toLowerCase()
  const legacyIsBool =
    legacyHomeFlag === "0" ||
    legacyHomeFlag === "1" ||
    legacyHomeFlag === "true" ||
    legacyHomeFlag === "false" ||
    legacyHomeFlag === "on" ||
    legacyHomeFlag === "off"
  const homeOn = (() => {
    if (haFlag === "1" || haFlag === "true" || haFlag === "on") return true
    if (haFlag === "0" || haFlag === "false" || haFlag === "off") return false
    if (legacyIsBool) {
      return legacyHomeFlag === "1" || legacyHomeFlag === "true" || legacyHomeFlag === "on"
    }
    return Boolean(haUrl && haToken)
  })()
  return {
    ctx: Number(pick(file, "BONSAI_CTX", "32768")),
    ngl: Number(pick(file, "BONSAI_NGL", "99")),
    kv4: pick(file, "BONSAI_KV4", "") === "1",
    reasoningBudget: Number(pick(file, "BONSAI_REASONING_BUDGET", "2048")),
    host: pick(file, "HANDOFF_HOST", "127.0.0.1"),
    publicPort: Number(pick(file, "HANDOFF_PORT", "8080")),
    internalPort: Number(pick(file, "BONSAI_INTERNAL_PORT", "18080")),
    consolePort: Number(pick(file, "CONSOLE_PORT", String(consolePort()))),
    classifierBackend: pick(file, "CLASSIFIER_BACKEND", "local"),
    hostedClassifierModel: pick(file, "HOSTED_CLASSIFIER_MODEL", "jev-latest"),
    hostedClassifierKeySet: Boolean(key),
    hostedClassifierKeyMasked: maskKey(key),
    agentTools: pick(file, "AGINT_AGENT", "1") !== "0",
    autostart: autostartEnabled(root),
    browserHome: browserHomeEnabled(root),
    loopGate: pick(file, "AGINT_LOOP_GATE", "1") !== "0",
    loopVerify: pick(file, "AGINT_LOOP_VERIFY", "1") !== "0",
    loopSchedule: pick(file, "AGINT_LOOP_SCHEDULE", "0") === "1",
    maxAgentTurns: Number(pick(file, "AGINT_MAX_AGENT_TURNS", "12")),
    maxWallClockSec: Number(pick(file, "AGINT_MAX_WALL_SEC", "600")),
    hubLan: pick(file, "AGINT_HUB_LAN", "0") === "1",
    hubAuth: pick(file, "AGINT_HUB_AUTH", "0") === "1",
    hubTls: pick(file, "AGINT_HUB_TLS", "0") === "1",
    hubUrl: hubUrl(Number(pick(file, "HANDOFF_PORT", "8080"))),
    tlsFingerprint: readTlsFingerprint(root),
    homeEnabled: homeOn,
    haUrl,
    haTokenSet: Boolean(haToken),
    restartHint:
      "Apply changes writes .env and restarts AGInt (hub, Bonsai, decision kernel) so VRAM, ports, hub LAN/TLS, and --agent take effect. Loop gate/caps and decision kernel backend also apply on the next classify call. Home Assistant URL/token apply on the next home request. Device invites apply immediately.",
  }
}

export function applySettings(root: string, patch: SettingsPatch) {
  const current = readSettings(root)
  const updates: Record<string, string | null> = {}
  const notes: string[] = []

  if (patch.ctx !== undefined) updates.BONSAI_CTX = String(patch.ctx)
  if (patch.ngl !== undefined) updates.BONSAI_NGL = String(patch.ngl)
  if (patch.kv4 !== undefined) updates.BONSAI_KV4 = patch.kv4 ? "1" : null
  if (patch.reasoningBudget !== undefined) {
    updates.BONSAI_REASONING_BUDGET = String(patch.reasoningBudget)
  }
  if (patch.host !== undefined) {
    updates.HANDOFF_HOST = patch.host
    // Never couple Bonsai bind to the hub host — workers stay loopback.
  }
  if (patch.publicPort !== undefined) updates.HANDOFF_PORT = String(patch.publicPort)
  if (patch.internalPort !== undefined) {
    updates.BONSAI_INTERNAL_PORT = String(patch.internalPort)
  }
  if (patch.consolePort !== undefined) updates.CONSOLE_PORT = String(patch.consolePort)
  if (patch.classifierBackend !== undefined) updates.CLASSIFIER_BACKEND = patch.classifierBackend
  if (patch.hostedClassifierModel !== undefined) updates.HOSTED_CLASSIFIER_MODEL = patch.hostedClassifierModel
  if (patch.hostedClassifierKey !== undefined && patch.hostedClassifierKey.trim() && !isMasked(patch.hostedClassifierKey)) {
    updates.HOSTED_CLASSIFIER_API_KEY = patch.hostedClassifierKey.trim()
  }
  if (patch.agentTools !== undefined) updates.AGINT_AGENT = patch.agentTools ? "1" : "0"
  if (patch.autostart !== undefined) updates.AGINT_AUTOSTART = patch.autostart ? "1" : "0"
  if (patch.browserHome !== undefined) updates.AGINT_BROWSER_HOME = patch.browserHome ? "1" : "0"
  if (patch.loopGate !== undefined) updates.AGINT_LOOP_GATE = patch.loopGate ? "1" : "0"
  if (patch.loopVerify !== undefined) updates.AGINT_LOOP_VERIFY = patch.loopVerify ? "1" : "0"
  if (patch.loopSchedule !== undefined) {
    updates.AGINT_LOOP_SCHEDULE = patch.loopSchedule ? "1" : "0"
  }
  if (patch.maxAgentTurns !== undefined) {
    updates.AGINT_MAX_AGENT_TURNS = String(patch.maxAgentTurns)
  }
  if (patch.maxWallClockSec !== undefined) {
    updates.AGINT_MAX_WALL_SEC = String(patch.maxWallClockSec)
  }
  if (patch.hubLan !== undefined) {
    updates.AGINT_HUB_LAN = patch.hubLan ? "1" : "0"
    // LAN hub always enables device auth + TLS; bind all interfaces when on.
    if (patch.hubLan) {
      updates.AGINT_HUB_AUTH = "1"
      updates.AGINT_HUB_TLS = "1"
      updates.HANDOFF_HOST = "0.0.0.0"
      // Portless https://agint.local needs 443 (falls back to 8443 if bind fails).
      const currentPort = Number(pick(fileEnv(root), "HANDOFF_PORT", String(current.publicPort)))
      if (!Number.isFinite(currentPort) || currentPort === 8080 || currentPort === 80) {
        updates.HANDOFF_PORT = "443"
      }
      notes.push(
        "Hub LAN on: device pairing + TLS, bind 0.0.0.0, prefer port 443 for https://agint.local (no port). Claim owner on this machine, then invite phones. Redeploy; Windows may need an elevated terminal to bind 443.",
      )
    } else {
      updates.HANDOFF_HOST = "127.0.0.1"
      updates.AGINT_HUB_TLS = "0"
      const currentPort = Number(pick(fileEnv(root), "HANDOFF_PORT", String(current.publicPort)))
      if (currentPort === 443 || currentPort === 8443) {
        updates.HANDOFF_PORT = "8080"
      }
      notes.push("Hub LAN off: loopback http://127.0.0.1:8080 only. agint.local is not advertised.")
    }
  }
  if (patch.homeEnabled !== undefined) {
    updates.AGINT_HA = patch.homeEnabled ? "1" : "0"
    // Clear a mistaken AGINT_HOME=0/1 flag so deploy treats AGINT_HOME as a path again.
    const currentHome = pick(fileEnv(root), "AGINT_HOME", "").trim().toLowerCase()
    if (
      currentHome === "0" ||
      currentHome === "1" ||
      currentHome === "true" ||
      currentHome === "false" ||
      currentHome === "on" ||
      currentHome === "off"
    ) {
      updates.AGINT_HOME = null
      notes.push("Cleared AGINT_HOME flag — that env var is the program path; Home Assistant uses AGINT_HA.")
    }
  }
  if (patch.haUrl !== undefined) {
    const trimmed = patch.haUrl.trim().replace(/\/+$/, "")
    updates.HA_URL = trimmed || null
  }
  if (patch.haToken !== undefined && patch.haToken.trim() && !isMasked(patch.haToken)) {
    updates.HA_TOKEN = patch.haToken.trim()
  }

  writeEnvUpdates(
    envFile(root),
    updates,
    `# Updated from ./settings on ${new Date().toISOString().slice(0, 10)}.`,
    { overwriteSecrets: true },
  )

  for (const [key, value] of Object.entries(updates)) {
    if (value === null) delete process.env[key]
    else process.env[key] = value
  }

  if (patch.autostart !== undefined && patch.autostart !== current.autostart) {
    const result = applyAutostart(patch.autostart, root)
    notes.push(result.ok ? `Autostart ${patch.autostart ? "on" : "off"}.` : result.detail)
  }
  if (patch.browserHome !== undefined && patch.browserHome !== current.browserHome) {
    const result = applyBrowserHome(patch.browserHome, root)
    notes.push(result.ok ? `Browser home ${patch.browserHome ? "on" : "off"}.` : result.detail)
  }
  if (patch.loopSchedule !== undefined && patch.loopSchedule !== current.loopSchedule) {
    const result = applyLoopSchedule(patch.loopSchedule, root)
    notes.push(
      result.ok
        ? `Overnight loop schedule ${patch.loopSchedule ? "on" : "off"}.`
        : result.detail,
    )
  }

  return { settings: readSettings(root), notes }
}

export function selftestSettingsState(): string[] {
  const failures: string[] = []
  const masked = maskKey("tsk_abcdefghijklmnop")
  if (!masked.startsWith("tsk_") || !masked.includes("…")) failures.push(`mask ${masked}`)
  if (!isMasked("tsk_…mnop")) failures.push("masked detector")
  const parsed = parseSettingsPatch({
    ctx: "16384",
    kv4: "1",
    agentTools: false,
    homeEnabled: true,
    haUrl: "http://homeassistant.local:8123",
  })
  if (
    parsed.ctx !== 16384 ||
    parsed.kv4 !== true ||
    parsed.agentTools !== false ||
    parsed.homeEnabled !== true ||
    parsed.haUrl !== "http://homeassistant.local:8123"
  ) {
    failures.push(`parse patch ${JSON.stringify(parsed)}`)
  }
  const prevSkip = process.env.AGINT_SKIP_DESKTOP
  const prevCtx = process.env.BONSAI_CTX
  const prevKv = process.env.BONSAI_KV4
  process.env.AGINT_SKIP_DESKTOP = "1"
  delete process.env.BONSAI_CTX
  delete process.env.BONSAI_KV4
  const dir = mkdtempSync(join(tmpdir(), "agint-settings-"))
  try {
    writeFileSync(join(dir, ".env"), "BONSAI_CTX=8192\nAGINT_AUTOSTART=0\n")
    const before = readSettings(dir)
    if (before.ctx !== 8192) failures.push(`read ctx ${before.ctx}`)
    applySettings(dir, {
      ctx: 32768,
      kv4: true,
      homeEnabled: true,
      haUrl: "http://ha.local:8123/",
      haToken: "secret-token-value",
    })
    const file = readFileSync(join(dir, ".env"), "utf8")
    if (!file.includes("BONSAI_CTX=32768")) failures.push("write BONSAI_CTX")
    if (!file.includes("BONSAI_KV4=1")) failures.push("write BONSAI_KV4")
    if (!file.includes("AGINT_HA=1")) failures.push("write AGINT_HA")
    if (file.includes("AGINT_HOME=1")) failures.push("must not write AGINT_HOME as HA flag")
    if (!file.includes("HA_URL=http://ha.local:8123")) failures.push("write HA_URL")
    if (!file.includes("HA_TOKEN=secret-token-value")) failures.push("write HA_TOKEN")
    const after = readSettings(dir)
    if (after.ctx !== 32768) failures.push("reread ctx")
    if (!after.homeEnabled || !after.haTokenSet || after.haUrl !== "http://ha.local:8123") {
      failures.push(`reread home ${JSON.stringify(after)}`)
    }
    // Migrates legacy AGINT_HOME=1 boolean out of the path slot.
    writeFileSync(join(dir, ".env"), "AGINT_HOME=1\nHA_URL=http://ha.local:8123\nHA_TOKEN=x\n")
    applySettings(dir, { homeEnabled: true })
    const migrated = readFileSync(join(dir, ".env"), "utf8")
    if (!migrated.includes("AGINT_HA=1")) failures.push("migrate AGINT_HA")
    if (/^AGINT_HOME=1$/m.test(migrated)) failures.push("migrate must clear AGINT_HOME=1")
  } finally {
    rmSync(dir, { recursive: true, force: true })
    if (prevSkip === undefined) delete process.env.AGINT_SKIP_DESKTOP
    else process.env.AGINT_SKIP_DESKTOP = prevSkip
    if (prevCtx === undefined) delete process.env.BONSAI_CTX
    else process.env.BONSAI_CTX = prevCtx
    if (prevKv === undefined) delete process.env.BONSAI_KV4
    else process.env.BONSAI_KV4 = prevKv
  }
  return failures
}
