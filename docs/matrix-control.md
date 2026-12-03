# Matrix chat control

Kenku FM has no built-in chat commands. It exposes a local REST API
(**Settings → Remote**, `127.0.0.1:3333`) and `scripts/matrix-control-bot.js`
bridges one Matrix room to it.

The bot is a single dependency-free Node script (Node 18+ `fetch`). It uses
long-polling `/sync`, so no inbound ports or webhooks are needed.

## Requirements

- Kenku running with **Remote** enabled (Settings → Remote → Enable)
- An **unencrypted** Matrix room (the script does not implement E2EE)
- A Matrix access token for the bot account
- The bot account joined to the room

## Run

```bash
MATRIX_HOMESERVER=https://matrix.example.com \
MATRIX_ACCESS_TOKEN='syt_...' \
MATRIX_ROOM_ID='!radio:example.com' \
node scripts/matrix-control-bot.js
```

Optional:

| Variable | Default | Meaning |
| --- | --- | --- |
| `KENKU_URL` | `http://127.0.0.1:3333` | Kenku remote API |
| `COMMAND_PREFIX` | `!kenku` | Command prefix |
| `ALLOWED_SENDERS` | anyone in the room | Comma-separated Matrix user IDs |

Set `ALLOWED_SENDERS` if the room has more than you and the bot — Kenku's API
has no authentication.

## Commands

```
!kenku help
!kenku status
!kenku playlists
!kenku play <playlist-id>
!kenku pause | resume | next | prev
!kenku volume 0-100
!kenku mute on|off
!kenku shuffle on|off
!kenku repeat off|track|playlist
!kenku seek <seconds>
!kenku soundboards
!kenku sfx <sound-id>
!kenku stopsfx <sound-id>
```

Playlist and sound IDs are shown by `playlists` / `soundboards`.

## Run as a user service

`~/.config/kenku-matrix-bot.env` (mode `0600`):

```bash
MATRIX_HOMESERVER=https://matrix.example.com
MATRIX_ACCESS_TOKEN=syt_...
MATRIX_ROOM_ID=!radio:example.com
KENKU_URL=http://127.0.0.1:3333
ALLOWED_SENDERS=@you:example.com
```

`~/.config/systemd/user/kenku-matrix-bot.service`:

```ini
[Unit]
Description=Kenku FM Matrix control bot
After=network-online.target

[Service]
EnvironmentFile=%h/.config/kenku-matrix-bot.env
ExecStart=/usr/bin/node %h/workspace/code/kenku-fm/scripts/matrix-control-bot.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now kenku-matrix-bot
journalctl --user -u kenku-matrix-bot -f
```

The bot must be able to reach Kenku's remote API. If Kenku runs as a different
user or in a container, bind the remote API accordingly and firewall it; do not
expose it to the internet.

## Related

- [Matrix / Element audio output](./matrix.md)
- [Nix dev shell](./nix.md)
