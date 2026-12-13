@echo off
setlocal
cd /d "%~dp0"
where go.exe >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin;%PATH%"
if /i "%~1"=="dev" goto development
if /i "%~1"=="test" goto tests
if /i "%~1"=="test-desktop" goto desktopTests
call studio.cmd build
if errorlevel 1 exit /b 1
pushd dist
tar.exe -a -cf "..\agent\studio.zip" index.html assets excalidraw
if errorlevel 1 exit /b 1
popd
if not exist build mkdir build
go -C agent run ./cmd/app-icon
if errorlevel 1 exit /b 1
go -C agent build -trimpath -tags "desktop,production,plottery_desktop" -ldflags="-H windowsgui -s -w" -o "..\build\Plottery.exe" .
if errorlevel 1 exit /b 1
echo %CD%\build\Plottery.exe
exit /b 0

:development
where node.exe >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\node-v24.14.0-win-x64;%PATH%"
if not exist "agent\studio.zip" (
  call "%~f0"
  if errorlevel 1 exit /b 1
)
if not exist "node_modules\vite\package.json" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 exit /b 1
)
go -C agent build -tags "dev,desktop,plottery_desktop" -o "Plottery-dev.exe" .
if errorlevel 1 exit /b 1
node dev\desktop-dev.mjs
exit /b %errorlevel%

:tests
go -C agent test ./...
exit /b %errorlevel%

:desktopTests
if not exist "agent\studio.zip" (
  call "%~f0"
  if errorlevel 1 exit /b 1
)
go -C agent test -count=1 -tags "desktop,production,plottery_desktop" ./...
exit /b %errorlevel%
