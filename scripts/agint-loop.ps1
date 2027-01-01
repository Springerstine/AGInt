# Time-based AGInt loop entry (Windows). Kill: $env:AGINT_DISABLE_LOOP=1
$ErrorActionPreference = "Stop"
if ($env:AGINT_DISABLE_LOOP -eq "1" -or $env:AGINT_DISABLE_LOOP -eq "true") {
  Write-Host "AGINT_DISABLE_LOOP set — refusing to run."
  exit 0
}
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
if (-not $env:AGINT_LOOP_GATE) { $env:AGINT_LOOP_GATE = "1" }
if (-not $env:AGINT_LOOP_VERIFY) { $env:AGINT_LOOP_VERIFY = "1" }
& bash "$PSScriptRoot/agint-loop.sh"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
