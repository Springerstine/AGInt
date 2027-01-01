# Start decision kernel (open-source System 1) on CPU. hosted classifier is not used.
# CUDA_VISIBLE_DEVICES=-1 so the 4080 Super stays on Bonsai 2.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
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

$VenvPy = Join-Path $Root ".venv-kernel\Scripts\python.exe"
if (-not (Test-Path $VenvPy)) {
    throw "Missing $VenvPy. Run ./setup to install decision kernel."
}
$Server = Join-Path $PSScriptRoot "kernel-server.py"
if (-not (Test-Path $Server)) {
    throw "Missing $Server"
}

$HostName = if ($env:KERNEL_HOST) { $env:KERNEL_HOST } elseif ($env:LOCAL_CLASSIFIER_HOST) { $env:LOCAL_CLASSIFIER_HOST } else { "127.0.0.1" }
$Port = if ($env:KERNEL_PORT) { $env:KERNEL_PORT } elseif ($env:LOCAL_CLASSIFIER_PORT) { $env:LOCAL_CLASSIFIER_PORT } else { "18081" }
$env:KERNEL_HOST = $HostName
$env:KERNEL_PORT = $Port
$env:KERNEL_DEVICE = if ($env:KERNEL_DEVICE) { $env:KERNEL_DEVICE } else { "cpu" }
$env:CUDA_VISIBLE_DEVICES = "-1"
$env:USE_TF = "0"
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"

Write-Host "decision kernel System 1 (not hosted classifier, not an orchestrator)"
Write-Host "  python  $VenvPy"
Write-Host "  device  $($env:KERNEL_DEVICE) (CPU so Bonsai keeps the GPU)"
Write-Host "  listen  http://${HostName}:${Port}"

& $VenvPy $Server
if ($LASTEXITCODE -ne 0) {
    throw "decision kernel server exited $LASTEXITCODE"
}
