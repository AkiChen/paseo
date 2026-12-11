[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [string]$BuildDirectory
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Get-PaseoFileHash([string]$Path) {
  $file = [IO.File]::OpenRead($Path)
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    [Convert]::ToBase64String($sha.ComputeHash($file))
  } finally {
    $sha.Dispose()
    $file.Dispose()
  }
}

$source = (Resolve-Path -LiteralPath $BuildDirectory).ProviderPath
$requiredFiles = @("Paseo.exe", "resources\app.asar", "resources\app-dist\index.html", "build-info.json")
foreach ($file in $requiredFiles) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)) {
    throw "Cannot install an incomplete Paseo build: $file is missing from $source"
  }
}

$programs = Join-Path $env:LOCALAPPDATA "Programs"
[void](New-Item -ItemType Directory -Path $programs -Force)
$programs = (Resolve-Path -LiteralPath $programs).ProviderPath
$latest = 0
foreach ($directory in Get-ChildItem -LiteralPath $programs -Directory) {
  if ($directory.Name -match '^Paseo-custom(\d+)$') {
    $latest = [Math]::Max($latest, [int]$Matches[1])
  }
}

$installName = "Paseo-custom$($latest + 1)"
$staging = Join-Path $programs ".Paseo-install-$([guid]::NewGuid().ToString('N'))"
[void](New-Item -ItemType Directory -Path $staging)

try {
  # Install beside earlier versions so a running client can keep using its own files.
  & robocopy $source $staging /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "Failed to install the Paseo build (robocopy exit code $LASTEXITCODE)."
  }

  foreach ($file in $requiredFiles) {
    $expected = Get-PaseoFileHash (Join-Path $source $file)
    $actual = Get-PaseoFileHash (Join-Path $staging $file)
    if ($actual -ne $expected) {
      throw "Installed file does not match the build: $file"
    }
  }

  Rename-Item -LiteralPath $staging -NewName $installName
  Join-Path $programs $installName
} finally {
  if (Test-Path -LiteralPath $staging) {
    $resolvedStaging = (Resolve-Path -LiteralPath $staging).ProviderPath
    if ((Split-Path $resolvedStaging -Parent) -eq $programs) {
      Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
    }
  }
}
