import { spawn, type ChildProcess } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { loadDotEnv, reloadDotEnv, writeEnvUpdates } from "./load-env.ts"
import { agintHome, bonsai2Dir, migrateLegacyBonsai2 } from "./agint-home.ts"
import {
  applyAutostart,
  applyBrowserHome,
  consolePort,
  hubPageUrl,
  launchShell,
  orchestratorUrl,
  settingsPageUrl,
  skipDesktop,
} from "./desktop.ts"
import { ensureAgintLocalHosts, normalizeHubLanPortEnv } from "./hub/index.ts"
import { inspectRuntime, missingRuntime, runtimeReady } from "./runtime.ts"
import {
  localClassifierPath,
  localClassifierPresent,
} from "./local-classifier.ts"
import { SETTINGS_RESTART_CODE } from "./restart-deploy.ts"
import {
  POWERSHELL_EXE,
  nodeStripTypesArgs,
  normalizeWindowsSpawn,
  powershellFileArgs,
  spawnChildOptions,
} from "./spawn-win.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
loadDotEnv(root)
const win = process.platform === "win32"

// Hub LAN + leftover HANDOFF_PORT=8080 → prefer 443 for portless https://agint.local/
const lanPortBump = normalizeHubLanPortEnv()
if (lanPortBump !== null) {
  try {
    writeEnvUpdates(
      join(root, ".env"),
      { HANDOFF_PORT: String(lanPortBump) },
      `# Hub LAN prefers port ${lanPortBump} for portless agint.local.`,
    )
  } catch {
    /* optional */
  }
}

const handoffOnly =
  process.argv.includes("--handoff-only") || process.env.DEPLOY_HANDOFF_ONLY === "1"

function resolvePublicHost() {
  const hubLan = process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true"
  if (hubLan) {
    process.env.HANDOFF_HOST = "0.0.0.0"
    process.env.AGINT_HUB_AUTH = "1"
    process.env.AGINT_HUB_TLS = process.env.AGINT_HUB_TLS === "0" ? "0" : "1"
    if (process.env.AGINT_HUB_TLS !== "0") process.env.AGINT_HUB_TLS = "1"
    return "0.0.0.0"
  }
  return process.env.HANDOFF_HOST ?? "127.0.0.1"
}

function demoDir(): string {
  return bonsai2Dir(root)
}

function hubPort() {
  return Number(process.env.HANDOFF_PORT ?? 8080)
}

function bonsaiInternalPort() {
  return Number(process.env.BONSAI_INTERNAL_PORT ?? 18080)
}

function bonsaiUrl() {
  return `http://127.0.0.1:${bonsaiInternalPort()}`
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const target = normalizeWindowsSpawn(command, args, win)
  const child = spawn(
    target.command,
    target.args,
    spawnChildOptions({
      cwd: root,
      env: { ...process.env, ...env },
      win,
      command: target.command,
    }),
  )
  child.on("error", (err) => {
    console.error(`Failed to start ${command}: ${err.message}`)
  })
  return child
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForBonsai(url: string, timeoutMs: number) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) })
      if (res.ok) return
    } catch {
      /* still loading */
    }
    await sleep(1000)
  }
  throw new Error(
    `Bonsai did not become healthy on ${url} within ${Math.round(timeoutMs / 1000)}s.`,
  )
}

function untilHealthyOrDead(
  child: ChildProcess,
  url: string,
  timeoutMs: number,
  label: string,
) {
  return new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      cleanup()
      reject(new Error(`Failed to start ${label}: ${err.message}`))
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup()
      reject(new Error(`${label} exited before healthy (${code ?? signal})`))
    }
    const cleanup = () => {
      child.off("error", onError)
      child.off("exit", onExit)
    }
    child.once("error", onError)
    child.once("exit", onExit)
    waitForBonsai(url, timeoutMs).then(
      () => {
        cleanup()
        resolve()
      },
      (err: unknown) => {
        cleanup()
        reject(err)
      },
    )
  })
}

async function maybeInstall() {
  const status = inspectRuntime(demoDir())
  if (runtimeReady(status)) return
  console.log(
    `Runtime missing (${missingRuntime(status).join(", ")}). install-4080-super will skip anything already on disk…`,
  )
  const child = win
    ? run(
        POWERSHELL_EXE,
        powershellFileArgs(join(root, "scripts", "install-4080-super.ps1")),
        {},
      )
    : run("bash", ["scripts/install-4080-super.sh"], {})
  const code = await new Promise<number>((resolve) => {
    child.on("exit", (n) => resolve(n ?? 1))
    child.on("error", () => resolve(1))
  })
  if (code !== 0) {
    throw new Error("install-4080-super failed. Fix CUDA/weights, then rerun ./deploy.")
  }
}

const kids: ChildProcess[] = []
/** When true, child exit handlers must not tear down the whole deploy (settings restart). */
let stoppingKids = false

function stopKids() {
  stoppingKids = true
  for (const child of kids) {
    if (child.exitCode === null) {
      try {
        child.kill("SIGTERM")
      } catch {
        /* already gone */
      }
    }
  }
  kids.length = 0
}

process.on("SIGINT", () => {
  stopKids()
  process.exit(130)
})
process.on("SIGTERM", () => {
  stopKids()
  process.exit(143)
})

async function ensureDist() {
  if (process.env.AGINT_SKIP_BUILD === "1" && existsSync(join(root, "dist", "index.html"))) {
    return
  }
  console.log("Building AGInt console…")
  const npm = run(win ? "npm.cmd" : "npm", ["run", "build"], {})
  const code = await new Promise<number>((resolve) => {
    npm.on("exit", (n) => resolve(n ?? 1))
    npm.on("error", () => resolve(1))
  })
  if (code !== 0) throw new Error("npm run build failed — console on :43173 needs dist/")
}

function applyDesktop() {
  if (skipDesktop()) {
    console.log("Desktop integration skipped (AGINT_SKIP_DESKTOP=1).")
    return
  }
  const auto = process.env.AGINT_AUTOSTART !== "0"
  const home = process.env.AGINT_BROWSER_HOME !== "0"
  const started = applyAutostart(auto, root)
  console.log(
    `Sign-in autostart: ${auto ? "on" : "off"}${started.detail ? ` (${started.detail})` : ""}`,
  )
  const browser = applyBrowserHome(home, root)
  console.log(
    `Browser home/new tab: ${home ? "on" : "off"}${browser.detail ? ` (${browser.detail})` : ""}`,
  )
  const shell = launchShell(root)
  console.log(`Floating shell: ${shell.detail}`)
}

async function ensureNpmDeps() {
  const modules = join(root, "node_modules")
  const needsInstall =
    !existsSync(modules) ||
    !existsSync(join(modules, "qrcode")) ||
    !existsSync(join(modules, "selfsigned")) ||
    !existsSync(join(modules, "react"))
  if (!needsInstall) return
  console.log("Installing AGInt dependencies…")
  const npm = run(win ? "npm.cmd" : "npm", ["install"], {})
  const code = await new Promise<number>((resolve) => {
    npm.on("exit", (n) => resolve(n ?? 1))
    npm.on("error", () => resolve(1))
  })
  if (code !== 0) throw new Error("npm install failed")
}

async function main() {
  await ensureNpmDeps()

  migrateLegacyBonsai2(root)
  const demo = demoDir()

  let publicPort = hubPort()
  let publicHost = resolvePublicHost()
  let hubLan = process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true"
  if (process.env.AGINT_HUB_AUTH === undefined) process.env.AGINT_HUB_AUTH = "1"
  if (process.env.AGINT_HUB_TLS === undefined) {
    process.env.AGINT_HUB_TLS = hubLan ? "1" : "0"
  }
  let hubAuth = process.env.AGINT_HUB_AUTH !== "0"
  let hubTls = process.env.AGINT_HUB_TLS === "1"

  console.log("AGInt is the source of truth for local AI.")
  console.log(`  Program:          ${agintHome()}`)
  console.log(`  This checkout:    ${root}`)
  console.log(`  bonsai-2:         ${demo}`)
  console.log(`  Hub:              ${hubPageUrl(publicPort)}`)
  console.log(`  Bind:             ${publicHost}:${publicPort} (auth ${hubAuth ? "on" : "off"}, tls ${hubTls ? "on" : "off"}, lan ${hubLan ? "on" : "off"})`)
  const hosts = ensureAgintLocalHosts()
  if (hosts.ok) {
    console.log(`  agint.local hosts: mapped → 127.0.0.1`)
  } else {
    console.log(`  agint.local hosts: not mapped (${hosts.detail})`)
    console.log("  Tip: elevated PowerShell → ./deploy, or add hosts line: 127.0.0.1 agint.local")
  }
  if (!hubLan) {
    console.log("  Open now:         http://127.0.0.1:8080/#chat")
    console.log("  After hosts+port80: http://agint.local/   (else http://agint.local:8080/)")
  }
  console.log(`  Bonsai internal:  ${bonsaiUrl()}`)
  console.log(`  Orchestrator:     ${orchestratorUrl()}`)
  console.log(`  Settings:         ${settingsPageUrl()}`)
  console.log(
    "  OpSec:            workers=127.0.0.1; hub=private-LAN+pairing; agent egress open; no port-forward",
  )
  if (hubLan) {
    console.log("  Phone path:       Settings → Devices → invite → open pair URL on Wi‑Fi")
    if (publicPort === 443) {
      console.log("  Portless URL:     https://agint.local/  (elevated shell required to bind 443)")
    } else if (hubTls) {
      console.log(`  With port:        https://agint.local:${publicPort}/`)
      console.log("  Portless needs:   HANDOFF_PORT=443 + elevated ./deploy")
    }
  }
  if (!process.env.HOSTED_CLASSIFIER_API_KEY?.trim() && !localClassifierPresent(root)) {
    console.log("decision kernel is not installed — classifier will use the heuristic mock.")
  } else if (localClassifierPresent(root)) {
    const port = process.env.KERNEL_PORT ?? process.env.LOCAL_CLASSIFIER_PORT ?? 18081
    console.log(`decision kernel: ${localClassifierPath(root)} (CPU System 1, port ${port})`)
    console.log("AGInt orchestrates. decision kernel decides. Bonsai --agent is the generation harness.")
  }

  await ensureDist()
  applyDesktop()

  // Settings Apply exits the hub with SETTINGS_RESTART_CODE; relaunch kids with fresh .env.
  for (;;) {
    stoppingKids = false
    publicPort = hubPort()
    publicHost = resolvePublicHost()
    hubLan = process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true"
    hubAuth = process.env.AGINT_HUB_AUTH !== "0"
    hubTls = process.env.AGINT_HUB_TLS === "1"
    const internalPort = bonsaiInternalPort()
    const internalUrl = bonsaiUrl()

    if (!handoffOnly) {
      await maybeInstall()
      const llamaEnv = {
        BONSAI_PORT: String(internalPort),
        BONSAI_HOST: "127.0.0.1",
        BONSAI_DEMO_DIR: demoDir(),
        AGINT_AGENT: process.env.AGINT_AGENT ?? "1",
      }
      const llama = win
        ? run(
            POWERSHELL_EXE,
            powershellFileArgs(join(root, "scripts", "start-4080-super.ps1"), [
              "--port",
              String(internalPort),
            ]),
            llamaEnv,
          )
        : run("bash", ["scripts/start-4080-super.sh", "--port", String(internalPort)], llamaEnv)
      kids.push(llama)
      llama.on("exit", (code) => {
        if (stoppingKids) return
        if (code) {
          console.error(`llama-server exited (${code})`)
          stopKids()
          process.exit(code)
        }
      })
      console.log("Waiting for Bonsai to load on the internal port…")
      await untilHealthyOrDead(
        llama,
        internalUrl,
        Number(process.env.DEPLOY_WAIT_MS ?? 180_000),
        "llama-server",
      )
    } else {
      console.log("--handoff-only: not starting llama-server.")
    }

    if (localClassifierPresent(root)) {
      const kernelPort = process.env.KERNEL_PORT ?? process.env.LOCAL_CLASSIFIER_PORT ?? "18081"
      const kernelUrl = `http://127.0.0.1:${kernelPort}`
      const kernelEnv = {
        KERNEL_PORT: String(kernelPort),
        KERNEL_HOST: "127.0.0.1",
        KERNEL_DEVICE: process.env.KERNEL_DEVICE ?? "cpu",
        LOCAL_CLASSIFIER_PORT: String(kernelPort),
        LOCAL_CLASSIFIER_HOST: "127.0.0.1",
        CUDA_VISIBLE_DEVICES: "-1",
        USE_TF: "0",
        HF_HUB_DISABLE_SYMLINKS_WARNING: "1",
      }
      const kernel = win
        ? run(POWERSHELL_EXE, powershellFileArgs(join(root, "scripts", "start-kernel.ps1")), kernelEnv)
        : run("bash", ["scripts/start-kernel.sh"], kernelEnv)
      kids.push(kernel)
      kernel.on("exit", (code) => {
        if (stoppingKids) return
        if (code) console.error(`decision kernel exited (${code}) — falling back to mock`)
      })
      console.log("Waiting for decision kernel (CPU System 1)…")
      try {
        await untilHealthyOrDead(
          kernel,
          kernelUrl,
          Number(process.env.KERNEL_WAIT_MS ?? process.env.LOCAL_CLASSIFIER_WAIT_MS ?? 120_000),
          "kernel",
        )
        console.log(`decision kernel ready on ${kernelUrl}`)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`decision kernel did not start (${message}). Classifier will mock.`)
      }
    } else {
      console.log("decision kernel missing. Run ./setup to pip install laya, or the classifier stays mock.")
    }

    const handoff = run(
      process.execPath,
      nodeStripTypesArgs("src/handoff-cli.ts"),
      {
        HANDOFF_PORT: String(publicPort),
        HANDOFF_HOST: publicHost,
        HANDOFF_PROXY: "1",
        AGINT_CONSOLE: "1",
        CONSOLE_PORT: String(consolePort()),
        BONSAI_URL: process.env.BONSAI_URL ?? internalUrl,
        CLASSIFIER_BACKEND: process.env.CLASSIFIER_BACKEND ?? "local",
        KERNEL_PORT: process.env.KERNEL_PORT ?? process.env.LOCAL_CLASSIFIER_PORT ?? "18081",
        LOCAL_CLASSIFIER_PORT: process.env.KERNEL_PORT ?? process.env.LOCAL_CLASSIFIER_PORT ?? "18081",
        AGINT_HUB_AUTH: process.env.AGINT_HUB_AUTH ?? "1",
        AGINT_HUB_TLS: process.env.AGINT_HUB_TLS ?? (process.env.AGINT_HUB_LAN === "1" ? "1" : "0"),
        AGINT_HUB_LAN: process.env.AGINT_HUB_LAN ?? "0",
        AGINT_HUB_MDNS: process.env.AGINT_HUB_MDNS ?? "1",
        AGINT_LOOP_GATE: process.env.AGINT_LOOP_GATE ?? "1",
        AGINT_LOOP_VERIFY: process.env.AGINT_LOOP_VERIFY ?? "1",
        AGINT_BONSAI_DEBUG: process.env.AGINT_BONSAI_DEBUG ?? "0",
        KERNEL_BACKEND: process.env.KERNEL_BACKEND ?? process.env.CLASSIFIER_BACKEND ?? "local",
      },
    )
    kids.push(handoff)
    const code = await new Promise<number>((resolve) => {
      handoff.on("exit", (n) => resolve(n ?? 1))
      handoff.on("error", () => resolve(1))
    })
    stopKids()
    // Give Windows a beat to release ports before relaunch.
    await sleep(1500)
    if (code === SETTINGS_RESTART_CODE) {
      console.log("Settings apply requested restart — reloading .env and relaunching…")
      reloadDotEnv(root)
      normalizeHubLanPortEnv()
      continue
    }
    process.exit(code)
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  stopKids()
  process.exit(1)
})
