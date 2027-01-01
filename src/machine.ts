import { spawnSync } from "node:child_process"
import { existsSync, statfsSync } from "node:fs"
import { homedir, cpus, totalmem, arch, platform, release } from "node:os"
import { join } from "node:path"

export type GpuInfo = {
  index: number
  name: string
  memoryMiB: number
  driver: string
}

export type ToolProbe = {
  node: string
  nodeMajor: number
  git: boolean
  python: string | null
  npm: boolean
  nvidiaSmi: string | null
}

export type MachineProbe = {
  os: string
  arch: string
  platform: NodeJS.Platform
  release: string
  cpus: number
  ramGiB: number
  diskFreeGiB: number | null
  home: string
  gpus: GpuInfo[]
  tools: ToolProbe
}

export type MachineProfile = {
  packing: "PTQ1_0"
  ctx: number
  ngl: number
  kv4: boolean
  reasoningBudget: number
  slots: number
  host: string
  publicPort: number
  internalPort: number
  gpu: GpuInfo | null
  ok: boolean
  warnings: string[]
}

export function parseNvidiaSmiCsv(text: string): GpuInfo[] {
  const gpus: GpuInfo[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith("index")) continue
    const parts = line.split(",").map((part) => part.trim())
    if (parts.length < 3) continue
    const index = Number(parts[0])
    const driver = parts[parts.length - 1] ?? ""
    const memoryMiB = Number(String(parts[parts.length - 2] ?? "").replace(/[^\d.]/g, ""))
    const name = parts.slice(1, parts.length - 2).join(", ")
    if (!Number.isFinite(index) || !Number.isFinite(memoryMiB) || !name) continue
    gpus.push({ index, name, memoryMiB, driver })
  }
  return gpus
}

export function nvidiaSmiCandidates(win: boolean): string[] {
  const fromPath = ["nvidia-smi"]
  if (!win) return fromPath
  const root = process.env.SystemRoot || "C:\\Windows"
  const pf = process.env.ProgramFiles || "C:\\Program Files"
  return [
    ...fromPath,
    join(root, "System32", "nvidia-smi.exe"),
    join(pf, "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe"),
  ]
}

function which(command: string): string | null {
  const hit = spawnSync(command, ["--version"], {
    encoding: "utf8",
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(command),
  })
  if (hit.error) return null
  if (hit.status !== 0) return null
  return command
}

function findNvidiaSmi(win: boolean): string | null {
  for (const candidate of nvidiaSmiCandidates(win)) {
    if (candidate.includes("\\") || candidate.includes("/")) {
      if (existsSync(candidate)) return candidate
      continue
    }
    const hit = spawnSync(candidate, ["--query-gpu=name", "--format=csv,noheader"], {
      encoding: "utf8",
    })
    if (!hit.error && hit.status === 0) return candidate
  }
  return null
}

function pythonVersion(): string | null {
  for (const cmd of [
    ["python3", ["--version"]],
    ["python", ["--version"]],
    ["py", ["-3", "--version"]],
  ] as [string, string[]][]) {
    const hit = spawnSync(cmd[0], cmd[1], { encoding: "utf8" })
    const text = `${hit.stdout ?? ""}${hit.stderr ?? ""}`
    const match = text.match(/Python\s+(\d+\.\d+\.\d+)/i)
    if (!hit.error && match) return match[1]
  }
  return null
}

function diskFreeGiB(dir: string): number | null {
  try {
    const st = statfsSync(dir)
    return Math.round((Number(st.bavail) * Number(st.bsize)) / 1024 / 1024 / 1024)
  } catch {
    return null
  }
}

export function probeGpus(nvidiaSmi: string | null): GpuInfo[] {
  if (!nvidiaSmi) return []
  const hit = spawnSync(
    nvidiaSmi,
    ["--query-gpu=index,name,memory.total,driver_version", "--format=csv,noheader,nounits"],
    { encoding: "utf8" },
  )
  if (hit.error || hit.status !== 0) return []
  return parseNvidiaSmiCsv(`${hit.stdout ?? ""}${hit.stderr ?? ""}`)
}

export function probeMachine(cwd = process.cwd()): MachineProbe {
  const win = platform() === "win32"
  const nvidiaSmi = findNvidiaSmi(win)
  const nodeMajor = Number(process.versions.node.split(".")[0])
  return {
    os: `${platform()} ${release()}`,
    arch: arch(),
    platform: platform(),
    release: release(),
    cpus: cpus().length,
    ramGiB: Math.round(totalmem() / 1024 / 1024 / 1024),
    diskFreeGiB: diskFreeGiB(cwd),
    home: homedir(),
    gpus: probeGpus(nvidiaSmi),
    tools: {
      node: process.version,
      nodeMajor,
      git: !spawnSync("git", ["--version"], { encoding: "utf8" }).error,
      python: pythonVersion(),
      npm: Boolean(which(win ? "npm.cmd" : "npm") || which("npm")),
      nvidiaSmi,
    },
  }
}

export function pickGpu(gpus: GpuInfo[]): GpuInfo | null {
  if (!gpus.length) return null
  return [...gpus].sort((a, b) => b.memoryMiB - a.memoryMiB)[0] ?? null
}

export function recommendProfile(probe: MachineProbe): MachineProfile {
  const warnings: string[] = []
  const gpu = pickGpu(probe.gpus)
  let ctx = 32768
  let kv4 = false
  let ok = true

  if (!probe.tools.nvidiaSmi || !gpu) {
    ok = false
    warnings.push(
      "No NVIDIA GPU via nvidia-smi. AGInt needs a CUDA driver. Vulkan hangs large local model at Processing 0%.",
    )
  } else if (gpu.memoryMiB >= 15000) {
    ctx = 32768
    kv4 = false
  } else if (gpu.memoryMiB >= 11000) {
    ctx = 8192
    kv4 = false
    warnings.push(
      `${gpu.name} has ~${gpu.memoryMiB} MiB. Pinning BONSAI_CTX=8192 (12 GB class, not 16 GB Super).`,
    )
  } else if (gpu.memoryMiB >= 8000) {
    ctx = 4096
    kv4 = true
    warnings.push(
      `${gpu.name} has ~${gpu.memoryMiB} MiB. Pinning BONSAI_CTX=4096 and BONSAI_KV4=1.`,
    )
  } else {
    ctx = 4096
    kv4 = true
    warnings.push(
      `${gpu.name} has ~${gpu.memoryMiB} MiB. large local model may OOM. Setup still writes a conservative profile.`,
    )
  }

  if (gpu && !/4080|4070 ti super|4090|3090|ada/i.test(gpu.name) && gpu.memoryMiB >= 15000) {
    warnings.push(
      `GPU name is ${gpu.name}, not a 4080 Super. 16 GB class still uses PTQ1_0 / 32K.`,
    )
  }

  if (probe.tools.nodeMajor < 20) {
    ok = false
    warnings.push(`Node ${probe.tools.node} is too old. ./deploy needs Node 20+.`)
  }
  if (!probe.tools.git) warnings.push("Git is missing. Setup cannot clone bonsai-2.")
  if (!probe.tools.python) warnings.push("Python 3 is missing. PrismML setup.sh/ps1 needs it.")
  if (probe.ramGiB < 16) {
    warnings.push(`System RAM is ${probe.ramGiB} GiB. 32 GB is comfortable for large local model mmap.`)
  }
  if (probe.diskFreeGiB !== null && probe.diskFreeGiB < 12) {
    warnings.push(
      `Only ${probe.diskFreeGiB} GiB free. PTQ1_0 + mmproj + venv need ~12 GB.`,
    )
  }

  return {
    packing: "PTQ1_0",
    ctx,
    ngl: 99,
    kv4,
    reasoningBudget: 2048,
    slots: 1,
    host: "127.0.0.1",
    publicPort: 8080,
    internalPort: 18080,
    gpu,
    ok,
    warnings,
  }
}

export function formatProbeReport(probe: MachineProbe, profile: MachineProfile): string {
  const lines = [
    "AGInt setup — this machine",
    `  OS:       ${probe.os} (${probe.arch})`,
    `  CPU:      ${probe.cpus} threads`,
    `  RAM:      ${probe.ramGiB} GiB`,
    `  Disk:     ${probe.diskFreeGiB === null ? "unknown" : `${probe.diskFreeGiB} GiB free`}`,
    `  Node:     ${probe.tools.node}`,
    `  npm:      ${probe.tools.npm ? "yes" : "MISSING"}`,
    `  Git:      ${probe.tools.git ? "yes" : "MISSING"}`,
    `  Python:   ${probe.tools.python ?? "MISSING"}`,
    `  nvidia-smi: ${probe.tools.nvidiaSmi ?? "MISSING"}`,
  ]
  if (!probe.gpus.length) lines.push("  GPU:      none")
  for (const gpu of probe.gpus) {
    lines.push(`  GPU ${gpu.index}:  ${gpu.name}  ${gpu.memoryMiB} MiB  driver ${gpu.driver}`)
  }
  lines.push("")
  lines.push("Profile written for ./deploy")
  lines.push(`  packing:   ${profile.packing}`)
  lines.push(`  context:   ${profile.ctx}`)
  lines.push(`  ngl:       ${profile.ngl}`)
  lines.push(`  KV:        ${profile.kv4 ? "KV4" : "FP16"}`)
  lines.push(`  think:     ${profile.reasoningBudget}`)
  lines.push(`  slots:     ${profile.slots}`)
  lines.push(`  decision kernel:      CPU System 1 at http://${profile.host}:${profile.publicPort} after ./deploy (not an orchestrator)`)
  lines.push(`  Bonsai:    http://${profile.host}:${profile.internalPort} (--agent harness)`)
  if (profile.warnings.length) {
    lines.push("")
    for (const warning of profile.warnings) lines.push(`  WARN: ${warning}`)
  }
  return lines.join("\n")
}

export function profileEnvUpdates(
  root: string,
  demo: string,
  profile: MachineProfile,
): Record<string, string | null> {
  return {
    AGINT_HOME: root,
    BONSAI_DEMO_DIR: demo,
    BONSAI_CTX: String(profile.ctx),
    BONSAI_NGL: String(profile.ngl),
    BONSAI_KV4: profile.kv4 ? "1" : null,
    BONSAI_HOST: profile.host,
    BONSAI_INTERNAL_PORT: String(profile.internalPort),
    HANDOFF_PORT: String(profile.publicPort),
    HANDOFF_HOST: profile.host,
    BONSAI_REASONING_BUDGET: String(profile.reasoningBudget),
    CONSOLE_PORT: "43173",
    AGINT_AUTOSTART: "1",
    AGINT_BROWSER_HOME: "1",
    AGINT_AGENT: "1",
    CLASSIFIER_BACKEND: process.env.CLASSIFIER_BACKEND?.trim() === "mock" ? "mock" : "local",
    KERNEL_PORT: process.env.KERNEL_PORT?.trim() || process.env.LOCAL_CLASSIFIER_PORT?.trim() || "18081",
    KERNEL_HOST: process.env.KERNEL_HOST?.trim() || "127.0.0.1",
    KERNEL_DEVICE: process.env.KERNEL_DEVICE?.trim() || "cpu",
    LOCAL_CLASSIFIER_PORT: process.env.KERNEL_PORT?.trim() || process.env.LOCAL_CLASSIFIER_PORT?.trim() || "18081",
  }
}

export function selftestMachine(): string[] {
  const failures: string[] = []
  const super4080 = parseNvidiaSmiCsv(
    "0, NVIDIA GeForce RTX 4080 Super, 16376, 560.94\n",
  )
  if (super4080[0]?.memoryMiB !== 16376 || !super4080[0]?.name.includes("4080")) {
    failures.push(`parse 4080 Super ${JSON.stringify(super4080)}`)
  }
  const probe = (gpus: GpuInfo[], extras: Partial<MachineProbe> = {}): MachineProbe => ({
    os: "win32",
    arch: "x64",
    platform: "win32",
    release: "10",
    cpus: 16,
    ramGiB: 32,
    diskFreeGiB: 200,
    home: "C:\\Users\\you",
    gpus,
    tools: {
      node: "v22.11.0",
      nodeMajor: 22,
      git: true,
      python: "3.12.0",
      npm: true,
      nvidiaSmi: "nvidia-smi",
    },
    ...extras,
  })
  const big = recommendProfile(probe(super4080))
  if (!big.ok || big.ctx !== 32768 || big.kv4) {
    failures.push(`16 GB profile ${JSON.stringify(big)}`)
  }
  const laptop = recommendProfile(
    probe([{ index: 0, name: "NVIDIA GeForce RTX 4080 Laptop GPU", memoryMiB: 12282, driver: "1" }]),
  )
  if (laptop.ctx !== 8192 || laptop.kv4) failures.push(`12 GB profile ctx=${laptop.ctx} kv4=${laptop.kv4}`)
  const eight = recommendProfile(
    probe([{ index: 0, name: "NVIDIA GeForce RTX 3070", memoryMiB: 8192, driver: "1" }]),
  )
  if (eight.ctx !== 4096 || !eight.kv4) failures.push(`8 GB profile ctx=${eight.ctx} kv4=${eight.kv4}`)
  const none = recommendProfile(probe([], { tools: { ...probe([]).tools, nvidiaSmi: null } }))
  if (none.ok) failures.push("no GPU must not be ok")
  const cands = nvidiaSmiCandidates(true)
  if (!cands.some((row) => row.toLowerCase().includes("nvidia-smi"))) {
    failures.push(`windows nvidia-smi candidates ${cands.join(", ")}`)
  }
  const env = profileEnvUpdates("C:\\Users\\you\\Developer\\AGInt", "C:\\Users\\you\\Developer\\AGInt\\bonsai-2", big)
  if (env.HOSTED_CLASSIFIER_MODEL !== undefined) failures.push("setup must not write HOSTED_CLASSIFIER_MODEL")
  if (env.HOSTED_CLASSIFIER_URL !== undefined) failures.push("setup must not write HOSTED_CLASSIFIER_URL")
  if (env.CLASSIFIER_BACKEND !== "local") failures.push(`classifier backend ${env.CLASSIFIER_BACKEND}`)
  if (env.KERNEL_PORT !== "18081") failures.push(`decision kernel port ${env.KERNEL_PORT}`)
  if (env.LOCAL_CLASSIFIER_PORT !== "18081") failures.push(`decision kernel alias port ${env.LOCAL_CLASSIFIER_PORT}`)
  if (!env.HANDOFF_PORT) failures.push("public front door port missing from .env updates")
  return failures
}
