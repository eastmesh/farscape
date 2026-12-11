# Farscape Windows setup
# Run in PowerShell from the extracted release folder.
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Farscape'
$taskName = 'Farscape MeshCore Service'
# 0.0.0.0 lets phones and tablets on the same network open Farscape too.
# Set FARSCAPE_BIND=127.0.0.1:8876 before running this to keep it to this computer.
$bind = if ($env:FARSCAPE_BIND) { $env:FARSCAPE_BIND } else { '0.0.0.0:8876' }
if ($bind -notmatch '^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$') { throw 'FARSCAPE_BIND must be IPv4:PORT, e.g. 127.0.0.1:8876' }
$port = $bind.Split(':')[1]
New-Item -ItemType Directory -Force -Path $root | Out-Null
# Stop a running copy first, so it frees the port and its program file.
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Copy-Item (Join-Path $PSScriptRoot 'farscape.exe') (Join-Path $root 'farscape.exe') -Force
# Versions before the rename installed the program as meshcore-rust-client.exe.
Remove-Item -LiteralPath (Join-Path $root 'meshcore-rust-client.exe') -Force -ErrorAction SilentlyContinue
foreach ($name in @('LICENSE', 'THIRD-PARTY-NOTICES.txt')) {
  if (Test-Path (Join-Path $PSScriptRoot $name)) { Copy-Item (Join-Path $PSScriptRoot $name) (Join-Path $root $name) -Force }
}
$action = New-ScheduledTaskAction -Execute (Join-Path $root 'farscape.exe') -Argument "--web $bind"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Farscape local web service' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host "Farscape installed and started. Open http://127.0.0.1:$port/ in your browser."
if ($bind.StartsWith('0.0.0.0:')) {
  try {
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
      ForEach-Object { Write-Host "On your other devices, open http://$($_.IPAddress):$port/" }
  } catch {}
  Write-Host 'If Windows asks whether to let Farscape through its firewall, allow it on private networks only.'
}
Write-Host 'Uninstall with .\uninstall.ps1. User data is preserved.'
