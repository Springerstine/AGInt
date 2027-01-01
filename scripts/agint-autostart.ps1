# Register / remove AGInt so ./deploy starts at Windows sign-in (after power-on).
param(
    [Parameter(Position = 0)]
    [ValidateSet("enable", "disable", "status")]
    [string]$Action = "status"
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Task = "AGInt"
$Runner = Join-Path $PSScriptRoot "agint-autostart-run.ps1"

function Test-AgintTask {
    try {
        Get-ScheduledTask -TaskName $Task -ErrorAction Stop | Out-Null
        return $true
    } catch {
        return $false
    }
}

if ($Action -eq "status") {
    if (Test-AgintTask) { Write-Output "enabled" } else { Write-Output "disabled" }
    exit 0
}

if ($Action -eq "disable") {
    if (Test-AgintTask) {
        Unregister-ScheduledTask -TaskName $Task -Confirm:$false
    }
    Write-Output "disabled"
    exit 0
}

$arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Runner`""
$actionObj = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $Root
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $Task -Action $actionObj -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Output "enabled"
