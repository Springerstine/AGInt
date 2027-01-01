# Install this program and the local AI into %USERPROFILE%\Developer\AGInt.
# That folder is the source of truth. Leftover Developer\Bonsai-demo is renamed to AGInt\bonsai-2.
$ErrorActionPreference = "Stop"
$Src = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "agint-home.ps1")
$Dest = Get-AgintHome

New-Item -ItemType Directory -Force -Path (Split-Path $Dest -Parent) | Out-Null
New-Item -ItemType Directory -Force -Path $Dest | Out-Null

$srcFull = (Resolve-Path $Src).Path
$destFull = (Resolve-Path $Dest).Path

if ($srcFull -eq $destFull) {
    Write-Host "Program already lives at $Dest"
} else {
    Write-Host ("Installing AGInt program to {0}" -f $Dest)
    & robocopy $Src $Dest /E /XO /NFL /NDL /NJH /NJS /NP /XD node_modules dist Bonsai-demo bonsai-2 .venv .git | Out-Null
    $rc = $LASTEXITCODE
    if ($rc -ge 8) {
        throw "robocopy failed with code $rc"
    }
}

$demo = Move-LegacyBonsaiIntoAgint -RepoRoot $Src
Write-Host ""
Write-Host "AGInt is the source of truth for local AI on this machine."
Write-Host "  Program, classifier, skills, ./deploy : $Dest"
Write-Host "  Bonsai 2 + llama.cpp           : $demo"
Write-Host "Next:"
Write-Host "  cd $Dest"
Write-Host "  ./setup"
Write-Host "  ./deploy"
