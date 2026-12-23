@echo off
setlocal
cd /d "%~dp0..\apps\vue" || exit /b 1
where go.exe >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin;%PATH%"
if /i "%~1"=="test-go" (
  go -C ..\go test ./...
  if errorlevel 1 exit /b 1
  go -C ..\go vet ./...
  if errorlevel 1 exit /b 1
  go -C ..\server test ./...
  if errorlevel 1 exit /b 1
  go -C ..\server vet ./...
  exit /b
)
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
if /i "%~1"=="pilot" (
  if not exist "..\..\build\pilot\archive\sw.js" (
    call npm run build:pilot
    if errorlevel 1 exit /b 1
  )
  call npm run pilot
  exit /b
)
if /i "%~1"=="web" (
  if not exist "dist\sw.js" (
    call npm run build
    if errorlevel 1 exit /b 1
  )
  call npm run preview -- --port 4317 --strictPort
  exit /b
)
if "%~1"=="" (
  call npm start
) else (
  call npm run "%~1"
)
exit /b %errorlevel%
