import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

export const PTQ_NAME = "Ternary-Bonsai-2-27B-PTQ1_0.gguf"
export const MMPROJ_NAME = "Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf"
export const PTQ_MIN_BYTES = 5_000_000_000
export const MMPROJ_MIN_BYTES = 400_000_000

export type RuntimeStatus = {
  demo: boolean
  cuda: boolean
  ptq: boolean
  mmproj: boolean
  venv: boolean
}

export function modelDir(demo: string) {
  return join(demo, "models", "bonsai2-gguf", "27B")
}

export function ptqPath(demo: string) {
  return join(modelDir(demo), PTQ_NAME)
}

export function mmprojPath(demo: string) {
  return join(modelDir(demo), MMPROJ_NAME)
}

export function fileAtLeast(path: string, minBytes: number) {
  if (!existsSync(path)) return false
  try {
    return statSync(path).size >= minBytes
  } catch {
    return false
  }
}

export function demoInstalled(demo: string) {
  return (
    existsSync(join(demo, "scripts", "start_llama_server.sh")) ||
    existsSync(join(demo, "scripts", "start_llama_server.ps1"))
  )
}

export function hasCuda(demo: string) {
  return (
    existsSync(join(demo, "bin", "cuda", "llama-server")) ||
    existsSync(join(demo, "bin", "cuda", "llama-server.exe"))
  )
}

export function hasVenv(demo: string) {
  return (
    existsSync(join(demo, ".venv", "bin", "python")) ||
    existsSync(join(demo, ".venv", "Scripts", "python.exe"))
  )
}

export function inspectRuntime(demo: string): RuntimeStatus {
  return {
    demo: demoInstalled(demo),
    cuda: hasCuda(demo),
    ptq: fileAtLeast(ptqPath(demo), PTQ_MIN_BYTES),
    mmproj: fileAtLeast(mmprojPath(demo), MMPROJ_MIN_BYTES),
    venv: hasVenv(demo),
  }
}

export function runtimeReady(status: RuntimeStatus) {
  return status.demo && status.cuda && status.ptq
}

export function missingRuntime(status: RuntimeStatus) {
  const missing: string[] = []
  if (!status.demo) missing.push("bonsai-2 clone")
  if (!status.cuda) missing.push("CUDA llama-server")
  if (!status.ptq) missing.push("PTQ1_0 GGUF")
  if (!status.mmproj) missing.push("mmproj GGUF")
  return missing
}

function mark(ok: boolean, present: string, missing: string) {
  return ok ? present : missing
}

export function formatRuntimeReport(demo: string, status: RuntimeStatus) {
  const lines = [
    "Already on disk (skip download if present)",
    `  bonsai-2:     ${mark(status.demo, demo, "missing — will clone")}`,
    `  CUDA llama:   ${mark(status.cuda, "present", "missing — will download")}`,
    `  PTQ1_0:       ${mark(status.ptq, ptqPath(demo), "missing — will download")}`,
    `  mmproj:       ${mark(status.mmproj, mmprojPath(demo), "missing — will download")}`,
    `  demo venv:    ${mark(status.venv, "present", "not required unless weights are missing")}`,
  ]
  const missing = missingRuntime(status)
  if (!missing.length) {
    lines.push("  Nothing to download.")
  } else {
    lines.push(`  Will fetch: ${missing.join(", ")}`)
  }
  return lines.join("\n")
}

export function selftestRuntime(): string[] {
  const failures: string[] = []
  const dir = join(tmpdir(), `agint-runtime-${Date.now()}`)
  mkdirSync(join(dir, "models", "bonsai2-gguf", "27B"), { recursive: true })
  try {
    const empty = inspectRuntime(dir)
    if (empty.demo || empty.cuda || empty.ptq || empty.mmproj) {
      failures.push(`empty inspect ${JSON.stringify(empty)}`)
    }
    if (runtimeReady(empty)) failures.push("empty runtime must not be ready")
    writeFileSync(join(dir, "tiny.bin"), "x")
    if (fileAtLeast(join(dir, "tiny.bin"), 100)) failures.push("tiny file passed size gate")
    if (!fileAtLeast(join(dir, "tiny.bin"), 1)) failures.push("tiny file failed min=1")
    mkdirSync(join(dir, "scripts"), { recursive: true })
    writeFileSync(join(dir, "scripts", "start_llama_server.sh"), "#!/bin/sh\n")
    mkdirSync(join(dir, "bin", "cuda"), { recursive: true })
    writeFileSync(join(dir, "bin", "cuda", "llama-server"), "")
    const partial = inspectRuntime(dir)
    if (!partial.demo || !partial.cuda) failures.push(`partial ${JSON.stringify(partial)}`)
    if (partial.ptq) failures.push("missing PTQ counted present")
    if (missingRuntime(partial).join(",") !== "PTQ1_0 GGUF,mmproj GGUF") {
      failures.push(`missing ${missingRuntime(partial).join(",")}`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return failures
}
