import { FILES, PACKINGS } from "./data"

export type PackingId = keyof typeof PACKINGS
export type MmprojMode = "gpu" | "cpu" | "off"

export type PlannerSettings = {
  packing: PackingId
  ctx: number
  kv4: boolean
  mmproj: MmprojMode
  speculative: boolean
  displayReserve: boolean
  reasoningBudget: number
}

export const DEFAULT_PLANNER: PlannerSettings = {
  packing: "PTQ1_0",
  ctx: 32768,
  kv4: false,
  mmproj: "gpu",
  speculative: false,
  displayReserve: true,
  reasoningBudget: 2048,
}

/** Official launcher looks here. Windows start_llama_server.ps1 ignores BONSAI_GGUF. */
export const MODEL_DIR = "models/bonsai2-gguf/27B"

export const REASONING_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 512, label: "Low (512)" },
  { value: 2048, label: "Medium (2048)" },
  { value: 8192, label: "High (8192)" },
  { value: -1, label: "Max (unlimited)" },
] as const

function isPacking(value: string): value is PackingId {
  return value === "PTQ1_0" || value === "PQ2_0"
}

function isMmproj(value: string): value is MmprojMode {
  return value === "gpu" || value === "cpu" || value === "off"
}

export function readPlannerFromUrl(): PlannerSettings {
  if (typeof window === "undefined") return { ...DEFAULT_PLANNER }
  const q = new URLSearchParams(window.location.search)
  const packing = q.get("pack")
  const vision = q.get("vision")
  const ctx = Number(q.get("c"))
  const think = Number(q.get("think"))
  return {
    packing: packing && isPacking(packing) ? packing : DEFAULT_PLANNER.packing,
    ctx:
      Number.isFinite(ctx) && ctx >= 4096 && ctx <= 262144
        ? Math.round(ctx / 4096) * 4096
        : DEFAULT_PLANNER.ctx,
    kv4: q.get("kv4") === "1",
    mmproj: vision && isMmproj(vision) ? vision : DEFAULT_PLANNER.mmproj,
    speculative: q.get("spec") === "1",
    displayReserve: q.get("display") !== "0",
    reasoningBudget: Number.isFinite(think) ? think : DEFAULT_PLANNER.reasoningBudget,
  }
}

export function writePlannerToUrl(settings: PlannerSettings) {
  const q = new URLSearchParams()
  q.set("pack", settings.packing)
  q.set("c", String(settings.ctx))
  q.set("kv4", settings.kv4 ? "1" : "0")
  q.set("vision", settings.mmproj)
  q.set("spec", settings.speculative ? "1" : "0")
  q.set("display", settings.displayReserve ? "1" : "0")
  q.set("think", String(settings.reasoningBudget))
  const url = `${window.location.pathname}?${q.toString()}${window.location.hash}`
  window.history.replaceState(null, "", url)
}

export function ggufName(settings: PlannerSettings) {
  return PACKINGS[settings.packing].file
}

function hfFiles(settings: PlannerSettings): string[] {
  const files: string[] = [ggufName(settings)]
  if (settings.mmproj !== "off") files.push(FILES.mmproj)
  return files
}

function winPath(posix: string) {
  return posix.replaceAll("/", "\\")
}

function startArgs(settings: PlannerSettings) {
  // llama-server defaults to 4 unified slots. On 16 GB that multiplies KV
  // by four unless we pin a single slot. Speculative already forces -np 1.
  // --agent turns on local file/shell tools so the web UI stops claiming it
  // is a browser-only sandbox. webui-local.json disables Hugging Face and
  // DeepWiki MCP (those are remote).
  const np = settings.speculative ? "" : " -np 1"
  const local = " --agent --webui-config-file scripts/webui-local.json"
  if (settings.reasoningBudget < 0) return `${np}${local}`
  return ` --reasoning-budget ${settings.reasoningBudget}${np}${local}`
}

export const WEBUI_LOCAL_JSON = `{
  "mcpServers": "[]",
  "showToolCallInProgress": true
}`

export const WEBUI_LOCAL_PS = `@'
${WEBUI_LOCAL_JSON}
'@ | Set-Content -Encoding utf8 .\\scripts\\webui-local.json
Copy-Item -Force .\\scripts\\webui-local.json .\\scripts\\webui-config.json`

export const WEBUI_LOCAL_CMD = `powershell -ExecutionPolicy Bypass -Command "@'{
  \\"mcpServers\\": \\"[]\\",
  \\"showToolCallInProgress\\": true
}'@ | Set-Content -Encoding utf8 scripts\\webui-local.json; Copy-Item -Force scripts\\webui-local.json scripts\\webui-config.json"`

export const WEBUI_LOCAL_SH = `cat > scripts/webui-local.json <<'EOF'
${WEBUI_LOCAL_JSON}
EOF
cp -f scripts/webui-local.json scripts/webui-config.json`

function parkCommands(settings: PlannerSettings) {
  const dir = winPath(MODEL_DIR)
  const lines: string[] = []
  if (settings.packing === "PTQ1_0") {
    lines.push(
      `REM Launcher prefers PQ2_0 if both files exist. Park the demo default.`,
      `if exist ${dir}\\${FILES.pq2} move /Y ${dir}\\${FILES.pq2} ${dir}\\${FILES.pq2}.parked`,
    )
  }
  if (settings.mmproj === "off") {
    lines.push(
      `for %F in (${dir}\\*mmproj*.gguf) do move /Y "%F" "%F.parked"`,
    )
  }
  return lines
}

function parkCommandsPs(settings: PlannerSettings) {
  const dir = winPath(MODEL_DIR)
  const lines: string[] = []
  if (settings.packing === "PTQ1_0") {
    lines.push(
      `# Launcher prefers PQ2_0 if both files exist. Park the demo default.`,
      `$pq2 = "${dir}\\${FILES.pq2}"`,
      `if (Test-Path $pq2) { Move-Item -Force $pq2 "$pq2.parked" }`,
    )
  }
  if (settings.mmproj === "off") {
    lines.push(
      `Get-ChildItem "${dir}\\*mmproj*.gguf" -ErrorAction SilentlyContinue | ForEach-Object { Move-Item -Force $_.FullName "$($_.FullName).parked" }`,
    )
  }
  return lines
}

export const CUDA_RECOVERY_PS = `# Run from Developer\\AGInt. Ctrl+C the hung Vulkan server first.
# Pin prism-b10683: the current "latest" Windows CUDA llama zip 404s.
$ErrorActionPreference = "Stop"
$Agint = Join-Path $env:USERPROFILE "Developer\\AGInt"
if (Test-Path ".\\scripts\\fetch-cuda-windows.ps1") {
  $Agint = (Resolve-Path ".").Path
}
if (-not (Test-Path (Join-Path $Agint "scripts\\fetch-cuda-windows.ps1"))) {
  throw "cd into Developer\\AGInt first (the folder with ./deploy)."
}
Set-Location $Agint
.\\scripts\\fetch-cuda-windows.ps1
./deploy
# Banner must say Binary: ...\\bin\\cuda\\llama-server.exe
# If it still says bin\\vulkan, stop.`

export const CUDA_RECOVERY_CMD = `REM From Developer\\AGInt: use the PowerShell recovery tab to install CUDA.
REM Then:
cd /d %USERPROFILE%\\Developer\\AGInt
powershell -ExecutionPolicy Bypass -File .\\deploy.ps1`

export const SMOKE_WIN = `curl.exe -s http://127.0.0.1:8080/v1/chat/completions ^
  -H "Content-Type: application/json" ^
  -d "{\\"model\\":\\"bonsai\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Reply with the word ready.\\"}],\\"thinking_budget_tokens\\":0}"`

export const SMOKE_UNIX = `curl -s http://127.0.0.1:8080/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "bonsai",
    "messages": [{"role": "user", "content": "Reply with the word ready."}],
    "temperature": 1.0,
    "top_p": 0.95,
    "thinking_budget_tokens": 0
  }'`

export function buildCommands(settings: PlannerSettings) {
  const files = hfFiles(settings)
  const fileArgs = files.join(" ")
  const linuxPy = `python3 scripts/download-gguf.py ~/Developer/AGInt/bonsai-2/${MODEL_DIR} ${fileArgs}`
  const psPy = `python .\\scripts\\download-gguf.py $env:USERPROFILE\\Developer\\AGInt\\bonsai-2\\${winPath(MODEL_DIR)} ${fileArgs}`
  const cmdPy = `python scripts\\download-gguf.py %USERPROFILE%\\Developer\\AGInt\\bonsai-2\\${winPath(MODEL_DIR)} ${fileArgs}`
  const parkPs = parkCommandsPs(settings)
  const parkCmd = parkCommands(settings)

  const linuxInstall = `# AGInt is the source of truth for local AI (~/Developer/AGInt).
./setup

# Weights land in ~/Developer/AGInt/bonsai-2/${MODEL_DIR}
# To pin this planner's packing instead of the detected profile:
#   cd ~/Developer/AGInt
#   ${linuxPy}`

  const windowsInstall = `# AGInt is the source of truth for local AI (%USERPROFILE%\\Developer\\AGInt).
./setup

# Weights land in Developer\\AGInt\\bonsai-2\\${winPath(MODEL_DIR)}
# To pin this planner's packing (do not call hf.exe; uv trampolines fail on Windows):
#   cd $env:USERPROFILE\\Developer\\AGInt
#   ${psPy}${parkPs.length ? `\n#   ${parkPs.join("\n#   ")}` : ""}`

  const cmdInstall = `REM AGInt is the source of truth. Do not paste bash VAR=value ./setup.sh into CMD.
cd /d %USERPROFILE%\\Developer\\AGInt
powershell -ExecutionPolicy Bypass -File .\\setup.ps1
REM Weights: %USERPROFILE%\\Developer\\AGInt\\bonsai-2\\${winPath(MODEL_DIR)}
REM Optional overlay: ${cmdPy}${parkCmd.length ? `\nREM ${parkCmd.join("\nREM ")}` : ""}`

  const args = startArgs(settings)

  const linuxStart = `cd ~/Developer/AGInt
./deploy
# Chat + OpenAI API: http://127.0.0.1:8080 (classifier in front of Bonsai)
# Raw Bonsai (no classifier): ./scripts/start-4080-super.sh${args}`

  const psStart = `# AGInt is the source of truth. Do not run this inside the bonsai-2 clone.
cd $env:USERPROFILE\\Developer\\AGInt
# Banner must print Binary: ...\\bin\\cuda\\llama-server.exe — Vulkan hangs at 0%.
./deploy
# Raw Bonsai (no classifier): .\\scripts\\start-4080-super.ps1${args}`

  const cmdStart = `REM AGInt is the source of truth. ./deploy is PowerShell.
cd /d %USERPROFILE%\\Developer\\AGInt
powershell -ExecutionPolicy Bypass -File .\\deploy.ps1`

  return {
    linuxInstall,
    windowsInstall,
    cmdInstall,
    linuxStart,
    psStart,
    cmdStart,
  }
}

export function planSummary(settings: PlannerSettings) {
  const think =
    settings.reasoningBudget < 0
      ? "think unlimited"
      : settings.reasoningBudget === 0
        ? "think off"
        : `think ${settings.reasoningBudget}`
  const vision =
    settings.mmproj === "off"
      ? "text only"
      : settings.mmproj === "cpu"
        ? "vision on CPU"
        : "vision on GPU"
  return [
    settings.packing,
    `${Math.round(settings.ctx / 1024)}K ctx`,
    vision,
    settings.kv4 ? "KV4" : "FP16 KV",
    settings.speculative ? "speculative" : "1 slot",
    "local agent",
    think,
  ]
    .filter(Boolean)
    .join(" · ")
}
