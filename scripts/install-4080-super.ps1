# Install PrismML Bonsai 2 for an RTX 4080 Super (Windows).
# Puts llama.cpp + weights in Developer\AGInt\bonsai-2 (source of truth).
# Skips clone / vendor setup / Hugging Face if those files already exist.
$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "agint-home.ps1")
& (Join-Path $PSScriptRoot "install-agint.ps1")
$Root = Get-AgintHome
Move-LegacyBonsaiIntoAgint -RepoRoot (Split-Path -Parent $PSScriptRoot) | Out-Null
if ($env:BONSAI_DEMO_DIR) {
    $Demo = $env:BONSAI_DEMO_DIR
} else {
    $Demo = Join-Path $Root "bonsai-2"
}

$ModelDir = Join-Path $Demo "models\bonsai2-gguf\27B"
$Ptq = Join-Path $ModelDir "Ternary-Bonsai-2-27B-PTQ1_0.gguf"
$Mmproj = Join-Path $ModelDir "Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf"
$Force = $env:AGINT_FORCE -eq "1"
$PtqMin = [int64]5000000000
$MmprojMin = [int64]400000000

function Test-SizedFile([string]$Path, [int64]$Min) {
    if (-not (Test-Path $Path)) { return $false }
    return ((Get-Item $Path).Length -ge $Min)
}

function Test-Cuda {
    return (Test-Path (Join-Path $Demo "bin\cuda\llama-server.exe"))
}

function Test-Demo {
    return (Test-Path (Join-Path $Demo "scripts\start_llama_server.ps1")) -or
        (Test-Path (Join-Path $Demo "scripts\start_llama_server.sh"))
}

Write-Host "== Installing Bonsai 2 (PTQ1_0) =="
Write-Host "Demo dir: $Demo"
if ($Force) {
    Write-Host "Re-download: yes (--force)"
} else {
    Write-Host "Re-download: no - skip files already on disk"
}

if (-not (Test-Demo)) {
    Write-Host "Cloning PrismML Bonsai-demo into $Demo"
    git clone https://github.com/PrismML-Eng/Bonsai-demo.git $Demo
} else {
    Write-Host "bonsai-2 already present - skipping git clone"
}

Set-Location $Demo
$env:BONSAI_FAMILY = if ($env:BONSAI_FAMILY) { $env:BONSAI_FAMILY } else { "bonsai2" }
$env:BONSAI_MODEL = if ($env:BONSAI_MODEL) { $env:BONSAI_MODEL } else { "27B" }
if (-not $env:BONSAI_SKIP_GGUF) { $env:BONSAI_SKIP_GGUF = "1" }
if (-not $env:BONSAI_OPENWEBUI) { $env:BONSAI_OPENWEBUI = "0" }
if (-not $env:BONSAI_CODE_INTERPRETER) { $env:BONSAI_CODE_INTERPRETER = "0" }

if ($Force -or -not (Test-Cuda)) {
    Write-Host "Installing CUDA llama-server via vendor setup.ps1"
    Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
    & .\setup.ps1
} else {
    Write-Host "CUDA llama-server already present - skipping vendor setup.ps1"
}

if (-not (Test-Path (Join-Path $Demo "bin\cuda\llama-server.exe"))) {
    Write-Host "[WARN] setup.ps1 did not install bin\cuda. Fetching CUDA binaries..." -ForegroundColor Yellow
    & (Join-Path $Root "scripts\fetch-cuda-windows.ps1")
}

$MissingGgufs = @()
if ($Force -or -not (Test-SizedFile $Ptq $PtqMin)) {
    $MissingGgufs += "Ternary-Bonsai-2-27B-PTQ1_0.gguf"
} else {
    Write-Host "PTQ1_0 already present - skipping download"
}
if ($Force -or -not (Test-SizedFile $Mmproj $MmprojMin)) {
    $MissingGgufs += "Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf"
} else {
    Write-Host "mmproj already present - skipping download"
}

function Resolve-Python {
    $exes = @()
    foreach ($path in @(
        (Join-Path $Demo ".venv\Scripts\python.exe"),
        (Join-Path $Root ".venv\Scripts\python.exe")
    )) {
        if (Test-Path $path) { $exes += $path }
    }
    foreach ($name in @("python.exe", "python3.exe", "python")) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source) { $exes += $cmd.Source }
    }
    foreach ($exe in $exes) {
        & $exe -c "import sys; sys.exit(0)" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { return $exe }
        Write-Host "Skipping $exe (interpreter would not start)"
    }
    if (Get-Command py -ErrorAction SilentlyContinue) {
        py -3 -c "import sys; sys.exit(0)" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { return "py -3" }
    }
    throw "Python is required to download GGUFs. Install Python, then rerun ./setup."
}

if ($MissingGgufs.Count -gt 0) {
    # Do not activate bonsai-2\.venv. That puts uv's hf.exe trampoline on PATH.
    $Py = Resolve-Python
    $Downloader = Join-Path $PSScriptRoot "download-gguf.py"
    if (-not (Test-Path $Downloader)) {
        throw "Missing GGUF helper: $Downloader"
    }
    New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null
    Write-Host "Downloading $($MissingGgufs -join ', ') with $Py (huggingface_hub, not hf CLI)"
    if ($Py -eq "py -3") {
        py -3 $Downloader $ModelDir @MissingGgufs
    } else {
        & $Py $Downloader $ModelDir @MissingGgufs
    }
    if ($LASTEXITCODE -ne 0) {
        throw "GGUF download failed (exit $LASTEXITCODE). PTQ1_0 is still missing."
    }
    foreach ($name in $MissingGgufs) {
        $path = Join-Path $ModelDir $name
        $min = $MmprojMin
        if ($name -like "*PTQ*" -or $name -like "*PQ2*") { $min = $PtqMin }
        if (-not (Test-SizedFile $path $min)) {
            throw "GGUF still missing or too small after download: $path"
        }
    }
} else {
    Write-Host "GGUFs already on disk - skipping Hugging Face"
}

# start_llama_server.ps1 ignores BONSAI_GGUF and prefers PQ2_0 over PTQ1_0.
$Pq2 = Join-Path $ModelDir "Ternary-Bonsai-2-27B-PQ2_0.gguf"
if (Test-Path $Pq2) {
    Write-Host "Parking PQ2_0 so the Windows launcher picks PTQ1_0."
    Move-Item -Force $Pq2 "$Pq2.parked"
}

Write-Host ""
Write-Host "Local AI lives under AGInt: $Root"
Write-Host "Next: cd $Root ; ./deploy"
Write-Host "Confirm the banner prints bin\cuda\llama-server.exe, not bin\vulkan."
