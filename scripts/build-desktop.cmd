@echo off
setlocal
cd /d "%~dp0.."
where go.exe >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin;%PATH%"
if /i "%~1"=="dev" goto development
if /i "%~1"=="test" goto tests
if /i "%~1"=="test-desktop" goto desktopTests
powershell.exe -NoProfile -Command "if (Get-Process -Name Plottery -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq (Join-Path (Get-Location) 'build\Plottery.exe') }) { exit 1 }"
if errorlevel 1 (
  echo Close build\Plottery.exe before rebuilding.
  exit /b 1
)
call scripts\studio.cmd build
if errorlevel 1 exit /b 1
go -C apps\go run ./cmd/studio-assets
if errorlevel 1 exit /b 1
if not exist build mkdir build
go -C apps\go build -trimpath -tags "desktop,production" -ldflags="-H windowsgui -s -w" -o "..\..\build\Plottery.exe" ./cmd/plottery
if errorlevel 1 exit /b 1
echo %CD%\build\Plottery.exe
exit /b 0

:development
where node.exe >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\node-v24.14.0-win-x64;%PATH%"
if not exist "apps\vue\node_modules\vite\package.json" (
  call scripts\studio.cmd install
  if errorlevel 1 exit /b 1
)
cd /d apps\vue || exit /b 1
node dev\desktop-dev.mjs
exit /b %errorlevel%

:tests
go -C apps\go test ./...
exit /b %errorlevel%

:desktopTests
if not exist "apps\go\cmd\plottery\studio.zip" (
  call "%~f0"
  if errorlevel 1 exit /b 1
)
go -C apps\go test -count=1 -tags "desktop,production" ./...
exit /b %errorlevel%
