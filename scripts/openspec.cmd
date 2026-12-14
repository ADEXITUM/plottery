@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
where npm.cmd >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\node-v24.14.0-win-x64;%PATH%"
set "OPENSPEC_TELEMETRY=0"
set "DO_NOT_TRACK=1"
call npm.cmd exec --yes --prefer-offline --ignore-scripts --package=@fission-ai/openspec@2.4.1 -- openspec %*
exit /b %errorlevel%
