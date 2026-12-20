#!/bin/bash
# Installs the latest Calculus SR into /Applications (macOS).
# curl doesn't quarantine files, so Gatekeeper won't block the unsigned app.
set -euo pipefail
ARCH=$(uname -m); [ "$ARCH" = "arm64" ] || ARCH=x64
URL="https://github.com/limonfort/calc-sr/releases/latest/download/Calculus-SR-mac-$ARCH.zip"
DEST=/Applications
[ -w "$DEST" ] || DEST="$HOME/Applications"
mkdir -p "$DEST"
TMP=$(mktemp -d)
echo "Downloading Calculus SR ($ARCH)…"
curl -fL --progress-bar "$URL" -o "$TMP/app.zip"
ditto -x -k "$TMP/app.zip" "$TMP"
osascript -e 'quit app "Calculus SR"' 2>/dev/null || true
rm -rf "$DEST/Calculus SR.app"
ditto "$TMP/Calculus SR.app" "$DEST/Calculus SR.app"
xattr -cr "$DEST/Calculus SR.app" 2>/dev/null || true
rm -rf "$TMP"
echo "Installed to $DEST/Calculus SR.app"
open "$DEST/Calculus SR.app"
