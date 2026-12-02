const path = require("path");
const fs = require("fs");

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
