#!/usr/bin/env bash
set -euo pipefail

# Compila KAPAH.app para macOS ARM64 (Apple Silicon M1 Pro) e intenta binario universal (arm64 + x86_64).
# Debe ejecutarse en macOS con Xcode Command Line Tools instalados.

if [ "$(uname -s)" != "Darwin" ]; then
  echo "ERROR: La compilación nativa de KAPAH.app requiere macOS (Darwin)."
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MAC_DIR="$ROOT_DIR/macos-app"
OUT_DIR="$ROOT_DIR/dist-macos"
APP_BUNDLE="$OUT_DIR/KAPAH.app"

rm -rf "$OUT_DIR"
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources"

cd "$MAC_DIR"
echo "==> Ejecutando pruebas XCTest macOS..."
swift test

echo "==> Compilando binario ARM64 (Apple Silicon)..."
swift build -c release --arch arm64
ARM64_BIN="$(swift build -c release --arch arm64 --show-bin-path)/KAPAH"

if [ ! -f "$ARM64_BIN" ]; then
  echo "ERROR: No se generó el binario ARM64 en $ARM64_BIN"
  exit 1
fi

echo "==> Intentando compilar binario x86_64 para empaquetado universal..."
if swift build -c release --arch x86_64; then
  X86_BIN="$(swift build -c release --arch x86_64 --show-bin-path)/KAPAH"
  lipo -create "$ARM64_BIN" "$X86_BIN" -output "$APP_BUNDLE/Contents/MacOS/KAPAH"
  echo "==> Binario universal (arm64 + x86_64) creado."
else
  cp "$ARM64_BIN" "$APP_BUNDLE/Contents/MacOS/KAPAH"
  echo "==> Empaquetado en arquitectura ARM64 nativa."
fi

chmod +x "$APP_BUNDLE/Contents/MacOS/KAPAH"
cp "$MAC_DIR/Bundle/Info.plist" "$APP_BUNDLE/Contents/Info.plist"

echo "==> Firmando ad-hoc KAPAH.app..."
codesign --force --deep --sign - --entitlements "$MAC_DIR/Bundle/KAPAH.entitlements" "$APP_BUNDLE"
codesign --verify --deep --strict "$APP_BUNDLE"
file "$APP_BUNDLE/Contents/MacOS/KAPAH"

echo "==> Comprimiendo KAPAH-macOS-ARM64.app.zip..."
ditto -c -k --keepParent "$APP_BUNDLE" "$OUT_DIR/KAPAH-macOS-ARM64.app.zip"
ls -lh "$OUT_DIR/KAPAH-macOS-ARM64.app.zip"
