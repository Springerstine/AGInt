# Start the classifier front door only (no llama-server). Prefer ./deploy
# so Bonsai starts on an internal port and :8080 is classified automatically.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Test-Path .\node_modules)) {
  Write-Host "Installing AGInt dependencies..."
  npm install
}

if (-not $env:HANDOFF_PORT) { $env:HANDOFF_PORT = "8080" }
if (-not $env:HANDOFF_HOST) { $env:HANDOFF_HOST = "127.0.0.1" }
if (-not $env:HANDOFF_PROXY) { $env:HANDOFF_PROXY = "1" }
if (-not $env:BONSAI_URL) {
  $internal = if ($env:BONSAI_INTERNAL_PORT) { $env:BONSAI_INTERNAL_PORT } else { "18080" }
  $env:BONSAI_URL = "http://127.0.0.1:$internal"
}

Write-Host "classifier front door only. For the full stack run: ./deploy"
if (-not $env:HOSTED_CLASSIFIER_API_KEY) {
  Write-Host "HOSTED_CLASSIFIER_API_KEY is unset -- using the local mock classifier."
}
Write-Host "Public:  http://$($env:HANDOFF_HOST):$($env:HANDOFF_PORT)"
Write-Host "Bonsai:  $($env:BONSAI_URL)"
Write-Host ""

npm run handoff
