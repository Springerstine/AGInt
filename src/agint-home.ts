import { existsSync, mkdirSync, renameSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * True when AGINT_HOME looks like a boolean flag (Home Assistant toggle mistake)
 * rather than a filesystem path. AGINT_HOME is the program root; HA uses AGINT_HA.
 */
export function isAgintHomeFlag(value: string | undefined | null): boolean {
  const raw = value?.trim().toLowerCase() ?? ""
  return raw === "0" || raw === "1" || raw === "true" || raw === "false" || raw === "on" || raw === "off"
}

/** Canonical home for this program and the local Bonsai 2 runtime. */
export function agintHome(): string {
  const env = process.env.AGINT_HOME?.trim()
  // Do not treat AGINT_HA-style flags (or a mistaken AGINT_HOME=1) as a path.
  if (env && !isAgintHomeFlag(env)) return env
  return join(homedir(), "Developer", "AGInt")
}

/** Local clone name under AGInt. Upstream GitHub remains PrismML-Eng/Bonsai-demo. */
export const BONSAI2_DIRNAME = "bonsai-2"

export function isBonsai2(dir: string): boolean {
  return (
    existsSync(join(dir, "scripts", "start_llama_server.ps1")) ||
    existsSync(join(dir, "scripts", "start_llama_server.sh"))
  )
}

function leftoverRuntimeDirs(repoRoot: string, dest: string): string[] {
  return [
    join(agintHome(), "Bonsai-demo"),
    join(homedir(), "Developer", "Bonsai-demo"),
    join(homedir(), "Developer", "bonsai-2"),
    join(repoRoot, "bonsai-2"),
    join(repoRoot, "Bonsai-demo"),
    // Recovery: Home Assistant AGINT_HOME=1 collision moved runtime to <repo>/1/bonsai-2.
    join(repoRoot, "1", BONSAI2_DIRNAME),
  ].filter((dir) => dir !== dest)
}

export function bonsai2Dir(repoRoot: string): string {
  const override = process.env.BONSAI_DEMO_DIR?.trim()
  if (override && isBonsai2(override)) return override

  const dest = join(agintHome(), BONSAI2_DIRNAME)
  const candidates = [dest, ...leftoverRuntimeDirs(repoRoot, dest)]
  for (const dir of candidates) {
    if (isBonsai2(dir)) return dir
  }
  return dest
}

/** Rename leftover Bonsai-demo folders to AGInt/bonsai-2. */
export function migrateLegacyBonsai2(repoRoot: string): string {
  const home = agintHome()
  mkdirSync(home, { recursive: true })
  const dest = join(home, BONSAI2_DIRNAME)
  if (isBonsai2(dest)) {
    for (const leftover of leftoverRuntimeDirs(repoRoot, dest)) {
      if (isBonsai2(leftover) && leftover !== dest) {
        console.log(`Local AI already lives at ${dest}`)
        console.log(`Leftover folder still at ${leftover} — AGInt/bonsai-2 is the source of truth.`)
        break
      }
    }
    return dest
  }

  for (const src of leftoverRuntimeDirs(repoRoot, dest)) {
    if (!isBonsai2(src) || src === dest) continue
    console.log(`Moving local AI ${src} -> ${dest}`)
    renameSync(src, dest)
    return dest
  }
  return dest
}

export function selftestAgintHome(): string[] {
  const failures: string[] = []
  const prev = process.env.AGINT_HOME
  try {
    process.env.AGINT_HOME = "1"
    const flagged = agintHome()
    const expected = join(homedir(), "Developer", "AGInt")
    if (flagged !== expected) {
      failures.push(`agintHome must ignore AGINT_HOME=1, got ${flagged}`)
    }
    if (!isAgintHomeFlag("1") || !isAgintHomeFlag("true") || isAgintHomeFlag("C:\\Users\\x\\Developer\\AGInt")) {
      failures.push("isAgintHomeFlag")
    }
    process.env.AGINT_HOME = expected
    if (agintHome() !== expected) failures.push("agintHome must honor real path")
  } finally {
    if (prev === undefined) delete process.env.AGINT_HOME
    else process.env.AGINT_HOME = prev
  }
  return failures
}
