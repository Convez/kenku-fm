#!/usr/bin/env bash
# Install a packaged Kenku FM build (Linux) system-wide.
#
# Usage:
#   ./scripts/install-linux.sh [path-to-packaged-app]
#
# Default source is ../out/Kenku FM-linux-x64.
# Override the destination with DEST=/somewhere ./scripts/install-linux.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="${1:-$HERE/../out/Kenku FM-linux-x64}"
DEST="${DEST:-/opt/kenku-fm}"
BIN="/usr/local/bin/kenku-fm"

if [ ! -x "$SRC/kenku-fm" ]; then
  echo "Packaged build not found at: $SRC" >&2
  echo "Build it first:" >&2
  echo "  nix develop -c npx electron-forge package --platform=linux --arch=x64" >&2
  exit 1
fi

echo "Installing from: $SRC"
echo "Destination:     $DEST"

sudo install -d "$DEST"
sudo cp -a "$SRC/." "$DEST/"
sudo ln -sf "$DEST/kenku-fm" "$BIN"

# Optional icon, if the source tree still has it.
ICON="$HERE/../src/assets/icons/256x256.png"
if [ -f "$ICON" ]; then
  sudo install -d /usr/share/icons/hicolor/256x256/apps
  sudo install -m 644 "$ICON" /usr/share/icons/hicolor/256x256/apps/kenku-fm.png
fi

sudo tee /usr/share/applications/kenku-fm.desktop >/dev/null <<EOF
[Desktop Entry]
Type=Application
Name=Kenku FM
Comment=Share tabletop audio into Discord, Matrix and Jitsi
Exec=$BIN %U
Icon=kenku-fm
Terminal=false
Categories=AudioVideo;Audio;
EOF

echo
echo "Installed. Launch with: kenku-fm"
echo "Headless:  xvfb-run -a kenku-fm --no-sandbox --disable-gpu"
echo "Settings:  ~/.config/Kenku FM/"
