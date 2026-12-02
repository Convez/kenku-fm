# Nix dev shell

Reproducible toolchain for building and running Kenku FM: Node 22 (Electron 37
bundles Node 22), yarn 1.22, node-gyp prerequisites, and the Linux shared
libraries Electron `dlopen()`s at startup.

## Quick start

```bash
nix develop          # or: direnv allow  (with nix-direnv installed)
yarn install --ignore-scripts
yarn start
```

`devShells.ci` is the same shell with `CI=1` and `ELECTRON_ENABLE_LOGGING=1`,
for non-interactive use: `nix develop .#ci -c yarn lint`.

## `--ignore-scripts`

`yarn install --ignore-scripts` skips every lifecycle script. That is what you
want here:

- `electron` in `package.json` points at the castlabs fork
  (`37.6.0+wvcus`); its postinstall downloads a ~100 MB binary. Skipping keeps
  the install fast and keeps `node_modules/electron/dist` empty until you
  actually launch.
- Native modules (`zlib-sync`, `@livekit/rtc-node`, `@snazzah/davey`) then have
  no prebuilt binary and no build step. If a run fails with `Cannot find module
  '.../build/Release/*.node'`, rebuild them explicitly:

  ```bash
  npx electron-rebuild -f -w zlib-sync,@livekit/rtc-node,@snazzah/davey
  ```

  Electron Forge also rebuilds native modules on `yarn start`, so a plain
  `yarn install` (scripts enabled) works too — it just downloads Electron.

## Headless / server use

There is no display on a server, so run under Xvfb:

```bash
xvfb-run -a yarn start -- --no-sandbox
```

`--no-sandbox` is needed because the Nix store paths and the Chromium sandbox
do not mix well in containers; drop it on a normal desktop. The shell exports
`LD_LIBRARY_PATH` with libX11, libxkbcommon, NSS, GBM/mesa, ALSA, CUPS,
at-spi and friends, which is what Electron needs before it can open a window.

The app still needs a working audio device for Discord/Matrix output; headless
runs are for smoke tests (window loads, no missing-library crash), not for
producing audio.

## Electron version caveat

The pinned nixpkgs has **electron 45.3.4**, while this app pins
**37.6.0+wvcus** (castlabs, Widevine). Because the major versions differ, the
shell deliberately does **not** set `ELECTRON_OVERRIDE_DIST_PATH` to the
nixpkgs Electron — doing so would run the app on the wrong Electron/Node ABI and
silently break native modules and Widevine. `yarn start` therefore uses the
castlabs build from `node_modules`, downloading it on first launch.

`ELECTRON_SKIP_BINARY_DOWNLOAD` is likewise not set: it would leave
`node_modules/electron` unusable for `yarn start`.

If a future nixpkgs ships Electron 37.x, add to `mkShell`:

```nix
ELECTRON_OVERRIDE_DIST_PATH = "${pkgs.electron}/lib/electron";
```

## Related

- [Matrix / Element audio output](./matrix.md)
