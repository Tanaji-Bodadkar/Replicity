# Sets ARGUS up on Windows 10/11. Normally started by double-clicking setup.bat.
# Options: --yes  --no-shortcut  --dev  --force  --uninstall   (explained in README.md)
# Everything is kept inside this folder; no administrator rights are needed.
# For Windows PowerShell 5.1, which is part of Windows. Keep this file ASCII: 5.1 reads it as ANSI.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads many times slower in 5.1
$SetupArgs = $args
$Root = $PSScriptRoot
$Runtime = Join-Path $Root '.runtime'      # private copy of Node.js; the only folder this script deletes from

function Stop-Setup([string[]]$Lines) {
  Write-Host ''
  Write-Host ('ERROR: ' + ($Lines -join "`n       ")) -ForegroundColor Red
  exit 1
}
# Deletes one entry of .runtime.
function Remove-RuntimeEntry([string]$Name) {
  if (-not $Root -or -not $Name) { throw 'Nothing to delete was named.' }
  $path = Join-Path $Runtime $Name
  if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
}

try {
  Set-Location -LiteralPath $Root
  $Spec = Join-Path $Root 'scripts\node-runtime.txt'
  if (-not (Test-Path -LiteralPath $Spec) -or -not (Test-Path -LiteralPath (Join-Path $Root 'scripts\setup.js'))) {
    Stop-Setup 'Files are missing next to setup.bat.', 'Right-click the ZIP file, choose "Extract All", and run setup.bat in the extracted folder.'
  }
  $Values = @{}
  foreach ($line in Get-Content -LiteralPath $Spec) { if ($line -match '^([a-z0-9-]+) (\S+)\s*$') { $Values[$Matches[1]] = $Matches[2] } }
  $Version = $Values['version']

  # Files from a downloaded ZIP carry a mark that makes Windows ask for confirmation at every start.
  try { foreach ($f in 'setup.bat', 'setup.ps1', 'start-argus.bat') { Unblock-File -LiteralPath (Join-Path $Root $f) } } catch { Write-Verbose 'Not unblocked.' }

  $Machine = $env:PROCESSOR_ARCHITEW6432
  if (-not $Machine) { $Machine = $env:PROCESSOR_ARCHITECTURE }
  switch ($Machine) {
    'AMD64' { $Arch = 'win-x64' }
    'ARM64' { $Arch = 'win-arm64' }
    default { Stop-Setup "ARGUS needs 64-bit Windows 10 or 11 (this is $Machine)." }
  }

  if ($env:ARGUS_USE_SYSTEM_NODE -eq '1') {
    $Command = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $Command) { Stop-Setup 'ARGUS_USE_SYSTEM_NODE is set, but node.exe was not found.' }
    $Node = $Command.Path
    if ([int]((& $Node --version).TrimStart('v').Split('.')[0]) -lt 20) { Stop-Setup 'ARGUS needs Node.js 20 or newer.' }
  } else {
    $Node = Join-Path $Runtime 'node\node.exe'
    $Found = ''
    if (Test-Path -LiteralPath $Node) { try { $Found = & $Node --version } catch { $Found = '' } }
    if ($Found -ne "v$Version") {
      $Name = "node-v$Version-$Arch"
      $Url = "https://nodejs.org/dist/v$Version/$Name.zip"
      $Tmp = Join-Path $Runtime 'tmp'
      $Zip = Join-Path $Tmp 'node.zip'
      Remove-RuntimeEntry 'tmp'
      New-Item -ItemType Directory -Path $Tmp -Force | Out-Null

      Write-Host "Downloading Node.js $Version (about 35 MB) ..."
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      $Request = @{ Uri = $Url; OutFile = $Zip; UseBasicParsing = $true }
      if ($env:HTTPS_PROXY) { $Request.Proxy = $env:HTTPS_PROXY }
      $Reason = $null
      foreach ($try in 1..3) {
        try { Invoke-WebRequest @Request; $Reason = $null; break } catch { $Reason = $_.Exception.Message; Start-Sleep -Seconds (2 * $try) }
      }
      if ($Reason) { Stop-Setup "The download failed: $Url", $Reason, 'Check the internet connection and run setup.bat again.' }
      $Hash = (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($Hash -ne $Values[$Arch]) { Stop-Setup 'The downloaded Node.js file is damaged (wrong checksum).', 'Run setup.bat again.' }

      Write-Host 'Unpacking ...'
      # tar.exe (part of Windows 10 since 1803) is much faster than Expand-Archive.
      $Tar = Join-Path $env:SystemRoot 'System32\tar.exe'
      $Unpacked = $false
      if (Test-Path -LiteralPath $Tar) { & $Tar -xf $Zip -C $Tmp; $Unpacked = ($LASTEXITCODE -eq 0) }
      if (-not $Unpacked) { Expand-Archive -LiteralPath $Zip -DestinationPath $Tmp -Force }
      Remove-RuntimeEntry 'node'
      # A virus scanner can hold new files for a moment.
      foreach ($try in 1..5) {
        try { Move-Item -LiteralPath (Join-Path $Tmp $Name) -Destination (Join-Path $Runtime 'node'); break } catch { if ($try -eq 5) { throw }; Start-Sleep -Seconds 2 }
      }
      Remove-RuntimeEntry 'tmp'
    }
  }

  $global:LASTEXITCODE = 1   # stays 1 when Node.js does not start
  & $Node (Join-Path $Root 'scripts\setup.js') @SetupArgs
  $Code = $LASTEXITCODE
  if ($Code -eq 0 -and $SetupArgs -contains '--uninstall' -and (Test-Path -LiteralPath $Runtime)) { Remove-Item -LiteralPath $Runtime -Recurse -Force }
  exit $Code
} catch {
  Stop-Setup $_.Exception.Message, 'Close ARGUS if it is open, and run setup.bat again.'
}
