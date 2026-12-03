# Run Kenku FM headless (systemd)

Kenku is an Electron app, so "headless" means Xvfb plus a systemd service.

## Prerequisites

```bash
sudo apt install xvfb
# Electron runtime libraries, Debian/Ubuntu 24.04+ (t64 variants):
sudo apt install libgtk-3-0t64 libnss3 libnspr4 libasound2t64 libcups2t64 \
  libgbm1 libdrm2 libxkbcommon0 libxss1 libxtst6 libxdamage1 libxcomposite1 \
  libxrandr2 libxfixes3 libxext6 libx11-xcb1 libxcb1 libxi6 \
  libatk-bridge2.0-0t64 libatspi2.0-0t64 libsecret-1-0 libnotify4 libuuid1
```

On Ubuntu 22.04 / Debian 12 drop the `t64` suffixes (`libgtk-3-0`,
`libasound2`, `libcups2`, `libatk-bridge2.0-0`, `libatspi2.0-0`).

Check what is still missing at any time:

```bash
ldd "/opt/kenku-fm/kenku-fm" | grep "not found"
```

`libXdamage.so.1` comes from `libxdamage1`, `libXcomposite.so.1` from
`libxcomposite1`, and so on.

## Install

```bash
# 1. install the app bundle
./scripts/install-linux.sh

# 2. install the headless wrapper
sudo install -m 755 scripts/kenku-fm-headless /usr/local/bin/kenku-fm-headless

# 3. install the user service
mkdir -p ~/.config/systemd/user
cp scripts/kenku-fm.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now kenku-fm

# 4. start at boot without an interactive login
loginctl enable-linger "$USER"
```

Check it:

```bash
systemctl --user status kenku-fm
journalctl --user -u kenku-fm -f
```

## First run

The UI still exists (inside Xvfb). Configure it once through VNC / X forwarding:

1. `Settings → Matrix` — connect
2. `Settings → Jitsi` — join if needed
3. `Settings → Remote` — Start Remote (for the chat bot)

Settings persist in `~/.config/Kenku FM/`.

## Reconnects

The service restarts the app, and the app restores sessions when the matching
toggles are enabled:

- **Settings → Matrix → Connect and rejoin rooms on launch** — connects with the
  saved settings and rejoins the Matrix rooms that were selected as outputs.
- **Settings → Jitsi → Join on launch** — rejoins the configured Jitsi room.

Both are off by default. Matrix connection failures at boot are retried every
15 seconds (up to 10 times); an explicit Disconnect in the UI is respected.

Selected outputs are persisted, so the Matrix room choice survives restarts.
Discord already reconnects from the saved token.

## Updating

```bash
systemctl --user stop kenku-fm
# rebuild, then:
./scripts/install-linux.sh
systemctl --user start kenku-fm
```

## Uninstall

```bash
systemctl --user disable --now kenku-fm
rm ~/.config/systemd/user/kenku-fm.service
sudo rm -rf /opt/kenku-fm /usr/local/bin/kenku-fm /usr/local/bin/kenku-fm-headless
rm /usr/share/applications/kenku-fm.desktop
```
