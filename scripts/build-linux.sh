#!/usr/bin/env bash
# Build a Linux package for Kenku FM. Safe to run on a headless server:
# `electron-forge package` does not launch Electron, so no X display is needed.
#
# Output: out/Kenku FM-linux-x64/
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Building Kenku FM (linux/x64) in $(pwd)"

if command -v nix >/dev/null 2>&1; then
  echo "Using the Nix dev shell (Node 22)."
  exec nix develop -c bash -c \
    "npx electron-forge package --platform=linux --arch=x64"
fi

# No Nix: the build needs Node 22. Node 24/26 makes Forge exit silently during
# packaging, so fail early with a clear message instead.
node -e '
const major = Number(process.versions.node.split(".")[0]);
if (major !== 22) {
  console.error(
    "Node 22 is required (found " + process.version + ").\n" +
    "Use `nix develop` or install Node 22, then rerun."
  );
  process.exit(1);
}
'

exec npx electron-forge package --platform=linux --arch=x64
