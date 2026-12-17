# Fatman print agent: installs it on this PC for this Windows user, or updates it.
# It goes in %USERPROFILE%\FatmanPrintAgent and starts by itself when this user signs in to Windows.
# Run it again to update. uninstall.ps1 takes it off.
# -Download: fetch the agent from the till's site even when a copy sits next to this script.
# -NoPause: do not wait for Enter at the end (for a run from a script or another program).
param([switch]$Download, [switch]$NoPause)
$ErrorActionPreference = 'Stop'
$site = 'https://fatman-pos.greenwich.edu.pk/print-agent'
$dir = Join-Path $env:USERPROFILE 'FatmanPrintAgent'
$agent = Join-Path $dir 'fatman-print-agent.js'
$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'Fatman print agent.vbs'

function Wait-Close { if (-not $NoPause) { try { Read-Host 'Press Enter to close' | Out-Null } catch { } } }
function Stop-Here($msg) { Write-Host $msg -ForegroundColor Red; Wait-Close; exit 1 }

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Stop-Here 'Node.js is not installed. Install the LTS version from https://nodejs.org, then run this again.' }
$major = [int]((& $node --version) -replace '^v(\d+).*', '$1')
if ($major -lt 18) { Stop-Here "Node.js $(& $node --version) is too old. Install the LTS version from https://nodejs.org, then run this again." }

New-Item -ItemType Directory -Force -Path $dir | Out-Null
# the agent is a CommonJS script: this keeps a package.json higher up (say "type": "module") from changing that
Set-Content -Path (Join-Path $dir 'package.json') -Value '{ "type": "commonjs" }' -Encoding ASCII
$here = if ($PSScriptRoot -and -not $Download) { Join-Path $PSScriptRoot 'fatman-print-agent.js' } else { '' }
if ($here -and (Test-Path $here)) { Copy-Item $here $agent -Force; Write-Host 'Copied the agent from this folder.' }
else { Invoke-WebRequest -UseBasicParsing "$site/fatman-print-agent.js" -OutFile $agent; Write-Host 'Downloaded the agent.' }

# an older copy that is still running stops first
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*fatman-print-agent.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# starts with Windows, with no window: Startup folder -> wscript -> node
$q = '"'
$run = "$q$q$q$node$q$q $q$q$agent$q$q$q"
Set-Content -Path $vbs -Encoding ASCII -Value "CreateObject(${q}WScript.Shell${q}).Run $run, 0, False"
Start-Process -FilePath 'wscript.exe' -ArgumentList "$q$vbs$q"

$ok = $false
foreach ($i in 1..20) {
  Start-Sleep -Milliseconds 500
  try { $s = Invoke-RestMethod -Uri 'http://127.0.0.1:17321/status' -TimeoutSec 2; if ($s.ok) { $ok = $true; break } } catch { }
}
if (-not $ok) { Stop-Here "The agent did not start. Its log is $dir\agent.log" }
Write-Host ''
Write-Host "Fatman print agent $($s.version) is running, and starts by itself with Windows." -ForegroundColor Green
Write-Host 'Next: in the till, Till tab > Kitchen printer on the network: type the printer''s IP, tap Check, then Send kitchen slips there.'
Wait-Close
