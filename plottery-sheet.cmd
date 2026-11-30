@echo off
setlocal
chcp 65001 >nul
set "PLOTTERY_SHEET_INPUT=%~1"
set "PLOTTERY_SHEET_PORT=%~2"
if not defined PLOTTERY_SHEET_PORT set "PLOTTERY_SHEET_PORT=COM3"
set "PLOTTERY_AGENT_DIR=%~dp0agent"
powershell -NoProfile -STA -Command "$ErrorActionPreference='Stop'; $jobPath=$env:PLOTTERY_SHEET_INPUT; if(-not $jobPath){Add-Type -AssemblyName System.Windows.Forms; $picker=New-Object System.Windows.Forms.OpenFileDialog; $picker.Filter='Plottery (*.plottery.json)|*.plottery.json'; $picker.InitialDirectory=Join-Path $env:USERPROFILE 'Downloads'; if($picker.ShowDialog() -ne 'OK'){exit 0}; $jobPath=$picker.FileName}; $agentExe=Join-Path $env:LOCALAPPDATA 'Plottery/bin/plottery-agent.exe'; if(Test-Path -LiteralPath $agentExe){& $agentExe sheet -port $env:PLOTTERY_SHEET_PORT $jobPath}else{& go -C $env:PLOTTERY_AGENT_DIR run . sheet -port $env:PLOTTERY_SHEET_PORT ([IO.Path]::GetFullPath($jobPath))}; exit $LASTEXITCODE"
set "PLOTTERY_SHEET_EXIT=%ERRORLEVEL%"
if not "%PLOTTERY_SHEET_EXIT%"=="0" pause
exit /b %PLOTTERY_SHEET_EXIT%
