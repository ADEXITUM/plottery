@echo off
setlocal
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
set "trial_exit=%errorlevel%"
if not "%trial_exit%"=="0" pause
exit /b %trial_exit%
