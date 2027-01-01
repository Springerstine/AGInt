# Download PrismML llama.cpp CUDA binaries into AGInt\bonsai-2\bin\cuda.
# Windows setup.ps1 often installs Vulkan when nvidia-smi is not on PATH.
# Vulkan large local model hangs the web UI at "Processing 0%".
#
# Pin prism-b10683-d8f26ee / CUDA 12.4: the current GitHub "latest" release
# lists Windows CUDA zips that 404 (prism-b10687-5d80cff).
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "agint-home.ps1")
if ($env:BONSAI_DEMO_DIR) {
    $Demo = $env:BONSAI_DEMO_DIR
} elseif (Test-Bonsai2 (Get-Location).Path) {
    $Demo = (Get-Location).Path
} else {
    $Demo = Get-Bonsai2Dir -RepoRoot $Root
}

if (-not (Test-Path (Join-Path $Demo "setup.ps1"))) {
    Write-Error "bonsai-2 not found at $Demo. Set BONSAI_DEMO_DIR or run this from AGInt\bonsai-2."
}

Write-Host "== Fetching PrismML CUDA llama-server into $Demo =="

$smi = $null
foreach ($p in @(
    (Get-Command nvidia-smi -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue),
    "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe",
    "$env:SystemRoot\System32\nvidia-smi.exe"
)) {
    if ($p -and (Test-Path $p)) { $smi = $p; break }
}
if (-not $smi) {
    Write-Error "nvidia-smi not found. Install the NVIDIA driver before CUDA llama-server."
}

$smiOut = & $smi 2>&1 | Out-String
Write-Host $smiOut

$tag = "prism-b10683-d8f26ee"
$cudaTag = "12.4"
$base = "https://github.com/PrismML-Eng/llama.cpp/releases/download/$tag"
$bin = Join-Path $Demo "bin\cuda"
New-Item -ItemType Directory -Force -Path $bin | Out-Null

function Install-Zip($asset) {
    $url = "$base/$asset"
    $zip = Join-Path $env:TEMP $asset
    Write-Host "Downloading $asset ..."
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath $bin -Force
    Remove-Item $zip -Force
}

Install-Zip "llama-$tag-bin-win-cuda-$cudaTag-x64.zip"
try {
    Install-Zip "cudart-llama-bin-win-cuda-$cudaTag-x64.zip"
} catch {
    Write-Host "[WARN] Could not download CUDA runtime DLLs. You may need the CUDA toolkit." -ForegroundColor Yellow
}

$server = Join-Path $bin "llama-server.exe"
if (-not (Test-Path $server)) {
    Write-Error "Download finished but $server is missing. Check $base for zip names."
}

Set-Content -Path (Join-Path $bin ".llama_release") -Value "$tag cuda-$cudaTag" -NoNewline -Encoding utf8
Write-Host "[OK] $server"
Write-Host "Restart with BONSAI_CTX=32768 and -np 1. Banner must print this cuda path, not bin\vulkan."
