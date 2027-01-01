import { createServer as createHttpServer } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import type { IncomingMessage, ServerResponse, Server } from "node:http"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { selftestAgintHome } from "./agint-home.ts"
import { assertSafeHubBind, selftestAccess } from "./access/index.ts"
import {
  consolePort,
  hubPageUrl,
  orchestratorUrl,
  selftestDesktop,
  settingsPageUrl,
} from "./desktop.ts"
import { selftestHandoffHttp } from "./handoff-http-test.ts"
import { handleHandoffRequest } from "./handoff-server.ts"
import { selftestHandoff } from "./handoff.ts"
import { selftestHarness } from "./harness/index.ts"
import {
  ensureAgintLocalHosts,
  ensureHubTls,
  HUB_TLS_PORT_FALLBACK,
  HUB_TLS_PORT_PRIMARY,
  hubPreferredBindPorts,
  hubTlsEnabled,
  hubUrl,
  lanIPv4Addresses,
  selftestHubHosts,
  selftestHubTls,
  selftestHubUrls,
  selftestMdns,
  selftestPairReachability,
  startMdnsAdvertiser,
} from "./hub/index.ts"
import { writeEnvUpdates } from "./load-env.ts"
import { selftestFiles } from "./files/index.ts"
import { selftestEval } from "./eval/index.ts"
import { selftestChatMetrics } from "./chat-metrics.ts"
import { selftestRun } from "./run/index.ts"
import { selftestMemory, selftestMemoryAsync } from "./memory/index.ts"
import { selftestHome, selftestHomeAsync } from "./home/index.ts"
import { selftestMcp } from "./mcp/index.ts"
import { selftestRoles } from "./roles/index.ts"
import { selftestQuestions } from "./questions/index.ts"
import { selftestDecide, selftestDecideAsync } from "./decide/index.ts"
import { selftestChatSessions } from "./chat-sessions.ts"
import { selftestMarkdown } from "./markdown.ts"
import { selftestLoadEnv } from "./load-env.ts"
import { selftestMachine } from "./machine.ts"
import { selftestRestartDeploy } from "./restart-deploy.ts"
import { selftestSettingsState } from "./settings-state.ts"
import { selftestGgufDownload } from "./gguf-download.ts"
import { selftestClassifierSetup } from "./classifier-status.ts"
import { selftestLocalClassifier } from "./local-classifier.ts"
import { selftestSpawnWin } from "./spawn-win.ts"
import { listenConsole, selftestStaticConsole } from "./static-console.ts"
import { selftestLoopGate } from "./loop-gate.ts"
import { selftestLoopState } from "./loop-state.ts"
import { selftestLoopVerify } from "./loop-verify.ts"
import { selftestLoopContext } from "./loop-context.ts"
import { selftestLoopWorktree } from "./loop-worktree.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")

if (process.argv.includes("--selftest")) {
  const failures = selftestHandoff()
  const harnessFailures = selftestHarness()
  const httpFailures = await selftestHandoffHttp()
  const spawnFailures = selftestSpawnWin()
  const setupFailures = [
    ...selftestMachine(),
    ...selftestLoadEnv(),
    ...selftestGgufDownload(),
    ...selftestClassifierSetup(),
    ...selftestLocalClassifier(),
  ]
  const loopFailures = [
    ...selftestLoopGate(),
    ...selftestLoopState(),
    ...selftestLoopVerify(),
    ...selftestLoopContext(),
    ...selftestLoopWorktree(),
  ]
  const hubFailures = [
    ...selftestAccess(),
    ...(await selftestHubTls()),
    ...selftestHubUrls(),
    ...selftestHubHosts(),
    ...selftestPairReachability(),
    ...selftestMdns(),
  ]
  const extra = [
    ...selftestAgintHome(),
    ...selftestDesktop(),
    ...selftestSettingsState(),
    ...selftestRestartDeploy(),
    ...selftestStaticConsole(),
    ...selftestChatSessions(),
    ...selftestChatMetrics(),
    ...selftestMarkdown(),
    ...selftestFiles(),
    ...selftestEval(),
    ...selftestRun(),
    ...selftestMemory(),
    ...(await selftestMemoryAsync()),
    ...selftestHome(),
    ...(await selftestHomeAsync()),
    ...(await selftestMcp()),
    ...(await selftestRoles()),
    ...selftestQuestions(),
    ...selftestDecide(),
    ...(await selftestDecideAsync()),
  ]
  const all = [
    ...failures,
    ...harnessFailures,
    ...httpFailures,
    ...spawnFailures,
    ...setupFailures,
    ...loopFailures,
    ...hubFailures,
    ...extra,
  ]
  if (all.length) {
    console.error("handoff selftest failed:")
    for (const row of all) console.error(`  ${row}`)
    process.exit(1)
  }
  console.log(
    "handoff selftest: samples + harness + HTTP + access/hub + spawn + machine + desktop + settings + loop",
  )
  process.exit(0)
}

const host = process.env.HANDOFF_HOST ?? "127.0.0.1"
const wantTls = hubTlsEnabled()
const dist = join(root, "dist")

const bindGuard = assertSafeHubBind()
if (!bindGuard.ok) {
  console.error(bindGuard.message)
  process.exit(1)
}

function consoleWanted() {
  const flag = process.env.HANDOFF_PROXY ?? ""
  return process.env.AGINT_CONSOLE === "1" || flag === "1" || flag === "true"
}

function attachHandler(req: IncomingMessage, res: ServerResponse) {
  void handleHandoffRequest(req, res, {
    proxy: consoleWanted() || process.env.HANDOFF_PROXY === "1",
    dist,
  }).then((handled) => {
    if (handled) return
    res.statusCode = 404
    res.setHeader("content-type", "application/json")
    res.end(
      JSON.stringify({
        error: {
          message:
            "AGInt hub. POST /v1/chat/completions, /completion, or /handoff/route. GET /health. Home under /handoff/home/*. Devices under /handoff/devices/*. Settings at /handoff/settings.",
        },
      }),
    )
  })
}

function listen(server: Server, bindHost: string, port: number) {
  return new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("error", onError)
      reject(error)
    }
    server.once("error", onError)
    server.listen(port, bindHost, () => {
      server.off("error", onError)
      resolve()
    })
  })
}

function hubTlsHosts() {
  const hosts = ["agint.local", "localhost", "127.0.0.1"]
  if (process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true") {
    hosts.push(...lanIPv4Addresses())
  }
  return hosts
}

async function bindHub() {
  const fallbacks = hubPreferredBindPorts()
  let lastError: unknown
  for (const port of fallbacks) {
    const server = wantTls
      ? createHttpsServer(await ensureHubTls(root, hubTlsHosts()), attachHandler)
      : createHttpServer(attachHandler)
    try {
      await listen(server, host, port)
      return { server, port }
    } catch (error) {
      lastError = error
      const message = error instanceof Error ? error.message : String(error)
      if (port === HUB_TLS_PORT_PRIMARY && wantTls) {
        console.error(
          `Port 443 not bound (${message}). Elevated PowerShell needed for portless https://agint.local/ — trying ${HUB_TLS_PORT_FALLBACK}…`,
        )
      }
      try {
        server.close()
      } catch {
        /* ignore */
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Could not bind hub on ${host}:${fallbacks.join("|")}`)
}

const { port } = await bindHub()
process.env.HANDOFF_PORT = String(port)
try {
  writeEnvUpdates(
    join(root, ".env"),
    { HANDOFF_PORT: String(port) },
    `# Hub bind port from ./deploy on ${new Date().toISOString().slice(0, 10)}.`,
  )
} catch {
  /* .env write optional */
}

const hosts = ensureAgintLocalHosts()
if (hosts.ok) {
  console.log(`hosts: agint.local → 127.0.0.1 (${hosts.detail})`)
} else {
  console.error(`hosts: could not map agint.local (${hosts.detail})`)
  // The cert covers 127.0.0.1, so the hub is reachable now even before agint.local resolves.
  if (wantTls && (port === 443 || port === HUB_TLS_PORT_PRIMARY)) {
    console.log("  Reach it now at https://127.0.0.1/ (accept the self-signed cert) until agint.local resolves.")
  } else if (wantTls) {
    console.log(`  Reach it now at https://127.0.0.1:${port}/ (accept the self-signed cert) until agint.local resolves.`)
  }
}

let portlessOk = port === 80 || port === 443
if (!wantTls && port !== 80) {
  const portless = createHttpServer(attachHandler)
  try {
    await listen(portless, host === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1", 80)
    portlessOk = true
    console.log("Also listening on port 80 → http://agint.local/ (no port)")
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(
      `Port 80 not bound (${message}). Portless http://agint.local needs an elevated shell, or use http://agint.local:${port}/ after hosts/mDNS.`,
    )
  }
}

const key = process.env.HOSTED_CLASSIFIER_API_KEY?.trim()
const proxy = process.env.HANDOFF_PROXY === "1" || process.env.HANDOFF_PROXY === "true"
const bonsai = process.env.BONSAI_URL ?? "http://127.0.0.1:18080"
const url = hubUrl(port)
console.log(`AGInt hub on ${url} (bind ${host}:${port}${wantTls ? " TLS" : ""})`)
if (hosts.ok) {
  const scheme = wantTls ? "https" : "http"
  if (wantTls && port === 443) {
    console.log(`agint.local: ${scheme}://agint.local/`)
  } else if (!wantTls && portlessOk) {
    console.log(`agint.local: http://agint.local/  (also http://agint.local:${port}/)`)
  } else if (wantTls && port === HUB_TLS_PORT_FALLBACK) {
    console.log(`agint.local: ${scheme}://agint.local:${port}/`)
    console.log(
      "  Tip: elevated ./deploy to bind 443 for portless https://agint.local/ (no :8443).",
    )
  } else {
    console.log(`agint.local: ${scheme}://agint.local:${port}/`)
  }
}
if (wantTls) {
  try {
    const tls = await ensureHubTls(root, hubTlsHosts())
    console.log(`TLS fingerprint (SHA-256): ${tls.fingerprintSha256}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
  }
}
console.log(`decision kernel:   ${key ? "hosted classifier fallback key set" : "local / mock (no hosted classifier key)"}`)
console.log(
  `Local:  ${process.env.KERNEL_URL ?? process.env.LOCAL_CLASSIFIER_URL ?? "http://127.0.0.1:18081"} (decision kernel CPU if .venv-kernel present)`,
)
console.log(`Bonsai: ${bonsai}`)
console.log(
  `Front door: ${proxy ? "on — chat/UI on this port go through decision kernel" : "off — only /handoff and classified completion paths"}`,
)
console.log(`Hub auth: ${process.env.AGINT_HUB_AUTH === "1" ? "on" : "off"}`)
console.log(
  "OpSec: Bonsai/decision kernel stay on 127.0.0.1; hub accepts private LAN + paired devices only; agent outbound internet is open; do not port-forward the hub.",
)
console.log("POST /v1/chat/completions  (OpenAI-compatible, classified first)")
console.log("POST /completion           (llama.cpp native, classified first)")
console.log("POST /handoff/route        (classification only)")
console.log("GET/PUT /handoff/settings  (orchestrator + resources)")
console.log("POST /handoff/devices/*    (owner claim, invite, pair)")

if (consoleWanted()) {
  console.log(`Hub UI served on the same origin (${url}/)`)
  // Optional loopback console mirror for local tooling when LAN bind is used.
  const cPort = consolePort()
  const cHost = process.env.CONSOLE_HOST ?? "127.0.0.1"
  if (cHost === "127.0.0.1" || cHost === "::1") {
    try {
      await listenConsole(dist, cHost, cPort)
      console.log(`Loopback console mirror http://${cHost}:${cPort}`)
      console.log(`Orchestrator ${orchestratorUrl(cPort)}`)
      console.log(`Settings     ${settingsPageUrl(cPort)}`)
      console.log(`Hub page     ${hubPageUrl(port)}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(
        `Loopback console mirror did not bind ${cHost}:${cPort} (${message}). Hub UI still on ${url}.`,
      )
    }
  }
}

if (process.env.AGINT_HUB_MDNS !== "0") {
  const ips = new Set<string>(["127.0.0.1"])
  if (process.env.AGINT_HUB_LAN === "1" || process.env.AGINT_HUB_LAN === "true") {
    for (const ip of lanIPv4Addresses()) ips.add(ip)
  }
  const mdns = startMdnsAdvertiser("agint.local", [...ips])
  console.log(`mDNS: advertising agint.local → ${[...ips].join(", ")}`)
  process.on("exit", () => mdns.stop())
}
