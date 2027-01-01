# Schedule the single overnight loop entrypoint: scripts/agint-loop.sh
param(
    [Parameter(Position = 0)]
    [ValidateSet("enable", "disable", "status")]
    [string]$Action = "status"
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
if (-not $Root) { $Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path }
$TaskName = "AGIntLoop"
$Loop = Join-Path $Root "scripts\agint-loop.sh"
# Prefer PowerShell wrapper when bash is absent — call via Git Bash or WSL if present.
$Runner = Join-Path $Root "scripts\agint-loop.cmd"
if (-not (Test-Path $Runner)) {
    @"
@echo off
set AGINT_SKIP_DESKTOP=1
bash "%~dp0agint-loop.sh"
"@ | Set-Content -Path $Runner -Encoding ASCII
}

switch ($Action) {
    "enable" {
        $action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$Runner`"" -WorkingDirectory $Root
        $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddHours(1) -RepetitionInterval (New-TimeSpan -Hours 6) -RepetitionDuration ([TimeSpan]::MaxValue)
        Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Force | Out-Null
        Write-Output "enabled"
    }
    "disable" {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
        Write-Output "disabled"
    }
    "status" {
        $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        if ($task) { Write-Output "enabled" } else { Write-Output "disabled" }
    }
}
