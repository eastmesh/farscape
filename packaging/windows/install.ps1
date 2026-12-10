# Farscape Windows setup
# Run in PowerShell from the extracted release folder.
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Farscape'
$taskName = 'Farscape MeshCore Service'
New-Item -ItemType Directory -Force -Path $root | Out-Null
# Stop a running copy first, so it frees the port and its program file.
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Copy-Item (Join-Path $PSScriptRoot 'farscape.exe') (Join-Path $root 'farscape.exe') -Force
# Versions before the rename installed the program as meshcore-rust-client.exe.
Remove-Item -LiteralPath (Join-Path $root 'meshcore-rust-client.exe') -Force -ErrorAction SilentlyContinue
foreach ($name in @('LICENSE', 'THIRD-PARTY-NOTICES.txt')) {
  if (Test-Path (Join-Path $PSScriptRoot $name)) { Copy-Item (Join-Path $PSScriptRoot $name) (Join-Path $root $name) -Force }
}
$action = New-ScheduledTaskAction -Execute (Join-Path $root 'farscape.exe') -Argument '--web 127.0.0.1:8876'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Farscape local web service' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host 'Farscape installed and started. Open http://127.0.0.1:8876/ in your browser.'
Write-Host 'Uninstall with .\uninstall.ps1. User data is preserved.'
