# ./setup -- probe this PC, install decision kernel (System 1) + Bonsai runtime, write .env.
# hosted classifier is not installed. Classifier: convaiinnovations/laya on CPU.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Refresh-Path {
    $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machine;$user"
}

function Find-NvidiaSmi {
    foreach ($p in @(
        (Get-Command nvidia-smi -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue),
        "$env:SystemRoot\System32\nvidia-smi.exe",
        "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
    )) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
}

function Add-UserPath([string]$Dir) {
    if (-not $Dir -or -not (Test-Path $Dir)) { return }
    $user = [Environment]::GetEnvironmentVariable("Path", "User")
    if (-not $user) { $user = "" }
    $parts = $user.Split(";") | Where-Object { $_ }
    if ($parts -contains $Dir) { return }
    [Environment]::SetEnvironmentVariable("Path", "$Dir;$user", "User")
    $env:Path = "$Dir;$env:Path"
    Write-Host "Added to user PATH: $Dir"
}

function Test-Cmd([string]$Name) {
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Test-KernelPython {
    $candidates = @(
        @{ Cmd = "py"; Args = @("-3.12") },
        @{ Cmd = "python3.12"; Args = @() },
        @{ Cmd = "py"; Args = @("-3.11") },
        @{ Cmd = "python"; Args = @() }
    )
    foreach ($row in $candidates) {
        if (-not (Test-Cmd $row.Cmd)) { continue }
        try {
            $ver = & $row.Cmd @($row.Args) -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
        } catch {
            continue
        }
        if ("$ver" -match '^3\.(10|11|12)$') { return $true }
    }
    return $false
}

function Install-Winget([string]$Id, [string]$Label) {
    if (-not (Test-Cmd "winget")) {
        throw "$Label is missing and winget is not available. Install $Label, then rerun ./setup."
    }
    Write-Host "Installing $Label ($Id)..."
    winget install -e --id $Id --accept-package-agreements --accept-source-agreements
    Refresh-Path
}

$smi = Find-NvidiaSmi
if ($smi) {
    Add-UserPath (Split-Path -Parent $smi)
}

Write-Host "Checking host tools (install only if missing)..."
if (Test-Cmd "git") {
    Write-Host "  git already installed - skipping winget"
} else {
    Install-Winget "Git.Git" "Git"
}
if (Test-Cmd "node") {
    Write-Host "  node already installed - skipping winget"
} else {
    Install-Winget "OpenJS.NodeJS.LTS" "Node.js LTS"
}
if (Test-KernelPython) {
    Write-Host "  python 3.10-3.12 already installed - skipping winget (decision kernel)"
} else {
    Install-Winget "Python.Python.3.12" "Python 3.12"
}

Refresh-Path

if (-not (Test-Cmd "node")) {
    throw "Node.js 20+ is required. Install it from https://nodejs.org then rerun ./setup."
}
if (-not (Test-Cmd "git")) {
    throw "Git is required. Install Git for Windows, then rerun ./setup."
}
if (-not (Test-KernelPython)) {
    Write-Host "Python 3.10-3.12 is required for decision kernel. py -3.12 after installing Python 3.12, then rerun ./setup."
}

if (-not (Test-Path .\node_modules)) {
    Write-Host "Installing AGInt npm packages..."
    npm install
} else {
    Write-Host "  npm packages: node_modules present - skipping npm install"
}

node --experimental-strip-types --disable-warning=ExperimentalWarning src/setup.ts @args
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
