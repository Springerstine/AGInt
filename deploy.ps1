# ./deploy -- classifier in front of Bonsai on :8080.
# Run from AGInt. A leftover copy inside bonsai-2 still works.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Copy-DemoDeployFiles([string]$Demo) {
    $scripts = Join-Path $Demo "scripts"
    New-Item -ItemType Directory -Force -Path $scripts | Out-Null
    Copy-Item -Force (Join-Path $PSScriptRoot "deploy.ps1") (Join-Path $Demo "deploy.ps1")
    $bashDeploy = Join-Path $PSScriptRoot "deploy"
    if (Test-Path $bashDeploy) {
        Copy-Item -Force $bashDeploy (Join-Path $Demo "deploy")
    }
    Copy-Item -Force (Join-Path $PSScriptRoot "scripts\classifier-front.py") (Join-Path $scripts "classifier-front.py")
    $ui = Join-Path $PSScriptRoot "scripts\webui-local.json"
    if (Test-Path $ui) {
        Copy-Item -Force $ui (Join-Path $scripts "webui-local.json")
        Copy-Item -Force $ui (Join-Path $scripts "webui-config.json")
    }
}

function Resolve-Bonsai2 {
    . (Join-Path $PSScriptRoot "scripts\agint-home.ps1")
    Move-LegacyBonsaiIntoAgint -RepoRoot $PSScriptRoot | Out-Null
    return Get-Bonsai2Dir -RepoRoot $PSScriptRoot
}

function Deploy-FromAgint {
    . (Join-Path $PSScriptRoot "scripts\agint-home.ps1")
    $needsInstall =
        -not (Test-Path .\node_modules) -or
        -not (Test-Path .\node_modules\selfsigned) -or
        -not (Test-Path .\node_modules\qrcode)
    if ($needsInstall) {
        Write-Host "Installing AGInt dependencies..."
        npm install
    }
    $demo = Resolve-Bonsai2
    $env:BONSAI_DEMO_DIR = $demo
    Write-Host "AGInt is the source of truth. Run ./deploy from $(Get-AgintHome), not from bonsai-2."
    Write-Host "bonsai-2: $demo"
    npm run deploy -- @args
}

function Deploy-FromBonsaiDemo {
    $front = Join-Path $PSScriptRoot "scripts\classifier-front.py"
    if (-not (Test-Path $front)) {
        throw @"
Missing scripts\classifier-front.py in this bonsai-2 folder.

./deploy is not part of upstream PrismML Bonsai-demo. From AGInt:

  cd $env:USERPROFILE\Developer\AGInt
  ./deploy
"@
    }

    $ui = Join-Path $PSScriptRoot "scripts\webui-local.json"
    if (-not (Test-Path $ui)) {
        @'
{
  "mcpServers": "[]",
  "showToolCallInProgress": true
}
'@ | Set-Content -Encoding utf8 $ui
        Copy-Item -Force $ui (Join-Path $PSScriptRoot "scripts\webui-config.json")
    } else {
        Copy-Item -Force $ui (Join-Path $PSScriptRoot "scripts\webui-config.json")
    }

    $cuda = Join-Path $PSScriptRoot "bin\cuda\llama-server.exe"
    if (-not (Test-Path $cuda)) {
        throw "Missing bin\cuda\llama-server.exe. Install CUDA llama-server before ./deploy. Vulkan hangs at Processing 0%."
    }

    $internal = if ($env:BONSAI_INTERNAL_PORT) { $env:BONSAI_INTERNAL_PORT } else { "18080" }
    $public = if ($env:HANDOFF_PORT) { $env:HANDOFF_PORT } else { "8080" }
    if (-not $env:BONSAI_CTX) { $env:BONSAI_CTX = "32768" }
    if (-not $env:BONSAI_NGL) { $env:BONSAI_NGL = "99" }
    if (-not $env:BONSAI_HOST) { $env:BONSAI_HOST = "127.0.0.1" }
    Remove-Item Env:BONSAI_GGUF -ErrorAction SilentlyContinue
    Remove-Item Env:BONSAI_MMPROJ -ErrorAction SilentlyContinue
    $budget = if ($env:BONSAI_REASONING_BUDGET) { $env:BONSAI_REASONING_BUDGET } else { "2048" }

    $python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    if (-not (Test-Path $python)) { $python = "python" }

    Write-Host "bonsai-2 ./deploy: classifier on :$public, llama-server on :$internal"
    if (-not $env:HOSTED_CLASSIFIER_API_KEY) {
        Write-Host "HOSTED_CLASSIFIER_API_KEY unset -- using the local classifier mock."
    }

    $starter = Join-Path $PSScriptRoot "scripts\start_llama_server.ps1"
    $llama = Start-Process -FilePath "powershell.exe" -ArgumentList @(
        "-ExecutionPolicy", "Bypass",
        "-File", $starter,
        "--reasoning-budget", $budget,
        "-np", "1",
        "--agent",
        "--webui-config-file", "scripts\webui-local.json",
        "--port", $internal
    ) -WorkingDirectory $PSScriptRoot -PassThru -NoNewWindow

    try {
        $ok = $false
        for ($i = 0; $i -lt 180; $i++) {
            try {
                $resp = Invoke-WebRequest "http://127.0.0.1:$internal/health" -UseBasicParsing -TimeoutSec 2
                if ($resp.StatusCode -eq 200) { $ok = $true; break }
            } catch {}
            Start-Sleep -Seconds 1
        }
        if (-not $ok) {
            throw "Bonsai did not become healthy on :$internal. Check the llama-server banner is bin\cuda, not bin\vulkan."
        }
        $env:BONSAI_URL = "http://127.0.0.1:$internal"
        $env:HANDOFF_PORT = $public
        $env:HANDOFF_HOST = "127.0.0.1"
        & $python $front
    } finally {
        if ($llama -and -not $llama.HasExited) {
            Stop-Process -Id $llama.Id -Force -ErrorAction SilentlyContinue
        }
        Get-Process llama-server -ErrorAction SilentlyContinue | Where-Object {
            $_.Path -like "*\bin\cuda\llama-server.exe"
        } | Stop-Process -Force -ErrorAction SilentlyContinue
    }
}

if (Test-Path (Join-Path $PSScriptRoot "src\deploy.ts")) {
    Deploy-FromAgint
} elseif (Test-Path (Join-Path $PSScriptRoot "scripts\start_llama_server.ps1")) {
    Deploy-FromBonsaiDemo
} else {
    throw @"
./deploy lives in Developer\AGInt (the folder with deploy.ps1 and package.json), not in bonsai-2.

You ran it from: $PWD

  cd $env:USERPROFILE\Developer\AGInt
  ./deploy

Install or migrate with .\scripts\install-agint.ps1 if that folder is empty.
"@
}
