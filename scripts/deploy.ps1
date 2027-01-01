# Back-compat wrapper. Prefer ./deploy from the repo root.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
& .\deploy.ps1 @args
