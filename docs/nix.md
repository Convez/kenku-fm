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
xvfb-run -a "./out/Kenku FM-linux-x64/kenku-fm" --no-sandbox
```

`--no-sandbox` is needed in containers; drop it on a normal desktop. Add
`--disable-gpu` on a headless host without OpenGL (`libGL.so.1`); Electron logs
EGL errors otherwise but still runs.

Runtime libraries are **not** injected by this shell. The Castlabs Electron
binary is linked against the host glibc, and exporting nix-store libraries via
`LD_LIBRARY_PATH` mixes glibc versions (`GLIBC_2.44 not found`). Install the
Electron system libraries on the host (GTK3, NSS, ALSA, CUPS, X11, GBM, at-spi)
— for Debian/Ubuntu something like `libgtk-3-0 libnss3 libasound2t64 libcups2t64
libgbm1 libxss1 libxtst6` — or run the app in a container. On NixOS use
`programs.nix-ld` or `steam-run`.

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
