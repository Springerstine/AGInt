# Move an existing Bonsai-demo / bonsai-2 clone into Developer\AGInt\bonsai-2.
# Example:
#   .\scripts\install-demo-deploy.ps1
#   .\scripts\install-demo-deploy.ps1 -Demo %USERPROFILE%\Developer\Bonsai-demo
param(
    [Parameter(Mandatory = $false)]
    [string]$Demo
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "agint-home.ps1")

& (Join-Path $PSScriptRoot "install-agint.ps1")
$AgintRoot = Get-AgintHome
$dest = Join-Path $AgintRoot "bonsai-2"

if ($Demo) {
    if (-not (Test-Bonsai2 $Demo)) {
        throw "Not a bonsai-2 folder (missing start_llama_server): $Demo"
    }
    if (-not (Test-Bonsai2 $dest)) {
        Write-Host ("Moving local AI {0} to {1}" -f $Demo, $dest)
        New-Item -ItemType Directory -Force -Path $AgintRoot | Out-Null
        Move-Item -Path $Demo -Destination $dest
    } elseif ((Resolve-Path $Demo).Path -ne (Resolve-Path $dest).Path) {
        Write-Host "AGInt already has $dest -- not moving $Demo"
    }
} else {
    Move-LegacyBonsaiIntoAgint -RepoRoot $Root | Out-Null
}

Write-Host "AGInt is the source of truth for local AI."
Write-Host "Next:"
Write-Host "  cd $AgintRoot"
Write-Host "  ./deploy"
