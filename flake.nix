{
  description = "Kenku FM — Electron dev shell (Node 22 + Electron runtime libs)";

  inputs = {
    # Pinned to the nixpkgs revision used when this shell was written.
    # electron there is 45.x, NOT the 37.x this app pins (castlabs 37.6.0+wvcus),
    # so ELECTRON_OVERRIDE_DIST_PATH is intentionally not wired up. See docs/nix.md.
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

      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      # Toolchain shared by default and ci shells.
      # Node 22 because Electron 37 bundles Node 22; a newer system Node breaks
      # native deps (zlib-sync, @livekit/rtc-node, @snazzah/davey) via ABI mismatch.
      commonInputs = pkgs:
        [
          pkgs.nodejs_22
          pkgs.yarn # 1.22.x
          pkgs.python3 # node-gyp
          pkgs.gnumake
          pkgs.gcc # provides gcc, g++ and c++ wrappers
          pkgs.pkg-config
          pkgs.git
        ]
        ++ pkgs.lib.optionals pkgs.stdenv.isLinux [
          # Headless smoke tests
          pkgs.xvfb-run
          pkgs.xvfb
        ];

      # Shared libraries the Electron binary dlopen()s at runtime.
      electronLibs = pkgs:
        pkgs.lib.optionals pkgs.stdenv.isLinux (with pkgs; [
          xorg.libX11
          xorg.libxkbfile
          libsecret
          glib
          nss
          nspr
          cups
          alsa-lib
          dbus
          expat
          libdrm
          mesa
          libgbm
          xorg.libxcb
          xorg.libXcomposite
          xorg.libXdamage
          xorg.libXext
          xorg.libXfixes
          xorg.libXrandr
          xorg.libXtst
          at-spi2-atk
          at-spi2-core
          cairo
          pango
          gdk-pixbuf
        ]);

      mkShell = pkgs: extraEnv: pkgs.mkShell ({
        buildInputs = commonInputs pkgs ++ electronLibs pkgs;

        # mkShell does not export this itself; Electron needs it to dlopen the
        # X11/GBM/NSS libraries above when launched outside a desktop session.
        LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath (electronLibs pkgs);

        shellHook = ''
          echo "kenku-fm dev shell"
          echo "  node $(node --version)  yarn $(yarn --version)"
          if [ "$(uname -s)" = Linux ]; then
            echo "  electron runtime libs: on LD_LIBRARY_PATH (nixpkgs electron ${pkgs.electron.version})"
            echo "  headless: xvfb-run -a yarn start -- --no-sandbox"
          fi
          echo "  note: electron itself is NOT overridden; 'yarn start' downloads the castlabs 37.6.0+wvcus build"
        '';
      } // extraEnv);

    in
    {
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
