#Requires -Version 5.1
<#
.SYNOPSIS
Installs StremioX from a GitHub release with a single PowerShell command.

.EXAMPLE
iwr -useb https://raw.githubusercontent.com/Zxldrok/StremioX/main/install.ps1 | iex

.NOTES
Test overrides (for isolated validation only):
  STREMIOX_INSTALL_DIR, STREMIOX_BIN_DIR, STREMIOX_TEMP,
  STREMIOX_SKIP_PATH=1, STREMIOX_SKIP_STREMIO_DETECTION=1,
  STREMIOX_SKIP_APPLY=1, STREMIOX_RELEASE_ZIP, STREMIOX_FORCE_NODE_BOOTSTRAP=1,
  STREMIOX_NODE_ZIP, STREMIOX_NODE_SHA256
#>
[CmdletBinding()]
param(
  [string]$Version = 'latest',
  [string]$InstallDir,
  [string]$BinDir,
  [string]$ReleaseZip,
  [string]$ReleaseZipUrl,
  [switch]$SkipPath,
  [switch]$SkipStremioDetection,
  [switch]$SkipApply,
  [switch]$Force,
  [switch]$Uninstall,
  [switch]$KeepState,
  [switch]$Purge
)

$ErrorActionPreference = 'Stop'
$Repo = 'Zxldrok/StremioX'
$AssetSuffix = 'windows-x64.zip'

function Write-Step { param([string]$Message) Write-Host "[StremioX] $Message" -ForegroundColor Cyan }
function Write-WarnStep { param([string]$Message) Write-Host "[StremioX] $Message" -ForegroundColor Yellow }

function Get-Override {
  param([string]$Name, [string]$Fallback)
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ($value) { return $value }
  return $Fallback
}

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw 'StremioX supports Windows only.'
}

if (-not $InstallDir) { $InstallDir = Get-Override 'STREMIOX_INSTALL_DIR' (Join-Path $env:LOCALAPPDATA 'StremioX') }
if (-not $BinDir) { $BinDir = Get-Override 'STREMIOX_BIN_DIR' (Join-Path $InstallDir 'bin') }
if (-not $ReleaseZip) { $ReleaseZip = Get-Override 'STREMIOX_RELEASE_ZIP' '' }
if (-not $ReleaseZipUrl) { $ReleaseZipUrl = Get-Override 'STREMIOX_RELEASE_ZIP_URL' '' }
if ([Environment]::GetEnvironmentVariable('STREMIOX_SKIP_PATH') -eq '1') { $SkipPath = $true }
if ([Environment]::GetEnvironmentVariable('STREMIOX_SKIP_STREMIO_DETECTION') -eq '1') { $SkipStremioDetection = $true }
if ([Environment]::GetEnvironmentVariable('STREMIOX_SKIP_APPLY') -eq '1') { $SkipApply = $true }

$InstallDir = [IO.Path]::GetFullPath($InstallDir).TrimEnd('\')
$BinDir = [IO.Path]::GetFullPath($BinDir).TrimEnd('\')
$tempRoot = Get-Override 'STREMIOX_TEMP' $env:TEMP
$TempDir = Join-Path $tempRoot ('stremiox-install-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $TempDir | Out-Null

function Get-StremioInstallation {
  $locations = @()
  $registryKey = Get-ItemProperty -Path 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Stremio' -ErrorAction SilentlyContinue
  if ($registryKey -and $registryKey.InstallLocation) { $locations += $registryKey.InstallLocation }
  $lnv = Join-Path $env:LOCALAPPDATA 'Programs\LNV\Stremio-4'
  if (Test-Path -LiteralPath $lnv) { $locations += $lnv }

  foreach ($location in ($locations | Select-Object -Unique)) {
    $executable = Join-Path $location 'stremio.exe'
    if (Test-Path -LiteralPath $executable) {
      $versionInfo = (Get-Item -LiteralPath $executable).VersionInfo
      return [pscustomobject]@{
        Root       = $location
        Executable = $executable
        Version    = $versionInfo.ProductVersion
      }
    }
  }
  return $null
}

function Remove-StremioX {
  $shim = Join-Path $BinDir 'stremiox.cmd'
  if (Test-Path -LiteralPath $shim) {
    try { & $shim uninstall --confirm --json | Out-Null }
    catch { Write-WarnStep "Patch removal reported: $($_.Exception.Message)" }
  }

  foreach ($name in @('stremiox.cmd', 'stremiox.ps1')) {
    $path = Join-Path $BinDir $name
    if (Test-Path -LiteralPath $path) {
      Remove-Item -LiteralPath $path -Force
      Write-Step "Removed $path"
    }
  }

  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($userPath) {
    $parts = $userPath -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ine $BinDir }
    $updated = $parts -join ';'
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
    Write-Step "Kept $stateDir (use -Purge to delete StremioX state)"
  }
  Write-Step 'Uninstall complete'
}

if ($Uninstall) {
  Remove-StremioX
  return
}

$stremio = $null
if ($SkipStremioDetection) {
  Write-WarnStep 'Stremio detection skipped by override'
} else {
  $stremio = Get-StremioInstallation
  if ($stremio) {
    Write-Step "Detected Stremio $($stremio.Version) at $($stremio.Root)"
  } else {
    Write-WarnStep 'Stremio Desktop was not detected; the CLI will still be installed'
  }
}

function Resolve-ReleaseArtifact {
  if ($ReleaseZip) {
    $resolved = (Resolve-Path -LiteralPath $ReleaseZip).Path
    return [pscustomobject]@{
      Path    = $resolved
      Hash    = "$resolved.sha256"
      Url     = $null
      HashUrl = $null
    }
  }

  if ($ReleaseZipUrl) {
    $hashUrl = $null
    if ($ReleaseZipUrl -match '\.zip$') { $hashUrl = "$ReleaseZipUrl.sha256" }
    return [pscustomobject]@{
      Path    = $null
      Hash    = $null
      Url     = $ReleaseZipUrl
      HashUrl = $hashUrl
    }
  }

  $api = if ($Version -eq 'latest') {
    "https://api.github.com/repos/$Repo/releases/latest"
  } else {
    "https://api.github.com/repos/$Repo/releases/tags/$Version"
  }
  $release = Invoke-RestMethod -Uri $api -Headers @{ 'User-Agent' = 'stremiox-installer' }
  $asset = $release.assets |
    Where-Object { $_.name -like "*$AssetSuffix" -and $_.name -notlike '*.sha256' } |
    Select-Object -First 1
  if (-not $asset) { throw "No $AssetSuffix asset found for $($release.tag_name)" }
  $hashAsset = $release.assets | Where-Object { $_.name -eq ($asset.name + '.sha256') } | Select-Object -First 1
  $hashUrl = $null
  if ($hashAsset) { $hashUrl = $hashAsset.browser_download_url }

  Write-Step "Using release $($release.tag_name)"
  return [pscustomobject]@{
    Path    = $null
    Hash    = $null
    Url     = $asset.browser_download_url
    HashUrl = $hashUrl
  }
}

function Save-Download {
  param([string]$Url, [string]$Destination)
  if ($Url -match '^file://') {
    Copy-Item -LiteralPath ([uri]$Url).LocalPath -Destination $Destination -Force
    return
  }
  Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing
}

function Test-NodeExecutable {
  param([string]$Path)
  if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return $false }
  try { $raw = & $Path --version 2>$null } catch { return $false }
  if ($raw -match '^v(\d+)') { return [int]$matches[1] -ge 22 }
  return $false
}

function Install-PortableNode {
  Write-Step 'Node.js 22+ is missing; installing a verified portable runtime'
  $nodeZip = Get-Override 'STREMIOX_NODE_ZIP' ''
  $nodeSha = Get-Override 'STREMIOX_NODE_SHA256' ''

  if (-not $nodeZip) {
    $index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json'
    $nodeRelease = $index | Where-Object { $_.version -like 'v22.*' } | Select-Object -First 1
    if (-not $nodeRelease) { throw 'Node.js 22 could not be found on nodejs.org' }
    $nodeZip = "https://nodejs.org/dist/$($nodeRelease.version)/node-$($nodeRelease.version)-win-x64.zip"
    $shaContent = (Invoke-WebRequest -Uri "https://nodejs.org/dist/$($nodeRelease.version)/SHASUMS256.txt" -UseBasicParsing).Content
    $line = $shaContent -split "`r?`n" | Where-Object { $_ -match 'win-x64\.zip$' } | Select-Object -First 1
    if ($line) { $nodeSha = $line.Split()[0] }
  }

  $zipPath = Join-Path $TempDir 'stremiox-node.zip'
  Save-Download -Url $nodeZip -Destination $zipPath
  if ($nodeSha) {
    $actual = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $nodeSha.ToLowerInvariant()) { throw 'Portable Node.js checksum mismatch' }
  }

  $extractPath = Join-Path $TempDir 'node-extract'
  if (Test-Path -LiteralPath $extractPath) { Remove-Item -LiteralPath $extractPath -Recurse -Force }
  Expand-Archive -LiteralPath $zipPath -DestinationPath $extractPath -Force
  $located = Get-ChildItem -LiteralPath $extractPath -Filter 'node.exe' -Recurse | Select-Object -First 1
  if (-not $located) { throw 'node.exe was not found in the Node.js archive' }

  $runtimeDir = Join-Path $InstallDir 'runtime\node'
  New-Item -ItemType Directory -Force $runtimeDir | Out-Null
  Copy-Item -Path (Join-Path $located.DirectoryName '*') -Destination $runtimeDir -Recurse -Force
  $installed = Join-Path $runtimeDir 'node.exe'
  if (-not (Test-NodeExecutable $installed)) { throw 'Portable Node.js failed verification' }
  return $installed
}

function Resolve-NodeExecutable {
  if ([Environment]::GetEnvironmentVariable('STREMIOX_FORCE_NODE_BOOTSTRAP') -eq '1') {
    return Install-PortableNode
  }
  $command = Get-Command node -ErrorAction SilentlyContinue
  if ($command -and (Test-NodeExecutable $command.Source)) { return $command.Source }
  $bundled = Join-Path $InstallDir 'runtime\node\node.exe'
  if (Test-NodeExecutable $bundled) { return $bundled }
  return Install-PortableNode
}

$artifact = Resolve-ReleaseArtifact
$zipPath = $artifact.Path
if (-not $zipPath) { $zipPath = Join-Path $TempDir 'stremiox-release.zip' }
if (-not $artifact.Path) { Save-Download -Url $artifact.Url -Destination $zipPath }

$expectedHash = $null
if ($artifact.Hash -and (Test-Path -LiteralPath $artifact.Hash)) {
  $expectedHash = (Get-Content -LiteralPath $artifact.Hash -TotalCount 1).Trim().Split()[0]
} elseif ($artifact.HashUrl) {
  try {
    $hashPath = Join-Path $TempDir 'stremiox-release.sha256'
    Save-Download -Url $artifact.HashUrl -Destination $hashPath
    $expectedHash = (Get-Content -LiteralPath $hashPath -TotalCount 1).Trim().Split()[0]
  } catch {
    Write-WarnStep "Release checksum could not be downloaded: $($_.Exception.Message)"
  }
}
if ($expectedHash) {
  $actualHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualHash -ne $expectedHash.ToLowerInvariant()) { throw 'Release checksum mismatch' }
  Write-Step 'Release SHA-256 verified'
} else {
  Write-WarnStep 'No release checksum was available; continuing with the downloaded archive'
}

$extractPath = Join-Path $TempDir 'release-extract'
New-Item -ItemType Directory -Force $extractPath | Out-Null
Expand-Archive -LiteralPath $zipPath -DestinationPath $extractPath -Force
$payload = Get-ChildItem -LiteralPath $extractPath -Directory |
  Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'stremiox.mjs') } |
  Select-Object -First 1
if (-not $payload) {
  if (Test-Path -LiteralPath (Join-Path $extractPath 'stremiox.mjs')) { $payload = $extractPath }
  else { throw 'Release archive does not contain stremiox.mjs' }
}
$payloadPath = if ($payload -is [IO.DirectoryInfo]) { $payload.FullName } else { $payload }

$nodeExe = Resolve-NodeExecutable
Write-Step "Using Node.js at $nodeExe"

if (Test-Path -LiteralPath $InstallDir) {
  if ($Force) {
    Remove-Item -LiteralPath $InstallDir -Recurse -Force
  } else {
    $backupDir = "$InstallDir.backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Move-Item -LiteralPath $InstallDir -Destination $backupDir
    Write-Step "Previous installation preserved at $backupDir"
  }
}
New-Item -ItemType Directory -Force $InstallDir | Out-Null
Copy-Item -Path (Join-Path $payloadPath '*') -Destination $InstallDir -Recurse -Force

New-Item -ItemType Directory -Force $BinDir | Out-Null
$entry = Join-Path $InstallDir 'stremiox.mjs'
$shim = Join-Path $BinDir 'stremiox.cmd'
@"
@echo off
setlocal
"$nodeExe" "$entry" %*
exit /b %ERRORLEVEL%
"@ | Set-Content -LiteralPath $shim -Encoding ASCII -Force
Write-Step "Created global command $shim"

if (-not $SkipPath) {
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $parts = @()
  if ($userPath) { $parts = $userPath -split ';' | Where-Object { $_ } }
  $present = $parts | Where-Object { $_.TrimEnd('\') -ieq $BinDir }
  if (-not $present) {
    [Environment]::SetEnvironmentVariable('Path', (@($parts) + $BinDir) -join ';', 'User')
    $env:Path = "$env:Path;$BinDir"
    Write-Step "Added $BinDir to the user PATH"
  }
} else {
  Write-WarnStep 'PATH update skipped by override'
}

$versionOutput = & $shim --version 2>&1
if ($LASTEXITCODE -ne 0) { throw "Installed CLI verification failed: $versionOutput" }
Write-Step "stremiox $($versionOutput.Trim()) is ready"

if ($SkipApply) {
  Write-WarnStep 'Stremio customization skipped by override'
} elseif ($stremio) {
  Write-Step 'Applying StremioX customization to the detected installation'
  $apply = & $shim install --confirm --json 2>&1 | Out-String
  Write-Host $apply
  if ($LASTEXITCODE -ne 0) { Write-WarnStep 'The CLI installed correctly but customization was not applied; run "stremiox install --confirm" later' }
} else {
  Write-WarnStep 'Run "stremiox install --confirm" when Stremio Desktop is available'
}

try { Remove-Item -LiteralPath $TempDir -Recurse -Force -ErrorAction SilentlyContinue } catch { }
Write-Step 'Installation complete'
