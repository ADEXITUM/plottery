@echo off
setlocal
cd /d "%~dp0"
where go.exe >nul 2>nul
if errorlevel 1 set "PATH=%LOCALAPPDATA%\Plottery\toolchain\go1.27.4\go\bin;%PATH%"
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
