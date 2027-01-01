import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  KERNEL_QUESTIONS,
  type KernelAnswers,
} from "./handoff.ts"
import { answersFromPack, decide, ROUTE_PACK } from "./decide/index.ts"

export const KERNEL_REPO = "convaiinnovations/laya"
export const KERNEL_MODEL = "kernel"
export const DEFAULT_KERNEL_PORT = 18081
/** @deprecated use KERNEL_MODEL — kept so older env still logs a name */
export const LOCAL_CLASSIFIER_MODEL = KERNEL_MODEL

const here = dirname(fileURLToPath(import.meta.url))
const defaultRoot = join(here, "..")

export function kernelVenvPython(root = defaultRoot, win = process.platform === "win32") {
  return win
    ? join(root, ".venv-kernel", "Scripts", "python.exe")
    : join(root, ".venv-kernel", "bin", "python")
}

/** decision kernel's PyPI classifiers are 3.8–3.12. Prefer those over 3.13/3.14. */
export function kernelPythonCandidates(win = process.platform === "win32") {
  if (win) {
    return [
      { command: "py", args: ["-3.12"] },
      { command: "py", args: ["-3.11"] },
      { command: "py", args: ["-3.10"] },
      { command: "python3.12", args: [] },
      { command: "python3.11", args: [] },
      { command: "python", args: [] },
    ]
  }
  return [
    { command: "python3.12", args: [] },
    { command: "python3.11", args: [] },
    { command: "python3.10", args: [] },
    { command: "python3", args: [] },
    { command: "python", args: [] },
  ]
}

export function pickKernelPython(win = process.platform === "win32"): {
  command: string
  args: string[]
  version: string
  supported: boolean
} | null {
  const hits: { command: string; args: string[]; version: string; supported: boolean }[] = []
  for (const row of kernelPythonCandidates(win)) {
    const probe = spawnSync(
      row.command,
      [...row.args, "-c", "import sys; print('%d.%d' % sys.version_info[:2])"],
      { encoding: "utf8" },
    )
    if (probe.error || probe.status !== 0) continue
    const version = (probe.stdout ?? "").trim()
    const [maj, min] = version.split(".").map(Number)
    if (maj !== 3 || !Number.isFinite(min)) continue
    hits.push({
      ...row,
      version,
      supported: min >= 10 && min <= 12,
    })
  }
  return hits.find((row) => row.supported) ?? hits[0] ?? null
}

export function kernelMarkerPath(root = defaultRoot) {
  return join(root, "models", "kernel", ".ready")
}

export function kernelReady(root = defaultRoot) {
  return existsSync(kernelMarkerPath(root)) && existsSync(kernelVenvPython(root))
}

export function markKernelReady(root = defaultRoot, detail = KERNEL_REPO) {
  const dir = dirname(kernelMarkerPath(root))
  mkdirSync(dir, { recursive: true })
  writeFileSync(kernelMarkerPath(root), `${detail}\n`)
}

/** Old name used by setup/deploy. True when decision kernel is installed. */
export function localClassifierPresent(root = defaultRoot) {
  return kernelReady(root)
}

export function localClassifierPath(root = defaultRoot) {
  return kernelMarkerPath(root)
}

export function localClassifierDir(root = defaultRoot) {
  return dirname(kernelMarkerPath(root))
}

export function localClassifierUrl(env: NodeJS.ProcessEnv = process.env) {
  if (env.KERNEL_URL?.trim()) return env.KERNEL_URL.replace(/\/$/, "")
  if (env.LOCAL_CLASSIFIER_URL?.trim()) return env.LOCAL_CLASSIFIER_URL.replace(/\/$/, "")
  const host = env.KERNEL_HOST?.trim() || env.LOCAL_CLASSIFIER_HOST?.trim() || "127.0.0.1"
  const port = env.KERNEL_PORT?.trim() || env.LOCAL_CLASSIFIER_PORT?.trim() || String(DEFAULT_KERNEL_PORT)
  return `http://${host}:${port}`
}

/** @deprecated prefer answersFromPack(raw, ROUTE_PACK) — kept for selftests. */
export function answersFromKernel(raw: unknown): KernelAnswers {
  return answersFromPack(raw, KERNEL_QUESTIONS)
}

let healthCache: { at: number; ok: boolean } | null = null

export async function localClassifierHealthy(
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 400,
): Promise<boolean> {
  const backend = (env.CLASSIFIER_BACKEND ?? env.KERNEL_BACKEND ?? "local").toLowerCase()
  if (backend === "mock" || backend === "hosted") return false
  const now = Date.now()
  if (healthCache && now - healthCache.at < 2500) return healthCache.ok
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${localClassifierUrl(env)}/health`, { signal: ctrl.signal })
    healthCache = { at: now, ok: res.ok }
    return res.ok
  } catch {
    healthCache = { at: now, ok: false }
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function classifyLocal(input: {
  text: string
  hasImage?: boolean
  wantsTools?: boolean
  env?: NodeJS.ProcessEnv
}): Promise<KernelAnswers> {
  const result = await decide(
    {
      last_user_message: input.text.slice(0, 4000),
      has_image: Boolean(input.hasImage),
      requested_tools: Boolean(input.wantsTools),
    },
    ROUTE_PACK,
    { env: input.env, packName: "route", noCache: true },
  )
  if (result.mode !== "kernel") {
    throw new Error("decision kernel decision kernel returned mock (sidecar unavailable)")
  }
  return result.answers
}

export function selftestLocalClassifier(): string[] {
  const failures: string[] = []
  const answers = answersFromKernel({
    task: {
      type: "choice",
      choice: "chat",
      probabilities: { classify_only: 0.04, chat: 0.8, code: 0.04, vision: 0.04, tools: 0.04, long_reason: 0.04 },
    },
    needs_generation: { type: "noul", noul: 0.9 },
    needs_vision: { type: "noul", noul: 0.05 },
    tool_risk: { type: "score", score: 0.2 },
    thinking_need: { type: "score", score: 1.1 },
    run_classify: { type: "noul", noul: 0.1 },
  })
  if (answers.task?.type !== "choice" || answers.task.choice !== "chat") {
    failures.push(`task ${JSON.stringify(answers.task)}`)
  }
  if (answers.needs_generation?.type !== "noul" || answers.needs_generation.noul < 0.8) {
    failures.push(`noul ${JSON.stringify(answers.needs_generation)}`)
  }
  if (localClassifierUrl({ KERNEL_PORT: "18081" }) !== "http://127.0.0.1:18081") {
    failures.push("default decision kernel URL")
  }
  const candidates = kernelPythonCandidates(false)
  if (!candidates.some((row) => row.command === "python3.12")) {
    failures.push("kernel python candidates must prefer 3.12")
  }
  for (const name of ["kernel-server.py", "kernel-warmup.py", "start-kernel.ps1", "start-kernel.sh"]) {
    if (!existsSync(join(defaultRoot, "scripts", name))) failures.push(`missing scripts/${name}`)
  }
  const server = readFileSync(join(defaultRoot, "scripts", "kernel-server.py"), "utf8")
  if (!server.includes("laya.load") || !server.includes("CUDA_VISIBLE_DEVICES")) {
    failures.push("kernel-server.py must load decision kernel on CPU")
  }
  if (/\bhf download\b/.test(server)) failures.push("kernel-server must not call hf CLI")
  const ps1 = readFileSync(join(defaultRoot, "scripts", "start-kernel.ps1"), "utf8")
  if (!ps1.includes("CUDA_VISIBLE_DEVICES")) failures.push("start-kernel.ps1 must hide the GPU")
  for (let i = 0; i < ps1.length; i++) {
    if (ps1.charCodeAt(i) > 127) {
      failures.push("start-kernel.ps1 has non-ASCII (PS 5.1)")
      break
    }
  }
  const py = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    [join(defaultRoot, "scripts", "kernel-server.py"), "--selftest"],
    { encoding: "utf8" },
  )
  if (py.error) {
    failures.push(`kernel-server.py --selftest skipped: ${py.error.message}`)
  } else if (py.status !== 0) {
    failures.push(`kernel-server.py --selftest: ${py.stderr || py.stdout}`)
  }
  return failures
}
