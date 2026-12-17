# Fatman print agent: stops it and takes it off this PC. The till then prints kitchen slips at the counter.
# -NoPause: do not wait for Enter at the end.
param([switch]$NoPause)
$dir = Join-Path $env:USERPROFILE 'FatmanPrintAgent'
$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'Fatman print agent.vbs'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*fatman-print-agent.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item $vbs -Force -ErrorAction SilentlyContinue
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'The Fatman print agent is stopped and removed.' -ForegroundColor Green
if (-not $NoPause) { try { Read-Host 'Press Enter to close' | Out-Null } catch { } }
