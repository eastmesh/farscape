# Farscape Windows setup
# Run in PowerShell from the extracted release folder.
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Farscape'
New-Item -ItemType Directory -Force -Path $root | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'meshcore-rust-client.exe') (Join-Path $root 'meshcore-rust-client.exe') -Force
foreach ($name in @('LICENSE', 'THIRD-PARTY-NOTICES.txt')) {
  if (Test-Path (Join-Path $PSScriptRoot $name)) { Copy-Item (Join-Path $PSScriptRoot $name) (Join-Path $root $name) -Force }
}
$taskName = 'Farscape MeshCore Service'
$action = New-ScheduledTaskAction -Execute (Join-Path $root 'meshcore-rust-client.exe') -Argument '--web 127.0.0.1:8876'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Farscape local web service' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host 'Farscape installed and started. Open http://127.0.0.1:8876/ in your browser.'
Write-Host 'Uninstall with .\uninstall.ps1. User data is preserved.'
