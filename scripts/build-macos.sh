#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ]; then
  echo "Для нативной сборки Plottery.app нужен macOS с Command Line Tools." >&2
  exit 1
fi
xcrun --show-sdk-path >/dev/null
npm --prefix apps/vue ci
npm --prefix apps/vue run build
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
(cd apps/vue/dist && /usr/bin/zip -qr "$stage/studio.zip" index.html assets excalidraw)
cp "$stage/studio.zip" apps/go/studio.zip
app="$stage/Plottery.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources" build
go -C apps/go test -count=1 -tags 'desktop,production,plottery_desktop' ./...
go -C apps/go build -trimpath -tags 'desktop,production,plottery_desktop' -o "$app/MacOS/Plottery" .
cp apps/go/turn-page.wav "$app/Resources/"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Plottery</string>
  <key>CFBundleIdentifier</key><string>app.plottery.studio</string>
  <key>CFBundleName</key><string>Plottery</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Info.plist"
codesign --force --sign - "$stage/Plottery.app"
ditto "$stage/Plottery.app" build/Plottery.app
codesign --verify --strict build/Plottery.app
echo "Локальная сборка для этого Mac готова: build/Plottery.app"
