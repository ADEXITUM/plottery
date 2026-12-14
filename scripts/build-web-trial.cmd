@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
where node >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\node-v24.14.0-win-x64;%PATH%"
where go >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin;%PATH%"
node scripts\build-web-trial.mjs
exit /b %errorlevel%
