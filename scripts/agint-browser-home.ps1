# Point Chrome / Edge / Firefox at the AGInt orchestrator on browser start and new tab.
param(
    [Parameter(Position = 0)]
    [ValidateSet("enable", "disable", "status")]
    [string]$Action = "status"
)
$ErrorActionPreference = "Stop"
$url = $env:AGINT_ORCHESTRATOR_URL
if (-not $url) { $url = "http://127.0.0.1:8080/#chat" }

$chrome = "HKCU:\Software\Policies\Google\Chrome"
$edge = "HKCU:\Software\Policies\Microsoft\Edge"

function Set-ChromiumPolicy([string]$Root, [string]$HomeUrl) {
    New-Item -Path $Root -Force | Out-Null
    $urls = Join-Path $Root "RestoreOnStartupURLs"
    New-Item -Path $urls -Force | Out-Null
    New-ItemProperty -Path $Root -Name "HomepageLocation" -Value $HomeUrl -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $Root -Name "NewTabPageLocation" -Value $HomeUrl -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $Root -Name "HomepageIsNewTabPage" -Value 0 -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $Root -Name "RestoreOnStartup" -Value 4 -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $Root -Name "ShowHomeButton" -Value 1 -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $urls -Name "1" -Value $HomeUrl -PropertyType String -Force | Out-Null
}

function Clear-ChromiumPolicy([string]$Root) {
    if (Test-Path $Root) {
        Remove-Item -Path $Root -Recurse -Force
    }
}

function Test-ChromiumPolicy([string]$Root, [string]$HomeUrl) {
    if (-not (Test-Path $Root)) { return $false }
    try {
        $got = (Get-ItemProperty -Path $Root -Name "HomepageLocation" -ErrorAction Stop).HomepageLocation
        return $got -eq $HomeUrl
    } catch {
        return $false
    }
}

function Set-FirefoxHome([string]$HomeUrl) {
    $ini = Join-Path $env:APPDATA "Mozilla\Firefox\profiles.ini"
    if (-not (Test-Path $ini)) { return }
    $dir = $null
    Get-Content $ini | ForEach-Object {
        if ($_ -match "^Path=(.+)$") { $dir = $Matches[1] }
    }
    if (-not $dir) { return }
    $profile = if ([IO.Path]::IsPathRooted($dir)) { $dir } else { Join-Path (Join-Path $env:APPDATA "Mozilla\Firefox") $dir }
    if (-not (Test-Path $profile)) { return }
    $userJs = Join-Path $profile "user.js"
    $keep = @()
    if (Test-Path $userJs) {
        $keep = Get-Content $userJs | Where-Object {
            $_ -notmatch 'browser\.startup\.homepage' -and
            $_ -notmatch 'browser\.startup\.page' -and
            $_ -notmatch 'browser\.startup\.homepage_override\.mstone'
        }
    }
    $keep + @(
        "user_pref(`"browser.startup.homepage`", `"$HomeUrl`");",
        "user_pref(`"browser.startup.page`", 1);",
        "user_pref(`"browser.startup.homepage_override.mstone`", `"ignore`");"
    ) | Set-Content -Encoding utf8 $userJs
}

if ($Action -eq "status") {
    if ((Test-ChromiumPolicy $chrome $url) -or (Test-ChromiumPolicy $edge $url)) {
        Write-Output "enabled"
    } else {
        Write-Output "disabled"
    }
    exit 0
}

if ($Action -eq "disable") {
    Clear-ChromiumPolicy $chrome
    Clear-ChromiumPolicy $edge
    Write-Output "disabled"
    exit 0
}

Set-ChromiumPolicy $chrome $url
Set-ChromiumPolicy $edge $url
Set-FirefoxHome $url
Write-Output "enabled"
