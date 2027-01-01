# Map agint.local -> 127.0.0.1 in the Windows hosts file (may need elevation).
param(
    [Parameter(Position = 0)]
    [ValidateSet("enable", "disable", "status")]
    [string]$Action = "status"
)
$ErrorActionPreference = "Stop"
$Hosts = Join-Path $env:SystemRoot "System32\drivers\etc\hosts"
$Marker = "# agint-local-hub"
$Line = "127.0.0.1 agint.local $Marker"

function Test-Mapped {
    if (-not (Test-Path $Hosts)) { return $false }
    return Select-String -Path $Hosts -Pattern '^\s*127\.0\.0\.1\s+agint\.local\b' -Quiet
}

switch ($Action) {
    "status" {
        if (Test-Mapped) { Write-Output "enabled" } else { Write-Output "disabled" }
    }
    "enable" {
        if (Test-Mapped) { Write-Output "enabled"; exit 0 }
        try {
            Add-Content -Path $Hosts -Value $Line -Encoding ascii -ErrorAction Stop
        } catch {
            # Writing the hosts file needs an elevated shell; report cleanly, no stack dump.
            Write-Output "denied"
            exit 2
        }
        if (Test-Mapped) { Write-Output "enabled" } else { Write-Output "denied"; exit 2 }
    }
    "disable" {
        if (-not (Test-Path $Hosts)) { Write-Output "disabled"; exit 0 }
        $raw = Get-Content $Hosts
        $filtered = $raw | Where-Object { $_ -notmatch 'agint\.local' -and $_ -notmatch [regex]::Escape($Marker) }
        Set-Content -Path $Hosts -Value $filtered -Encoding ascii
        Write-Output "disabled"
    }
}
