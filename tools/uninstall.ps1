#Requires -Version 5.1
[CmdletBinding()]
param(
  [string]$InstallDir,
  [string]$BinDir,
  [switch]$SkipPath,
  [switch]$KeepState,
  [switch]$Purge
)

$ErrorActionPreference = 'Stop'

function Write-Step { param([string]$Message) Write-Host "[StremioX uninstall] $Message" -ForegroundColor Cyan }
function Write-WarnStep { param([string]$Message) Write-Host "[StremioX uninstall] $Message" -ForegroundColor Yellow }

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw 'StremioX uninstall is Windows-only.'
}

if ([Environment]::GetEnvironmentVariable('STREMIOX_SKIP_PATH') -eq '1') { $SkipPath = $true }

function Resolve-InstallDirectory {
  param([string]$Explicit)
  if ($Explicit) { return [IO.Path]::GetFullPath($Explicit).TrimEnd('\') }

  $candidates = @()
  if ($PSScriptRoot) { $candidates += $PSScriptRoot; $candidates += Split-Path -Parent $PSScriptRoot }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'stremiox.mjs'))) {
      return [IO.Path]::GetFullPath($candidate).TrimEnd('\')
    }
  }
  return [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'StremioX')).TrimEnd('\')
}

function Assert-SafeInstallDirectory {
  param([string]$Directory)
  if (-not (Test-Path -LiteralPath (Join-Path $Directory 'stremiox.mjs'))) {
    throw "Refusing to uninstall '$Directory': it is not a StremioX installation"
  }
  $normalized = $Directory.TrimEnd('\').ToLowerInvariant()
  $forbidden = @(
    $env:LOCALAPPDATA,
    $env:APPDATA,
    $env:USERPROFILE,
    [IO.Path]::GetPathRoot($Directory)
  ) | Where-Object { $_ } | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\').ToLowerInvariant() }
  if ($forbidden -contains $normalized) {
    throw "Refusing to uninstall a protected directory: $Directory"
  }
}

$InstallDir = Resolve-InstallDirectory -Explicit $InstallDir
Assert-SafeInstallDirectory -Directory $InstallDir

$metadataPath = Join-Path $InstallDir 'install.json'
if (-not $BinDir -and (Test-Path -LiteralPath $metadataPath)) {
  try {
    $metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
    if ($metadata.binDir) { $BinDir = [string]$metadata.binDir }
  } catch {
    Write-WarnStep "Install metadata could not be read: $($_.Exception.Message)"
  }
}
if (-not $BinDir) { $BinDir = Join-Path $InstallDir 'bin' }
$BinDir = [IO.Path]::GetFullPath($BinDir).TrimEnd('\')

$shim = Join-Path $BinDir 'stremiox.cmd'
if (Test-Path $shim) {
  try {
    Write-Step 'Removing the active StremioX customization'
    & $shim uninstall --confirm --json | Out-Null
  } catch {
    Write-WarnStep "Patch removal reported: $($_.Exception.Message)"
  }
}

foreach ($name in @('stremiox.cmd', 'stremiox.ps1', 'install.json')) {
  $path = Join-Path $BinDir $name
  if ($name -eq 'install.json') { $path = Join-Path $InstallDir $name }
  if (Test-Path -LiteralPath $path) {
    Remove-Item -LiteralPath $path -Force
    Write-Step "Removed $path"
  }
}

if ($SkipPath) {
  Write-WarnStep 'PATH cleanup skipped by override'
} else {
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($userPath) {
    $parts = $userPath -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ine $BinDir }
    $updated = ($parts -join ';')
    if ($updated -ne $userPath) {
      [Environment]::SetEnvironmentVariable('Path', $updated, 'User')
      Write-Step "Removed $BinDir from the user PATH"
    }
  }
}

Remove-Item -LiteralPath $InstallDir -Recurse -Force
Write-Step "Removed $InstallDir"

$stateDir = Join-Path $env:APPDATA 'StremioX'
if ($Purge -and (Test-Path -LiteralPath $stateDir)) {
  Remove-Item -LiteralPath $stateDir -Recurse -Force
  Write-Step "Purged $stateDir"
} elseif (-not $KeepState) {
  Write-Step "Kept $stateDir (use -Purge to delete themes, extensions and backups)"
}

Write-Step 'Uninstall complete'
