# Canonical paths: Developer\AGInt is the source of truth for local AI.
# Local runtime folder is bonsai-2. Upstream GitHub remains PrismML-Eng/Bonsai-demo.
# Dot-source from other scripts:  . (Join-Path $PSScriptRoot "agint-home.ps1")

function Get-AgintHome {
    $raw = if ($env:AGINT_HOME) { $env:AGINT_HOME.Trim() } else { "" }
    # AGINT_HOME is the program path. Ignore boolean leftovers (HA uses AGINT_HA).
    if ($raw -and $raw -notmatch '^(?i:0|1|true|false|on|off)$') {
        return $raw
    }
    return Join-Path $env:USERPROFILE "Developer\AGInt"
}

function Test-Bonsai2([string]$Dir) {
    if (-not $Dir) { return $false }
    return (Test-Path (Join-Path $Dir "scripts\start_llama_server.ps1")) -or
        (Test-Path (Join-Path $Dir "scripts\start_llama_server.sh"))
}

function Get-Bonsai2Leftovers {
    param([string]$RepoRoot, [string]$Dest)
    $AgintRoot = Get-AgintHome
    $list = @(
        (Join-Path $AgintRoot "Bonsai-demo"),
        (Join-Path $env:USERPROFILE "Developer\Bonsai-demo"),
        (Join-Path $env:USERPROFILE "Developer\bonsai-2")
    )
    if ($RepoRoot) {
        $list += (Join-Path $RepoRoot "bonsai-2")
        $list += (Join-Path $RepoRoot "Bonsai-demo")
        # Recovery: AGINT_HOME=1 collision moved runtime under <repo>\1\bonsai-2
        $list += (Join-Path $RepoRoot "1\bonsai-2")
    }
    return $list | Where-Object { $_ -and $_ -ne $Dest }
}

function Get-Bonsai2Dir {
    param([string]$RepoRoot)
    if ($env:BONSAI_DEMO_DIR -and (Test-Bonsai2 $env:BONSAI_DEMO_DIR)) {
        return $env:BONSAI_DEMO_DIR
    }
    $dest = Join-Path (Get-AgintHome) "bonsai-2"
    $candidates = @($dest) + @(Get-Bonsai2Leftovers -RepoRoot $RepoRoot -Dest $dest)
    foreach ($dir in $candidates) {
        if (Test-Bonsai2 $dir) { return $dir }
    }
    return $dest
}

function Move-LegacyBonsaiIntoAgint {
    param([string]$RepoRoot)
    $AgintRoot = Get-AgintHome
    New-Item -ItemType Directory -Force -Path $AgintRoot | Out-Null
    $dest = Join-Path $AgintRoot "bonsai-2"
    if (Test-Bonsai2 $dest) {
        foreach ($leftover in (Get-Bonsai2Leftovers -RepoRoot $RepoRoot -Dest $dest)) {
            if ((Test-Path $leftover) -and (Test-Bonsai2 $leftover) -and ((Resolve-Path $leftover).Path -ne (Resolve-Path $dest).Path)) {
                Write-Host ("Local AI already lives at {0}" -f $dest)
                Write-Host ("Leftover folder still at {0}. AGInt\bonsai-2 is the source of truth." -f $leftover)
                break
            }
        }
        return $dest
    }
    foreach ($src in (Get-Bonsai2Leftovers -RepoRoot $RepoRoot -Dest $dest)) {
        if (-not (Test-Path $src)) { continue }
        $srcFull = (Resolve-Path $src).Path
        if ($srcFull -eq (Join-Path (Resolve-Path $AgintRoot).Path "bonsai-2")) { continue }
        if (Test-Bonsai2 $src) {
            Write-Host ("Moving local AI {0} to {1}" -f $srcFull, $dest)
            Move-Item -Path $srcFull -Destination $dest
            return $dest
        }
    }
    return $dest
}

# Back-compat aliases
function Test-BonsaiDemo([string]$Dir) { Test-Bonsai2 $Dir }
function Get-BonsaiDemoDir {
    param([string]$RepoRoot)
    return Get-Bonsai2Dir -RepoRoot $RepoRoot
}
