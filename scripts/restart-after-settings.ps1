# Detached helper: wait for the current ./deploy tree to exit, then start a fresh one.
# Spawned only when the hub is NOT under ./deploy (fallback). Prefer exit code 75.
param(
    [string]$LogFile = ""
)
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not $LogFile) {
    $LogFile = Join-Path $Root "logs\restart-after-settings.log"
}
$logDir = Split-Path -Parent $LogFile
if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
}

function Write-Log([string]$Message) {
    $line = "$(Get-Date -Format o)  $Message"
    Add-Content -Path $LogFile -Value $line -ErrorAction SilentlyContinue
    Write-Host $line
}

function Read-EnvPort([string]$Name, [int]$Fallback) {
    $envFile = Join-Path $Root ".env"
    if (-not (Test-Path $envFile)) { return $Fallback }
    foreach ($line in Get-Content $envFile) {
        $trim = $line.Trim()
        if (-not $trim -or $trim.StartsWith("#") -or $trim -notmatch "=") { continue }
        $pair = $trim.Split("=", 2)
        if ($pair[0].Trim() -eq $Name) {
            $n = 0
            if ([int]::TryParse($pair[1].Trim().Trim('"').Trim("'"), [ref]$n) -and $n -gt 0) {
                return $n
            }
        }
    }
    return $Fallback
}

function Test-PortOpen([int]$Port) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(400)
        if (-not $ok) { $client.Close(); return $false }
        $client.EndConnect($iar) | Out-Null
        $client.Close()
        return $true
    } catch {
        return $false
    }
}

$hubPort = Read-EnvPort "HANDOFF_PORT" 8080
$bonsaiPort = Read-EnvPort "BONSAI_INTERNAL_PORT" 18080

Write-Log "AGInt settings restart: waiting for hub :$hubPort and Bonsai :$bonsaiPort to stop…"

Start-Sleep -Seconds 2
for ($i = 0; $i -lt 90; $i++) {
    $hubUp = Test-PortOpen $hubPort
    $bonsaiUp = Test-PortOpen $bonsaiPort
    if (-not $hubUp -and -not $bonsaiUp) { break }
    Start-Sleep -Seconds 1
}

Get-Process llama-server -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -like "*\bin\cuda\llama-server.exe" -or $_.Path -like "*\bin\vulkan\llama-server.exe"
} | Stop-Process -Force -ErrorAction SilentlyContinue

Start-Sleep -Seconds 1
Write-Log "AGInt settings restart: starting ./deploy…"
$deploy = Join-Path $Root "deploy.ps1"
# New console so the operator can see the relaunch; survives this helper exiting.
Start-Process -FilePath "powershell.exe" -ArgumentList @(
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", $deploy
) -WorkingDirectory $Root
Write-Log "AGInt settings restart: deploy process launched."
