import { spawnSync, type SpawnOptions } from "node:child_process"
import { extname } from "node:path"

/** Node 20+ on Windows refuses to CreateProcess a .cmd/.bat without a shell. */
export function commandNeedsWindowsShell(command: string): boolean {
  const ext = extname(command).toLowerCase()
  return ext === ".cmd" || ext === ".bat"
}

/** Quote one argv token for `cmd.exe /d /s /c`. */
export function escapeCmdArgument(value: string): string {
  if (value.length === 0) return '""'
  if (!/[\s"]/u.test(value)) return value
  return `"${value.replace(/"/g, '""')}"`
}

/**
 * Rewrite `.cmd` / `.bat` through `cmd.exe` so we never pass an args array with
 * `shell: true` (Node 24 DEP0190 during `npm run build` on Windows).
 */
export function normalizeWindowsSpawn(
  command: string,
  args: string[],
  win: boolean,
): { command: string; args: string[]; shell: false } {
  if (!win || !commandNeedsWindowsShell(command)) {
    return { command, args, shell: false }
  }
  const line = [command, ...args].map(escapeCmdArgument).join(" ")
  return {
    command: process.env.ComSpec || "cmd.exe",
    args: ["/d", "/s", "/c", line],
    shell: false,
  }
}

/**
 * Options for every child `./deploy` starts.
 *
 * Do not set `windowsHide` when stdio is inherit — Node 20+ on Windows
 * throws `spawn EINVAL` (the failure after "Waiting for Bonsai…").
 * Always set `shell: false`. Route `.cmd`/`.bat` through `normalizeWindowsSpawn`
 * first so CreateProcess still works without DEP0190.
 */
export function spawnChildOptions(input: {
  cwd: string
  env: NodeJS.ProcessEnv
  win: boolean
  command: string
}): SpawnOptions {
  return {
    cwd: input.cwd,
    env: input.env,
    stdio: "inherit",
    shell: false,
  }
}

export const POWERSHELL_EXE = "powershell.exe"

export function powershellFileArgs(script: string, extra: string[] = []): string[] {
  return ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...extra]
}

export function nodeStripTypesArgs(script: string): string[] {
  return [
    "--experimental-strip-types",
    "--disable-warning=ExperimentalWarning",
    script,
  ]
}

export function selftestSpawnWin(): string[] {
  const failures: string[] = []

  if (!commandNeedsWindowsShell("npm.cmd")) {
    failures.push("npm.cmd must use a Windows shell")
  }
  if (!commandNeedsWindowsShell("run.bat")) {
    failures.push(".bat must use a Windows shell")
  }
  if (commandNeedsWindowsShell("powershell.exe")) {
    failures.push("powershell.exe must spawn without a shell")
  }
  if (commandNeedsWindowsShell("npm")) {
    failures.push("bare npm must not force a shell")
  }

  const npmViaCmd = normalizeWindowsSpawn("npm.cmd", ["run", "build"], true)
  if (!/cmd\.exe$/i.test(npmViaCmd.command)) {
    failures.push(`npm.cmd must route through cmd.exe, got ${npmViaCmd.command}`)
  }
  if (npmViaCmd.shell !== false) failures.push("npm.cmd wrapper must set shell: false")
  if (npmViaCmd.args[0] !== "/d" || npmViaCmd.args[1] !== "/s" || npmViaCmd.args[2] !== "/c") {
    failures.push(`npm.cmd wrapper args ${JSON.stringify(npmViaCmd.args)}`)
  }
  if (!String(npmViaCmd.args[3]).includes("npm.cmd") || !String(npmViaCmd.args[3]).includes("build")) {
    failures.push(`npm.cmd wrapper line ${npmViaCmd.args[3]}`)
  }

  const bare = normalizeWindowsSpawn("npm", ["run", "build"], false)
  if (bare.command !== "npm" || bare.args.join(" ") !== "run build") {
    failures.push("Linux npm must stay as-is")
  }

  if (escapeCmdArgument(`a "b"`) !== `"a ""b"""`) {
    failures.push("escapeCmdArgument quotes")
  }

  const winNpm = spawnChildOptions({
    cwd: ".",
    env: {},
    win: true,
    command: "npm.cmd",
  })
  if (winNpm.shell !== false) failures.push("spawnChildOptions must always set shell: false")
  if (winNpm.windowsHide) failures.push("Windows npm.cmd must not set windowsHide")
  if (winNpm.stdio !== "inherit") failures.push("Windows npm.cmd stdio")

  const winPs = spawnChildOptions({
    cwd: ".",
    env: {},
    win: true,
    command: POWERSHELL_EXE,
  })
  if (winPs.shell !== false) failures.push("powershell.exe must set shell: false")
  if (winPs.windowsHide) {
    failures.push("powershell.exe must not set windowsHide (inherit + hide = EINVAL)")
  }

  const linuxNpm = spawnChildOptions({
    cwd: ".",
    env: {},
    win: false,
    command: "npm",
  })
  if (linuxNpm.shell !== false) failures.push("Linux npm must set shell: false")
  if (linuxNpm.windowsHide) failures.push("Linux spawn must not set windowsHide")

  const psArgs = powershellFileArgs("scripts/start-4080-super.ps1", [
    "--port",
    "18080",
  ])
  if (psArgs[0] !== "-NoProfile" || !psArgs.includes("-File") || !psArgs.includes("18080")) {
    failures.push(`powershell -File args ${JSON.stringify(psArgs)}`)
  }

  const nodeArgs = nodeStripTypesArgs("src/handoff-cli.ts")
  if (!nodeArgs.includes("src/handoff-cli.ts")) {
    failures.push("handoff must be node src/handoff-cli.ts, not npm.cmd")
  }

  const probe = spawnSync(process.execPath, ["-e", "process.exit(0)"], {
    ...spawnChildOptions({
      cwd: ".",
      env: process.env,
      win: false,
      command: process.execPath,
    }),
    stdio: "ignore",
  })
  if (probe.error) failures.push(`spawn probe ${probe.error.message}`)
  if (probe.status !== 0) failures.push(`spawn probe exit ${probe.status}`)

  return failures
}
