#Requires -Version 5.1
[CmdletBinding()]
param(
  [string]$InstallDir,
  [string]$BinDir,
  [switch]$KeepState,
  [switch]$Purge
)

$ErrorActionPreference = 'Stop'

function Write-Step { param([string]$Message) Write-Host "[StremioX uninstall] $Message" -ForegroundColor Cyan }

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw "StremioX uninstall is Windows-only."
}

if (-not $InstallDir) {
  if ($PSScriptRoot) { $InstallDir = Split-Path -Parent $PSScriptRoot }
  else { $InstallDir = Join-Path $env:LOCALAPPDATA 'StremioX' }
}
$InstallDir = [IO.Path]::GetFullPath($InstallDir).TrimEnd('\')

if (-not $BinDir) { $BinDir = Join-Path $InstallDir 'bin' }
$BinDir = [IO.Path]::GetFullPath($BinDir).TrimEnd('\')

$shim = Join-Path $BinDir 'stremiox.cmd'
if (Test-Path $shim) {
  try {
    Write-Step 'Removing the active StremioX customization'
    & $shim uninstall --confirm --json | Out-Null
  } catch {
    Write-Host "  Patch removal reported: $($_.Exception.Message)" -ForegroundColor Yellow
  }
}

foreach ($name in @('stremiox.cmd', 'stremiox.ps1')) {
  $path = Join-Path $BinDir $name
  if (Test-Path $path) {
    Remove-Item -LiteralPath $path -Force
    Write-Step "Removed $path"
  }
}

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath) {
  $parts = $userPath -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ine $BinDir }
  $updated = ($parts -join ';')
  if ($updated -ne $userPath) {
    [Environment]::SetEnvironmentVariable('Path', $updated, 'User')
    Write-Step "Removed $BinDir from the user PATH"
  }
}

if (Test-Path -LiteralPath $InstallDir) {
  Remove-Item -LiteralPath $InstallDir -Recurse -Force
  Write-Step "Removed $InstallDir"
}

$stateDir = Join-Path $env:APPDATA 'StremioX'
if ($Purge -and (Test-Path -LiteralPath $stateDir)) {
  Remove-Item -LiteralPath $stateDir -Recurse -Force
  Write-Step "Purged $stateDir"
} elseif (-not $KeepState) {
  Write-Step "Kept $stateDir (use -Purge to delete themes, extensions and backups)"
}

Write-Step 'Uninstall complete'
