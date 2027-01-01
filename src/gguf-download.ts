import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")

/** GGUFs are fetched with python.exe + huggingface_hub. Never the uv `hf` CLI. */
export function selftestGgufDownload(repo = root): string[] {
  const failures: string[] = []
  const helper = join(repo, "scripts", "download-gguf.py")
  const py = existsSync(helper) ? readFileSync(helper, "utf8") : ""
  if (!py) failures.push("scripts/download-gguf.py is missing")
  if (py.includes("def main(") && py.includes("-> int {")) {
    failures.push("download-gguf.py is not valid Python (brace body)")
  }
  if (!py.includes("huggingface_hub") || !py.includes("hf_hub_download")) {
    failures.push("download-gguf.py must call huggingface_hub.hf_hub_download")
  }
  if (/\bhf download\b/.test(py)) {
    failures.push("download-gguf.py must not shell out to hf download")
  }
  if (!py.includes("--repo")) {
    failures.push("download-gguf.py should accept a Hugging Face repo")
  }
  for (const name of ["install-4080-super.ps1", "install-4080-super.sh"]) {
    const text = readFileSync(join(repo, "scripts", name), "utf8")
    if (!text.includes("download-gguf.py")) {
      failures.push(`${name} must invoke download-gguf.py`)
    }
    if (/\bhf download\b/.test(text)) {
      failures.push(`${name} must not call hf download (uv trampoline breaks on Windows)`)
    }
  }
  const python = process.platform === "win32" ? "python" : "python3"
  const compiled = spawnSync(python, ["-m", "py_compile", helper], { encoding: "utf8" })
  if (compiled.error) {
    failures.push(`py_compile skipped: ${compiled.error.message}`)
  } else if (compiled.status !== 0) {
    failures.push(`download-gguf.py py_compile failed: ${compiled.stderr || compiled.stdout}`)
  } else {
    const usage = spawnSync(python, [helper], { encoding: "utf8" })
    if (usage.status !== 2) {
      failures.push(`download-gguf.py with no args should exit 2, got ${usage.status}`)
    }
  }
  return failures
}
