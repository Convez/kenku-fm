const path = require("path");
const fs = require("fs");

// Electron Packager's prune step (galactus) skips ESM packages such as
// @livekit/rtc-node and therefore drops its whole dependency subtree. Copy the
// production closure back after pruning.
function copyDependencyTree(name, fromRoot, toRoot, seen = new Set()) {
  if (seen.has(name)) return;
  seen.add(name);
  const src = path.join(fromRoot, name);
  if (!fs.existsSync(src)) return;
  const dest = path.join(toRoot, name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, dereference: false });
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8"));
  } catch {
    return;
  }
  for (const dep of [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.optionalDependencies || {}),
  ]) {
    copyDependencyTree(dep, fromRoot, toRoot, seen);
  }
}

function copyLivekitDependencies(buildPath) {
  const fromRoot = path.join(__dirname, "node_modules");
  const toRoot = path.join(buildPath, "node_modules");
  const seen = new Set();
  for (const name of ["@livekit/rtc-node", "livekit-server-sdk"]) {
    copyDependencyTree(name, fromRoot, toRoot, seen);
  }
}

// The app builds against the Castlabs fork of Electron (Widevine support).
// That fork publishes binaries under castlabs/electron-releases, but Electron
// Forge defaults to electron/electron, which 404s for the +wvcus version.
function electronDownloads() {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, "node_modules", "electron", "package.json"),
        "utf8"
      )
    );
    if (!pkg.version.includes("+")) {
      return undefined;
    }
    return {
      mirrorOptions: {
        mirror:
          "https://github.com/castlabs/electron-releases/releases/download/",
        customDir: `v${pkg.version}`,
      },
    };
  } catch {
    return undefined;
  }
}

const config = {
  packagerConfig: {
    executableName: "kenku-fm",
    out: "./out",
    icon: "./src/assets/icon",
    appBundleId: "com.kenku.fm",
    download: electronDownloads(),
    afterPrune: [
      (buildPath, electronVersion, platform, arch, callback) => {
        try {
          copyLivekitDependencies(buildPath);
          callback();
        } catch (err) {
          callback(err);
        }
      },
    ],
    asar: {
      // LiveKit ships a native N-API addon that cannot be loaded from asar.
      unpack: "**/*.node",
    },
  },
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        name: "kenku_fm",
        setupIcon: path.join(__dirname, "src", "assets", "setup.ico"),
        loadingGif: path.join(__dirname, "src", "assets", "loading.gif"),
      },
    },
    {
      name: "@electron-forge/maker-deb",
      config: {
        name: "kenku_fm",
        productName: "Kenku FM",
        homepage: "https://kenku.fm",
        icon: path.join(__dirname, "src", "assets", "icons", "256x256.png"),
      },
    },
    {
      name: "@electron-forge/maker-zip",
      platforms: ["linux", "darwin"],
    },
    {
      name: "@electron-forge/maker-rpm",
      config: {
        name: "kenku_fm",
        productName: "Kenku FM",
        homepage: "https://kenku.fm",
        icon: path.join(__dirname, "src", "assets", "icons", "256x256.png"),
      },
    },
  ],
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: {
          owner: "owlbear-rodeo",
          name: "kenku-fm",
        },
        prerelease: false,
        draft: false,
      },
    },
  ],
  plugins: [
    {
      name: "@electron-forge/plugin-webpack",
      config: {
        mainConfig: "./webpack.main.config.js",
        renderer: {
          config: "./webpack.renderer.config.js",
          entryPoints: [
            {
              html: "./src/index.html",
              js: "./src/renderer.ts",
              name: "main_window",
              preload: {
                js: "./src/preload.ts",
              },
            },
            {
              html: "./src/player/index.html",
              js: "./src/player/renderer.ts",
              name: "player_window",
              preload: {
                js: "./src/player/preload.ts",
              },
            },
            {
              html: "./src/audioCapture/index.html",
              js: "./src/audioCapture/renderer.ts",
              name: "audio_capture_window",
              preload: {
                js: "./src/audioCapture/preload.ts",
              },
            },
            {
              html: "./src/jitsi/index.html",
              js: "./src/jitsi/renderer.ts",
              name: "jitsi_window",
              preload: {
                js: "./src/jitsi/preload.ts",
              },
            },
          ],
        },
        devContentSecurityPolicy: "",
      },
    },
    {
      name: "@timfish/forge-externals-plugin",
      config: {
        externals: [
          "opusscript",
          "prism-media",
          "@snazzah/davey",
          "zlib-sync",
        ],
        includeDeps: true,
      },
    },
  ],
};

module.exports = config;
