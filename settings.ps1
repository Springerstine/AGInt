# ./settings -- open the AGInt settings UI.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Test-Path .\node_modules)) {
    Write-Host "Installing AGInt npm packages..."
    npm install
}
node --experimental-strip-types --disable-warning=ExperimentalWarning src/settings-cli.ts @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
