@echo off
setlocal
chcp 65001 >nul
set "PLOTTERY_SHEET_INPUT=%~1"
set "PLOTTERY_SHEET_PORT=%~2"
if not defined PLOTTERY_SHEET_PORT set "PLOTTERY_SHEET_PORT=COM3"
set "PLOTTERY_AGENT_DIR=%~dp0..\apps\go"
if exist "%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin\go.exe" set "PATH=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin;%PATH%"
powershell -NoProfile -STA -Command "$ErrorActionPreference='Stop'; $jobPaths=@(); if(-not $env:PLOTTERY_SHEET_INPUT){Add-Type -AssemblyName System.Windows.Forms; $picker=New-Object System.Windows.Forms.OpenFileDialog; $picker.Multiselect=$true; $picker.Filter='Plottery (*.plottery.json)|*.plottery.json'; $picker.InitialDirectory=Join-Path $env:USERPROFILE 'Downloads'; if($picker.ShowDialog() -ne 'OK'){exit 0}; $jobPaths=@($picker.FileNames | Sort-Object { [regex]::Replace($_,'[0-9]+',{param($m) $m.Value.PadLeft(16,'0')}) }); $picker.Dispose()}else{$jobPaths=@([IO.Path]::GetFullPath($env:PLOTTERY_SHEET_INPUT))}; if(Get-Command go.exe -ErrorAction SilentlyContinue){& go.exe -C $env:PLOTTERY_AGENT_DIR run . sheet -port $env:PLOTTERY_SHEET_PORT @jobPaths}else{$agentExe=Join-Path $env:LOCALAPPDATA 'Plottery/bin/plottery-agent.exe'; & $agentExe sheet -port $env:PLOTTERY_SHEET_PORT @jobPaths}; exit $LASTEXITCODE"
set "PLOTTERY_SHEET_EXIT=%ERRORLEVEL%"
if not "%PLOTTERY_SHEET_EXIT%"=="0" pause
exit /b %PLOTTERY_SHEET_EXIT%
