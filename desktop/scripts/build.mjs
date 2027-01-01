import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(import.meta.url))
const desktop = join(root, "..")
const target = join(desktop, "src-tauri", "target")
mkdirSync(target, { recursive: true })

const env = {
  ...process.env,
  CARGO_TARGET_DIR: target,
  PATH: `${process.env.USERPROFILE}\\.cargo\\bin;${process.env.PATH ?? ""}`,
}

const child = spawn("npx", ["tauri", "build", "--no-bundle"], {
  cwd: desktop,
  env,
  stdio: "inherit",
  shell: true,
})

child.on("exit", (code) => process.exit(code ?? 1))
