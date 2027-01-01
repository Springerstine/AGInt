import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const eq = trimmed.indexOf("=")
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

/** Load .env.local then .env. Existing process.env wins. */
export function loadDotEnv(cwd = process.cwd()) {
  for (const name of [".env.local", ".env"]) {
    const path = resolve(cwd, name)
    if (!existsSync(path)) continue
    const parsed = parseEnvFile(readFileSync(path, "utf8"))
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined) process.env[key] = value
    }
  }
}

/**
 * Re-read .env into process.env (file wins). Clears managed keys missing from
 * the file so a settings apply that deletes BONSAI_KV4 actually unsets it.
 */
export function reloadDotEnv(cwd = process.cwd()) {
  const managed = [
    "BONSAI_CTX",
    "BONSAI_NGL",
    "BONSAI_KV4",
    "BONSAI_REASONING_BUDGET",
    "BONSAI_INTERNAL_PORT",
    "BONSAI_HOST",
    "HANDOFF_PORT",
    "HANDOFF_HOST",
    "CONSOLE_PORT",
    "AGINT_AGENT",
    "AGINT_HUB_LAN",
    "AGINT_HUB_AUTH",
    "AGINT_HUB_TLS",
    "AGINT_AUTOSTART",
    "AGINT_BROWSER_HOME",
    "AGINT_LOOP_GATE",
    "AGINT_LOOP_VERIFY",
    "AGINT_LOOP_SCHEDULE",
    "AGINT_MAX_AGENT_TURNS",
    "AGINT_MAX_WALL_SEC",
    "AGINT_HA",
    "HA_URL",
    "HA_TOKEN",
    "CLASSIFIER_BACKEND",
    "KERNEL_BACKEND",
    "HOSTED_CLASSIFIER_MODEL",
  ]
  for (const key of managed) delete process.env[key]
  for (const name of [".env.local", ".env"]) {
    const path = resolve(cwd, name)
    if (!existsSync(path)) continue
    const parsed = parseEnvFile(readFileSync(path, "utf8"))
    for (const [key, value] of Object.entries(parsed)) {
      process.env[key] = value
    }
  }
}

const PRESERVE = new Set([
  "HOSTED_CLASSIFIER_API_KEY",
  "HOSTED_CLASSIFIER_MODEL",
  "HOSTED_CLASSIFIER_URL",
  "HF_TOKEN",
  "HUGGING_FACE_HUB_TOKEN",
])

/** Merge setup-owned keys into an existing .env without clobbering API keys. */
export function mergeEnvFile(
  existing: string,
  updates: Record<string, string | null>,
  header: string,
  opts: { overwriteSecrets?: boolean } = {},
): string {
  const current = parseEnvFile(existing)
  for (const [key, value] of Object.entries(updates)) {
    if (!opts.overwriteSecrets && PRESERVE.has(key) && current[key]?.trim()) continue
    if (value === null) delete current[key]
    else current[key] = value
  }
  const lines = [header.trimEnd(), ""]
  const order = [
    "AGINT_HOME",
    "AGINT_HA",
    "HA_URL",
    "HA_TOKEN",
    "BONSAI_DEMO_DIR",
    "BONSAI_CTX",
    "BONSAI_NGL",
    "BONSAI_KV4",
    "BONSAI_HOST",
    "BONSAI_INTERNAL_PORT",
    "HANDOFF_PORT",
    "HANDOFF_HOST",
    "BONSAI_REASONING_BUDGET",
    "CONSOLE_PORT",
    "AGINT_AUTOSTART",
    "AGINT_BROWSER_HOME",
    "AGINT_AGENT",
    "CLASSIFIER_BACKEND",
    "KERNEL_PORT",
    "KERNEL_HOST",
    "KERNEL_DEVICE",
    "LOCAL_CLASSIFIER_PORT",
    "HOSTED_CLASSIFIER_API_KEY",
    "HOSTED_CLASSIFIER_MODEL",
    "HOSTED_CLASSIFIER_URL",
    "HF_TOKEN",
    "HUGGING_FACE_HUB_TOKEN",
  ]
  const seen = new Set<string>()
  for (const key of order) {
    if (current[key] === undefined) continue
    lines.push(`${key}=${current[key]}`)
    seen.add(key)
  }
  for (const key of Object.keys(current).sort()) {
    if (seen.has(key)) continue
    lines.push(`${key}=${current[key]}`)
  }
  lines.push("")
  return lines.join("\n")
}

export function writeEnvUpdates(
  envPath: string,
  updates: Record<string, string | null>,
  header: string,
  opts: { overwriteSecrets?: boolean } = {},
) {
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : ""
  writeFileSync(envPath, mergeEnvFile(existing, updates, header, opts))
}

export function selftestLoadEnv(): string[] {
  const failures: string[] = []
  const merged = mergeEnvFile(
    "HOSTED_CLASSIFIER_API_KEY=tsk_keep\nBONSAI_CTX=8192\n",
    {
      BONSAI_CTX: "32768",
      BONSAI_NGL: "99",
      HOSTED_CLASSIFIER_API_KEY: "tsk_new",
      BONSAI_KV4: null,
    },
    "# header",
  )
  if (!merged.includes("HOSTED_CLASSIFIER_API_KEY=tsk_keep")) {
    failures.push("merge must keep existing HOSTED_CLASSIFIER_API_KEY")
  }
  if (!merged.includes("BONSAI_CTX=32768")) failures.push("merge must update BONSAI_CTX")
  if (merged.includes("BONSAI_KV4=")) failures.push("null update must drop BONSAI_KV4")
  const overwritten = mergeEnvFile("HOSTED_CLASSIFIER_API_KEY=tsk_keep\n", { HOSTED_CLASSIFIER_API_KEY: "tsk_new" }, "# h", {
    overwriteSecrets: true,
  })
  if (!overwritten.includes("HOSTED_CLASSIFIER_API_KEY=tsk_new")) {
    failures.push("overwriteSecrets must replace HOSTED_CLASSIFIER_API_KEY")
  }
  loadDotEnv("/tmp/does-not-exist-agint-env")

  const prevCtx = process.env.BONSAI_CTX
  const prevKv = process.env.BONSAI_KV4
  const dir = mkdtempSync(join(tmpdir(), "agint-reload-env-"))
  try {
    writeFileSync(join(dir, ".env"), "BONSAI_CTX=16384\n")
    process.env.BONSAI_CTX = "111"
    process.env.BONSAI_KV4 = "1"
    reloadDotEnv(dir)
    if (process.env.BONSAI_CTX !== "16384") {
      failures.push(`reloadDotEnv ctx ${process.env.BONSAI_CTX}`)
    }
    if (process.env.BONSAI_KV4 !== undefined) {
      failures.push("reloadDotEnv must clear missing BONSAI_KV4")
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    if (prevCtx === undefined) delete process.env.BONSAI_CTX
    else process.env.BONSAI_CTX = prevCtx
    if (prevKv === undefined) delete process.env.BONSAI_KV4
    else process.env.BONSAI_KV4 = prevKv
  }
  return failures
}
