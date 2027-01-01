# Wire remotes so GitHub is the canonical remote (origin + pushDefault).
# Cursor Origin becomes optional remote origin-cursor only.
# Safe to run from ./setup on any machine / cloud agent.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$GithubHttps = if ($env:AGINT_GITHUB_URL) { $env:AGINT_GITHUB_URL } else { "https://github.com/Springerstine/AGInt.git" }
$GithubSsh = if ($env:AGINT_GITHUB_SSH_URL) { $env:AGINT_GITHUB_SSH_URL } else { "git@github.com:Springerstine/AGInt.git" }
$CursorUrl = if ($env:AGINT_ORIGIN_URL) { $env:AGINT_ORIGIN_URL } else { "https://origin.cursor.com/git/springerstine/AGInt.git" }

$GithubUrl = $GithubHttps
if ($env:AGINT_GITHUB_URL) {
    $GithubUrl = $env:AGINT_GITHUB_URL
} elseif (Test-Path (Join-Path $env:USERPROFILE ".ssh\agint_github_ed25519")) {
    $GithubUrl = $GithubSsh
} elseif ($env:SSH_AUTH_SOCK) {
    $GithubUrl = $GithubSsh
}

function Test-GitRepo {
    git rev-parse --git-dir 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

if (-not (Test-GitRepo)) {
    Write-Host "Not a git checkout at $Root - skip remotes."
    exit 0
}

function Ensure-Remote([string]$Name, [string]$Url) {
    git remote get-url $Name 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
        $cur = (git remote get-url $Name).Trim()
        if (($Name -eq "github" -or $Name -eq "origin") -and ($cur -match "github.com/.*/AGInt")) { return }
        if ($Name -eq "origin-cursor" -and ($cur -match "origin.cursor.com")) { return }
        git remote set-url $Name $Url 2>$null | Out-Null
    } else {
        git remote add $Name $Url
    }
}

$originUrl = ""
git remote get-url origin 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { $originUrl = (git remote get-url origin).Trim() }

if ($originUrl -match "origin.cursor.com") {
    Ensure-Remote -Name "origin-cursor" -Url $originUrl
} else {
    Ensure-Remote -Name "origin-cursor" -Url $CursorUrl
}

Ensure-Remote -Name "github" -Url $GithubUrl
Ensure-Remote -Name "origin" -Url $GithubUrl

git config --local --unset-all remote.pushDefault 2>$null | Out-Null
git config --local remote.pushDefault github 2>$null | Out-Null

Write-Host "Git remotes configured (GitHub is canonical; Origin is origin-cursor only):"
git remote -v
$pushDefault = git config --local --get remote.pushDefault 2>$null
if (-not $pushDefault) { $pushDefault = "(unset)" }
Write-Host "Default push remote: $pushDefault"
