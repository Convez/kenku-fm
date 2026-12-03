# Run Kenku FM headless (systemd)

Kenku is an Electron app, so "headless" means Xvfb plus a systemd service.

## Prerequisites

```bash
sudo apt install xvfb
# Electron runtime libraries, e.g. Debian/Ubuntu:
sudo apt install libgtk-3-0t64 libnss3 libasound2t64 libcups2t64 \
  libgbm1 libxss1 libxtst6 libatk-bridge2.0-0t64 libdrm2 libxkbcommon0
```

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

## Important: reconnects

The service restarts the app, but **Matrix and Jitsi connections are not
restored automatically on launch** — only the Discord token reconnects on its
own. After a reboot you need to open the UI once and press Connect / Join again.

If this matters for an unattended deployment, the next step is a
"connect on launch" toggle in Settings. That is not implemented yet.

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
