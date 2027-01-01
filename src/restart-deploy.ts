import { spawn } from "node:child_process"
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { escapeCmdArgument, POWERSHELL_EXE } from "./spawn-win.ts"

/** Hub exits with this code so parent ./deploy relaunches the stack with new .env. */
export const SETTINGS_RESTART_CODE = 75

/** Skip when tests or operators pin AGINT_SKIP_RESTART / AGINT_SKIP_DESKTOP. */
export function restartAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.AGINT_SKIP_RESTART === "1" || env.AGINT_SKIP_RESTART === "true") return false
  if (env.AGINT_ALLOW_RESTART === "1" || env.AGINT_ALLOW_RESTART === "true") return true
  if (env.AGINT_SKIP_DESKTOP === "1" || env.AGINT_SKIP_DESKTOP === "true") return false
  return true
}

/**
 * True when this hub was started by ./deploy (HANDOFF_PROXY=1). In that case the
 * parent watches for SETTINGS_RESTART_CODE and relaunches — no orphan helper.
 */
export function restartViaParentDeploy(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.HANDOFF_PROXY === "1" || env.HANDOFF_PROXY === "true"
}

/**
 * Fallback when the hub is not under ./deploy: spawn a helper that outlives this
 * process. On Windows, Node detached children still die with the npm Job Object,
 * so we break out via cmd `start` / Start-Process.
 */
export function scheduleRedeploy(root: string): { ok: boolean; detail: string } {
  if (!restartAllowed()) {
    return { ok: false, detail: "Restart skipped (AGINT_SKIP_RESTART or AGINT_SKIP_DESKTOP)." }
  }
  const win = process.platform === "win32"
  const script = win
    ? join(root, "scripts", "restart-after-settings.ps1")
    : join(root, "scripts", "restart-after-settings.sh")
  if (!existsSync(script)) {
    return { ok: false, detail: `Missing restart helper: ${script}` }
  }

  const logDir = join(root, "logs")
  try {
    mkdirSync(logDir, { recursive: true })
  } catch {
    /* optional */
  }
  const logFile = join(logDir, "restart-after-settings.log")

  try {
    if (win) {
      // `start` creates a process outside the current Job Object so it survives
      // when handoff + deploy exit. Title "" is required by cmd start syntax.
      const inner = [
        POWERSHELL_EXE,
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script,
        "-LogFile",
        logFile,
      ]
        .map(escapeCmdArgument)
        .join(" ")
      const child = spawn(
        process.env.ComSpec || "cmd.exe",
        ["/d", "/s", "/c", `start "AGInt-restart" /min ${inner}`],
        {
          cwd: root,
          detached: true,
          stdio: "ignore",
          windowsHide: true,
          shell: false,
          env: { ...process.env },
        },
      )
      child.unref()
    } else {
      const child = spawn("setsid", ["bash", script, logFile], {
        cwd: root,
        detached: true,
        stdio: "ignore",
        shell: false,
        env: { ...process.env },
      })
      child.on("error", () => {
        // setsid missing — fall back to detached bash
        const fallback = spawn("bash", [script, logFile], {
          cwd: root,
          detached: true,
          stdio: "ignore",
          shell: false,
          env: { ...process.env },
        })
        fallback.unref()
      })
      child.unref()
    }
    return { ok: true, detail: `Redeploy scheduled (log: ${logFile}).` }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, detail: `Could not schedule redeploy: ${message}` }
  }
}

export function selftestRestartDeploy(): string[] {
  const failures: string[] = []
  if (restartAllowed({ AGINT_SKIP_RESTART: "1" })) {
    failures.push("AGINT_SKIP_RESTART must block restart")
  }
  if (restartAllowed({ AGINT_SKIP_DESKTOP: "1" })) {
    failures.push("AGINT_SKIP_DESKTOP must block restart")
  }
  if (!restartAllowed({ AGINT_SKIP_DESKTOP: "1", AGINT_ALLOW_RESTART: "1" })) {
    failures.push("AGINT_ALLOW_RESTART must override skip desktop")
  }
  if (!restartAllowed({})) {
    failures.push("empty env should allow restart")
  }
  if (!restartViaParentDeploy({ HANDOFF_PROXY: "1" })) {
    failures.push("HANDOFF_PROXY=1 must use parent deploy restart")
  }
  if (restartViaParentDeploy({})) {
    failures.push("empty env must not claim parent deploy")
  }
  if (SETTINGS_RESTART_CODE !== 75) failures.push("SETTINGS_RESTART_CODE")
  const missing = scheduleRedeploy(join(process.cwd(), "__agint_no_such_root__"))
  if (missing.ok) failures.push("missing script must fail schedule")
  return failures
}
