@echo off
rem Fatman print agent: double-click to install or update it on this PC.
if exist "%~dp0install.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$f = Join-Path $env:TEMP 'fatman-print-agent-install.ps1'; Invoke-WebRequest -UseBasicParsing 'https://fatman-pos.greenwich.edu.pk/print-agent/install.ps1' -OutFile $f; & $f -Download"
)
