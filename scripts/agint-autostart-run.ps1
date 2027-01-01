# Hidden logon runner for the AGInt scheduled task.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$LogDir = Join-Path $Root "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$Log = Join-Path $LogDir "agint-boot.log"
$env:AGINT_SKIP_DESKTOP = "1"
try {
    & (Join-Path $Root "deploy.ps1") *>> $Log
} catch {
    $_ | Out-File -Append $Log
    throw
}
