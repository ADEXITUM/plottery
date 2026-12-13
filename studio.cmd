@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\node-v24.14.0-win-x64;%PATH%"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS and run this command again.
  exit /b 1
)
if /i "%~1"=="install" (
  call npm ci --no-audit --no-fund
  exit /b
)
if not exist "node_modules\vite\package.json" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 exit /b 1
)
if "%~1"=="" call :buildAgent
if /i "%~1"=="dev" call :buildAgent
if /i "%~1"=="preview" call :buildAgent
if "%~1"=="" (
  call npm run dev
) else (
  call npm run "%~1"
)
exit /b %errorlevel%

:buildAgent
set "plotteryGo=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin\go.exe"
if not exist "%plotteryGo%" exit /b 0
if not exist "%LOCALAPPDATA%\Plottery\bin" mkdir "%LOCALAPPDATA%\Plottery\bin"
"%plotteryGo%" -C "%~dp0agent" build -o "%LOCALAPPDATA%\Plottery\bin\plottery-agent.exe" .
exit /b %errorlevel%
