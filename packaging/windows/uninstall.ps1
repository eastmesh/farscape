$ErrorActionPreference = 'Stop'
$taskName = 'Farscape MeshCore Service'
$root = Join-Path $env:LOCALAPPDATA 'Farscape'
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Farscape program files and startup task removed. User data was not deleted.'
