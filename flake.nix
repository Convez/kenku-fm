{
  description = "Kenku FM — Electron dev shell (Node 22 toolchain)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/2786a2a72088ecf32aea5b3ec52099e6a7cff78f";
  };

  outputs = { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];

      forAllSystems = f:
        nixpkgs.lib.genAttrs systems
          (system: f nixpkgs.legacyPackages.${system});

      # Node 22 because Electron 37 bundles Node 22; a newer system Node breaks
      # native deps (zlib-sync, @livekit/rtc-node, @snazzah/davey) via ABI
      # mismatch. gcc provides gcc, g++ and c++.
      commonInputs = pkgs:
        [
          pkgs.nodejs_22
          pkgs.yarn # 1.22.x
          pkgs.python3 # node-gyp
          pkgs.gnumake
          pkgs.gcc
          pkgs.pkg-config
          pkgs.git
        ]
        ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
          pkgs.xvfb-run
          pkgs.xvfb
        ];

      mkShell = pkgs: extraEnv: pkgs.mkShell ({
        buildInputs = commonInputs pkgs;

        # Runtime note: the Castlabs Electron binary is linked against the host
        # glibc. Exporting nix-store libraries through LD_LIBRARY_PATH mixes
        # glibc versions and breaks loading (e.g. GLIBC_2.44 not found), so the
        # shell intentionally does not do that. On a non-NixOS server install
        # the Electron system libraries (GTK3, NSS, ALSA, CUPS, X11, GBM) or run
        # the app in a container. On NixOS use programs.nix-ld or steam-run.
        shellHook = ''
          echo "kenku-fm dev shell"
          echo "  node $(node --version)  yarn $(yarn --version)"
          if [ ! -f node_modules/@electron-forge/cli/package.json ] || \
             [ "$(node -p 'require("./node_modules/@electron-forge/cli/package.json").version.split(".")[0]' 2>/dev/null || echo 0)" -lt 7 ]; then
            echo "  warning: node_modules missing or Electron Forge <7 — stale checkout? run 'yarn install --frozen-lockfile'"
          fi
          if [ "$(uname -s)" = Linux ]; then
            echo "  headless: xvfb-run -a yarn start -- --no-sandbox"
          fi
          echo "  note: electron is not overridden; 'yarn start' uses the castlabs 37.6.0+wvcus build"
        '';
      } // extraEnv);

      # `nix run .#build`: same script as scripts/build-linux.sh, with the
      # Node 22 toolchain on PATH. It runs from the current directory on
      # purpose (not from the store copy) so node_modules and out/ stay in the
      # checkout and `yarn install` can write there.
      mkBuildApp = pkgs: pkgs.writeShellApplication {
        name = "kenku-fm-build";
        runtimeInputs = commonInputs pkgs;
        text = ''
          if [ ! -f scripts/build-linux.sh ]; then
            echo "error: run 'nix run .#build' from the kenku-fm checkout root" >&2
            exit 1
          fi
          export KENKU_BUILD_NO_NIX=1
          exec ./scripts/build-linux.sh
        '';
      };

    in
    {
      packages = forAllSystems (pkgs: {
        default = mkBuildApp pkgs;
        build = mkBuildApp pkgs;
      });

      apps = forAllSystems (pkgs: {
        build = {
          type = "app";
          program = "${mkBuildApp pkgs}/bin/kenku-fm-build";
        };
        default = {
          type = "app";
          program = "${mkBuildApp pkgs}/bin/kenku-fm-build";
        };
      });

      devShells = forAllSystems (pkgs: {
        default = mkShell pkgs { };

        # Non-interactive variant for CI: same toolchain, CI-friendly env.
        ci = mkShell pkgs {
          CI = "1";
          ELECTRON_ENABLE_LOGGING = "1";
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixpkgs-fmt);
    };
}
