#!/usr/bin/env bash
# Build a Linux package for Kenku FM. Safe to run on a headless server:
# `electron-forge package` does not launch Electron, so no X display is needed.
#
# Usage: ./scripts/build-linux.sh     auto-enters `nix develop` when Nix is available
#        nix run .#build             same, via the flake app (run from the checkout)
# Output: out/Kenku FM-linux-x64/
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

# Commits that bumped the tree to Electron Forge 7. If git is behind these, the
# checkout still has the Forge 6 dependency tree and Forge 6 fails with
# "You must depend on electron-prebuilt-compile in your devDependencies".
expected_commits="23eb545 33fb1c0 8d796c6 1275a0e"

die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

# Use the pinned toolchain (Node 22) unless we are already inside it, or the
# caller (nix run .#build) already put the toolchain on PATH.
if [ -z "${IN_NIX_SHELL:-}" ] && [ -z "${KENKU_BUILD_NO_NIX:-}" ] && command -v nix >/dev/null 2>&1; then
  echo "Entering the Nix dev shell (Node 22) ..."
  exec nix develop "$repo_root" -c bash "$repo_root/scripts/build-linux.sh" "$@"
fi

# Node 24+ makes Forge exit silently during packaging; fail early and clearly.
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$node_major" != "22" ]; then
  die "Node 22 is required (found $(node --version 2>/dev/null || echo 'no node')).
       Use \`nix develop\` (or \`nix run .#build\`), or install Node 22, then rerun."
fi

# 1. Make sure node_modules matches package.json / yarn.lock.
stale_integrity=0
if [ ! -f node_modules/.yarn-integrity ]; then
  stale_integrity=1
elif [ package.json -nt node_modules/.yarn-integrity ] || [ yarn.lock -nt node_modules/.yarn-integrity ]; then
  stale_integrity=1
fi
if [ "$stale_integrity" -eq 1 ]; then
  echo "node_modules is missing or older than package.json/yarn.lock -> yarn install --frozen-lockfile"
  yarn install --frozen-lockfile
fi

# 2. Preflight: the Forge CLI must exist and be v7+. Forge 6 is a stale
#    checkout and produces a confusing error instead of a build.
stale_checkout() {
  cat >&2 <<EOF
error: stale or incomplete checkout — $1

  Electron Forge 6 looks for the removed "electron-prebuilt-compile" plugin and
  fails with: You must depend on "electron-prebuilt-compile" in your devDependencies.
  This tree needs Electron Forge 7 (@electron-forge/cli >= 7).

  Expected commits (Forge 7 upgrade): $expected_commits
  Fix: check \`git log --oneline -3\`; if you are behind, fetch/checkout
       feature/matrix-output (HEAD 1275a0e), then run:
       yarn install --frozen-lockfile
EOF
  exit 1
}

forge_pkg="node_modules/@electron-forge/cli/package.json"
[ -f "$forge_pkg" ] || stale_checkout "$forge_pkg does not exist"
forge_major="$(node -p 'Number(require("./node_modules/@electron-forge/cli/package.json").version.split(".")[0])' 2>/dev/null || echo 0)"
if ! [ "$forge_major" -ge 7 ] 2>/dev/null; then
  stale_checkout "@electron-forge/cli is v${forge_major} (need >= 7)"
fi

# 3. Preflight: electron must be the castlabs fork (version like 37.6.0+wvcus).
#    Without a "+" the binary is the stock build, i.e. Widevine is missing.
electron_ok() {
  node -e '
    try {
      const v = require("./node_modules/electron/package.json").version;
      process.exit(v.includes("+") ? 0 : 1);
    } catch {
      process.exit(1);
    }
  '
}
if ! electron_ok; then
  if [ -f node_modules/electron/install.js ]; then
    echo "electron (castlabs fork) not installed -> running node node_modules/electron/install.js"
    node node_modules/electron/install.js
  fi
fi
if ! electron_ok; then
  die "electron (castlabs 37.6.0+wvcus) is missing or not the castlabs fork.
       Fix: yarn install --frozen-lockfile
       (the pinned dependency must resolve to a version containing '+wvcus')."
fi

echo "Building Kenku FM (linux/x64) in $repo_root"
exec npx electron-forge package --platform=linux --arch=x64
