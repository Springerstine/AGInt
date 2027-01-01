/** Ensure the OS hosts file maps agint.local → 127.0.0.1 (loopback name without mDNS). */

import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"

export const AGINT_LOCAL_MARKER = "# agint-local-hub"

function hostsPath() {
  if (process.platform === "win32") {
    return join(process.env.SystemRoot ?? "C:\\Windows", "System32", "drivers", "etc", "hosts")
  }
  return "/etc/hosts"
}

export function hostsHasAgintLocal(): boolean {
  const path = hostsPath()
  if (!existsSync(path)) return false
  try {
    const text = readFileSync(path, "utf8")
    return /^[\t ]*127\.0\.0\.1[\t ]+agint\.local\b/m.test(text)
  } catch {
    return false
  }
}

function desiredLine() {
  return `127.0.0.1 agint.local ${AGINT_LOCAL_MARKER}`
}

/** Best-effort hosts edit. Returns ok=false when elevation is required. */
export function ensureAgintLocalHosts(): { ok: boolean; detail: string } {
  if (process.env.AGINT_SKIP_HOSTS === "1") {
    return { ok: hostsHasAgintLocal(), detail: "skipped (AGINT_SKIP_HOSTS=1)" }
  }
  const path = hostsPath()
  if (!existsSync(path)) {
    return { ok: false, detail: `hosts file missing: ${path}` }
  }
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    }
  }
  if (/^[\t ]*127\.0\.0\.1[\t ]+agint\.local\b/m.test(text)) {
    return { ok: true, detail: "already mapped" }
  }

  const next = `${text.replace(/\s+$/, "")}\n${desiredLine()}\n`
  try {
    writeFileSync(path, next, "utf8")
    return { ok: true, detail: `wrote ${path}` }
  } catch {
    // Fall back to elevated helper scripts on Windows / sudo on Unix.
    if (process.platform === "win32") {
      const script = join(process.cwd(), "scripts", "agint-hosts.ps1")
      const hit = spawnSync(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "enable"],
        { encoding: "utf8" },
      )
      if (hit.status === 0 && `${hit.stdout ?? ""}`.includes("enabled") && hostsHasAgintLocal()) {
        return { ok: true, detail: "enabled via PowerShell" }
      }
      // Do not echo the raw PowerShell error record — give one clean, actionable line.
      return {
        ok: false,
        detail:
          "needs an elevated shell — run ./deploy from an elevated PowerShell, or add this line to the hosts file: 127.0.0.1 agint.local",
      }
    }
    const script = join(process.cwd(), "scripts", "agint-hosts.sh")
    const hit = spawnSync("bash", [script, "enable"], { encoding: "utf8" })
    if (hit.status === 0 && hostsHasAgintLocal()) {
      return { ok: true, detail: "enabled" }
    }
    return {
      ok: false,
      detail:
        "needs root — run: echo '127.0.0.1 agint.local' | sudo tee -a /etc/hosts",
    }
  }
}

export function selftestHubHosts(): string[] {
  const failures: string[] = []
  if (!desiredLine().includes("agint.local")) failures.push("hosts line")
  // agint-hosts.ps1 must stay ASCII: PowerShell 5.1 treats a UTF-8 em-dash/arrow as a closing quote.
  try {
    const ps1 = readFileSync(join(process.cwd(), "scripts", "agint-hosts.ps1"), "utf8")
    for (let i = 0; i < ps1.length; i++) {
      if (ps1.charCodeAt(i) > 127) {
        failures.push("agint-hosts.ps1 has non-ASCII (PS 5.1)")
        break
      }
    }
    // The enable path must fail cleanly instead of dumping a stack.
    if (!ps1.includes('Write-Output "denied"')) {
      failures.push("agint-hosts.ps1 must report 'denied' cleanly on permission failure")
    }
  } catch {
    /* script not present in this checkout */
  }
  return failures
}
