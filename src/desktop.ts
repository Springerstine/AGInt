import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { hubUrl } from "./hub/urls.ts"

export const CONSOLE_PORT_DEFAULT = 43173
export const TASK_NAME = "AGInt"

export function consolePort() {
  return Number(process.env.CONSOLE_PORT ?? CONSOLE_PORT_DEFAULT)
}

/** Loopback HTTP default 8080; LAN TLS uses 443/8443 when Hub LAN is on. */
export function publicHubPort() {
  return Number(process.env.HANDOFF_PORT ?? 8080)
}

/** Primary product URL (TLS hub on agint.local when Hub LAN/TLS enabled). */
export function hubPageUrl(port = publicHubPort()) {
  return `${hubUrl(port)}/`
}

function preferHubOrigin() {
  return (
    process.env.AGINT_HUB_AUTH === "1" ||
    process.env.AGINT_HUB_LAN === "1" ||
    process.env.AGINT_HUB_TLS === "1" ||
    Boolean(process.env.HANDOFF_PORT?.trim())
  )
}

export function orchestratorUrl(port = consolePort()) {
  if (preferHubOrigin()) {
    return `${hubUrl(publicHubPort())}/#orchestrator`
  }
  return `http://127.0.0.1:${port}/#orchestrator`
}

export function settingsPageUrl(port = consolePort()) {
  if (preferHubOrigin()) {
    return `${hubUrl(publicHubPort())}/#settings`
  }
  return `http://127.0.0.1:${port}/#settings`
}

export function chatPageUrl() {
  // Product home is always the hub #chat origin (loopback HTTP or TLS LAN).
  return `${hubUrl(publicHubPort())}/#chat`
}

/** Browser homepage / new-tab target — product chat, not console #handoff. */
export function browserHomeUrl() {
  return chatPageUrl()
}

export function skipDesktop() {
  return process.env.AGINT_SKIP_DESKTOP === "1"
}

function ps(script: string, extra: string[], root: string) {
  return spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...extra], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  })
}

function sh(script: string, extra: string[], root: string) {
  return spawnSync("bash", [script, ...extra], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  })
}

export function applyAutostart(enabled: boolean, root: string) {
  if (skipDesktop()) return { ok: true, detail: "skipped (AGINT_SKIP_DESKTOP=1)" }
  const action = enabled ? "enable" : "disable"
  const hit =
    process.platform === "win32"
      ? ps(join(root, "scripts", "agint-autostart.ps1"), [action], root)
      : sh(join(root, "scripts", "agint-autostart.sh"), [action], root)
  const detail = `${hit.stdout ?? ""}${hit.stderr ?? ""}`.trim()
  return { ok: hit.status === 0, detail }
}

export function autostartEnabled(root: string) {
  if (skipDesktop()) return process.env.AGINT_AUTOSTART !== "0"
  const hit =
    process.platform === "win32"
      ? ps(join(root, "scripts", "agint-autostart.ps1"), ["status"], root)
      : sh(join(root, "scripts", "agint-autostart.sh"), ["status"], root)
  return (hit.stdout ?? "").includes("enabled")
}

export function applyBrowserHome(enabled: boolean, root: string) {
  if (skipDesktop()) return { ok: true, detail: "skipped (AGINT_SKIP_DESKTOP=1)" }
  const action = enabled ? "enable" : "disable"
  const env = { ...process.env, AGINT_ORCHESTRATOR_URL: browserHomeUrl() }
  const hit =
    process.platform === "win32"
      ? spawnSync("powershell.exe", [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          join(root, "scripts", "agint-browser-home.ps1"),
          action,
        ], { cwd: root, encoding: "utf8", env })
      : spawnSync("bash", [join(root, "scripts", "agint-browser-home.sh"), action], {
          cwd: root,
          encoding: "utf8",
          env,
        })
  const detail = `${hit.stdout ?? ""}${hit.stderr ?? ""}`.trim()
  return { ok: hit.status === 0, detail }
}

export function browserHomeEnabled(root: string) {
  if (skipDesktop()) return process.env.AGINT_BROWSER_HOME !== "0"
  const env = { ...process.env, AGINT_ORCHESTRATOR_URL: browserHomeUrl() }
  const hit =
    process.platform === "win32"
      ? spawnSync("powershell.exe", [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          join(root, "scripts", "agint-browser-home.ps1"),
          "status",
        ], { cwd: root, encoding: "utf8", env })
      : spawnSync("bash", [join(root, "scripts", "agint-browser-home.sh"), "status"], {
          cwd: root,
          encoding: "utf8",
          env,
        })
  return (hit.stdout ?? "").includes("enabled")
}

export function openInBrowser(url: string) {
  if (process.platform === "win32") {
    return spawnSync("cmd.exe", ["/c", "start", "", url], { encoding: "utf8" })
  }
  if (process.platform === "darwin") {
    return spawnSync("open", [url], { encoding: "utf8" })
  }
  return spawnSync("xdg-open", [url], { encoding: "utf8" })
}

/** Resolve the Tauri floating-shell binary if a release build exists. */
export function shellBinaryPath(root: string) {
  const winBin = join(
    root,
    "desktop",
    "src-tauri",
    "target",
    "release",
    "agint-shell.exe",
  )
  const unixBin = join(root, "desktop", "src-tauri", "target", "release", "agint-shell")
  if (process.platform === "win32" && existsSync(winBin)) return winBin
  if (process.platform !== "win32" && existsSync(unixBin)) return unixBin
  return null
}

/**
 * Launch the WebView2 / Tauri floating shell when built.
 * No-op if missing — deploy must not fail without the shell.
 */
export function launchShell(root: string) {
  if (skipDesktop()) return { ok: true, detail: "skipped (AGINT_SKIP_DESKTOP=1)" }
  if (process.env.AGINT_SHELL === "0") return { ok: true, detail: "skipped (AGINT_SHELL=0)" }
  const bin = shellBinaryPath(root)
  if (!bin) return { ok: true, detail: "shell binary not built (cd desktop && npm run build)" }
  try {
    const child = spawn(bin, [], {
      cwd: root,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    })
    child.unref()
    return { ok: true, detail: `launched ${bin}` }
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "shell launch failed",
    }
  }
}

/** Optional overnight loop scheduler (cron / Task Scheduler). Single entrypoint: scripts/agint-loop.sh */
export function applyLoopSchedule(enabled: boolean, root: string) {
  if (skipDesktop()) return { ok: true, detail: "skipped (AGINT_SKIP_DESKTOP=1)" }
  const action = enabled ? "enable" : "disable"
  const hit =
    process.platform === "win32"
      ? ps(join(root, "scripts", "agint-loop-schedule.ps1"), [action], root)
      : sh(join(root, "scripts", "agint-loop-schedule.sh"), [action], root)
  const detail = `${hit.stdout ?? ""}${hit.stderr ?? ""}`.trim()
  return { ok: hit.status === 0, detail: detail || (enabled ? "enabled" : "disabled") }
}

export function loopScheduleEnabled(root: string) {
  if (skipDesktop()) return process.env.AGINT_LOOP_SCHEDULE === "1"
  const hit =
    process.platform === "win32"
      ? ps(join(root, "scripts", "agint-loop-schedule.ps1"), ["status"], root)
      : sh(join(root, "scripts", "agint-loop-schedule.sh"), ["status"], root)
  return (hit.stdout ?? "").includes("enabled")
}

export function selftestDesktop(): string[] {
  const failures: string[] = []
  if (!orchestratorUrl(43173).includes("#orchestrator") && !orchestratorUrl(43173).includes("#handoff")) {
    failures.push("orchestrator hash")
  }
  if (!settingsPageUrl(43173).endsWith("/#settings") && !settingsPageUrl(43173).includes("#settings")) {
    failures.push("settings hash")
  }
  if (!chatPageUrl().includes("#chat")) failures.push("chat hash")
  if (!browserHomeUrl().includes("#chat")) failures.push("browser home must be #chat")
  if (publicHubPort() !== Number(process.env.HANDOFF_PORT ?? 8080)) {
    failures.push("public hub port default")
  }
  if (!hubPageUrl(8080).includes("agint.local") && !hubPageUrl(8080).includes("127.0.0.1")) {
    if (!/^https?:\/\//.test(hubPageUrl(8080))) failures.push("hub page url")
  }
  // shellBinaryPath may be null — that is fine until `cd desktop && npm run build`
  return failures
}
