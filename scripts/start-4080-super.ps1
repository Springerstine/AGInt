# Start Bonsai 2 with 4080 Super defaults: CUDA, PTQ1_0, 32K, one slot, thinking cap.
# The runtime lives under Developer\AGInt\bonsai-2.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "agint-home.ps1")
$Demo = Get-Bonsai2Dir -RepoRoot $Root

$EnvFile = Join-Path $Root ".env"
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        if (-not $line -or $line.StartsWith("#") -or $line -notmatch "=") { return }
        $pair = $line.Split("=", 2)
        $name = $pair[0].Trim()
        $value = $pair[1].Trim().Trim('"').Trim("'")
        if (-not $name) { return }
        $current = [Environment]::GetEnvironmentVariable($name)
        if (-not $current) { Set-Item -Path "Env:$name" -Value $value }
    }
}

$Starter = Join-Path $Demo "scripts\start_llama_server.ps1"
if (-not (Test-Path $Starter)) {
    Write-Error "bonsai-2 is not installed. Run .\scripts\install-4080-super.ps1 first."
}

$Cuda = Join-Path $Demo "bin\cuda\llama-server.exe"
$Vulkan = Join-Path $Demo "bin\vulkan\llama-server.exe"
if (-not (Test-Path $Cuda)) {
    if (Test-Path $Vulkan) {
        Write-Host "Only Vulkan llama-server is installed. That hangs the large local model web UI at Processing 0%." -ForegroundColor Yellow
        Write-Host "Fetching CUDA binaries..."
        & (Join-Path $Root "scripts\fetch-cuda-windows.ps1")
    }
    if (-not (Test-Path $Cuda)) {
        Write-Error "Missing $Cuda. Run .\scripts\fetch-cuda-windows.ps1 then retry."
    }
}

Set-Location $Demo
$ModelDir = Join-Path $Demo "models\bonsai2-gguf\27B"
$Ptq = Join-Path $ModelDir "Ternary-Bonsai-2-27B-PTQ1_0.gguf"
$Pq2 = Join-Path $ModelDir "Ternary-Bonsai-2-27B-PQ2_0.gguf"
if (-not (Test-Path $Ptq) -and -not (Test-Path $Pq2)) {
    Write-Error "No large local model GGUF in $ModelDir. Run .\scripts\install-4080-super.ps1 first."
}

# Official Windows launcher ignores BONSAI_GGUF. Do not set it; it only misleads.
Remove-Item Env:BONSAI_GGUF -ErrorAction SilentlyContinue
Remove-Item Env:BONSAI_MMPROJ -ErrorAction SilentlyContinue
if (-not $env:BONSAI_CTX) { $env:BONSAI_CTX = "32768" }
if (-not $env:BONSAI_NGL) { $env:BONSAI_NGL = "99" }
if (-not $env:BONSAI_HOST) { $env:BONSAI_HOST = "127.0.0.1" }
if (-not $env:BONSAI_PORT) { $env:BONSAI_PORT = "8080" }

$agentOn = $env:AGINT_AGENT -ne "0"
if ($agentOn) {
    $bh = $env:BONSAI_HOST
    if ($bh -ne "127.0.0.1" -and $bh -ne "localhost" -and $bh -ne "::1") {
        Write-Error "Refusing to start Bonsai --agent on BONSAI_HOST=$bh. Agent tools must stay on loopback. Use the AGInt hub for LAN access."
    }
}

$Budget = if ($env:BONSAI_REASONING_BUDGET) { $env:BONSAI_REASONING_BUDGET } else { "2048" }

Write-Host "model dir $ModelDir"
Write-Host "binary   $Cuda"
Write-Host "context  $($env:BONSAI_CTX)"
Write-Host "ngl      $($env:BONSAI_NGL)"
Write-Host "listen   http://$($env:BONSAI_HOST):$($env:BONSAI_PORT)"
Write-Host "Refuse to continue if the next banner prints bin\vulkan."

$LocalUi = Join-Path $Root "scripts\webui-local.json"
$DemoUi = Join-Path $Demo "scripts\webui-local.json"
$DemoDefaultUi = Join-Path $Demo "scripts\webui-config.json"
if (Test-Path $LocalUi) {
    Copy-Item -Force $LocalUi $DemoUi
    Copy-Item -Force $LocalUi $DemoDefaultUi
}

$Identity = Join-Path $Root "scripts\agint-identity.md"
if (Test-Path $Identity) {
    Copy-Item -Force $Identity (Join-Path $Demo "AGINT.md")
    Copy-Item -Force $Identity (Join-Path $Demo "CLASSIFIER.md")
}

Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
$starterArgs = @("--reasoning-budget", $Budget, "-np", "1")
if ($env:AGINT_AGENT -ne "0") { $starterArgs += "--agent" }
$starterArgs += @("--webui-config-file", "scripts\webui-local.json")
$passPort = $args -notcontains "--port"
if ($passPort) {
    & $Starter @starterArgs --port $env:BONSAI_PORT @args
} else {
    & $Starter @starterArgs @args
}
