# Jitsi output

Kenku can join a Jitsi conference as an audio-only participant, in addition to
(or instead of) Discord and MatrixRTC/LiveKit.

This is a separate media stack from the Matrix output: Jitsi uses its own XMPP
signalling and WebRTC transport.

## How it works

- A hidden Electron renderer loads `lib-jitsi-meet` from the Jitsi deployment
  itself (`https://<domain>/libs/lib-jitsi-meet.min.js`), so the client version
  always matches the server.
- The mixed PCM stream is forwarded from the capture pipeline over IPC.
- The renderer queues PCM into a WebAudio graph and exposes it as a
  `MediaStream` through a `getUserMedia` override.
- lib-jitsi-meet publishes that stream as the participant's microphone.

No camera track is published. The participant appears as audio-only.

## Setup

1. Start the call in Element (or open the Jitsi room in a browser).
2. Copy the room URL — for example `https://meet.jit.si/MyRoom`.
   For an Element widget, open the call and copy the URL from the Jitsi tab.
3. In Kenku: **Settings → Jitsi**
   - Jitsi room URL: the URL above
   - Display name: defaults to `Kenku FM`
   - JWT: only if your deployment requires token auth
4. Click **Join Jitsi**. Status goes `connecting → joining → joined`.
5. Kenku's audio is published whenever playback is running.

The bot account is anonymous (`JitsiConnection(null, jwt, ...)`).

## Requirements and caveats

- **The deployment must serve `lib-jitsi-meet.min.js`** at
  `/libs/lib-jitsi-meet.min.js`. Standard Jitsi Meet does; hardened deployments
  may block it.
- **E2EE must be off.** Jitsi's end-to-end encryption requires key exchange the
  bot does not implement. Leave it disabled in the call settings.
- **Waiting for moderator.** On deployments where the room is created by the
  first moderator, Kenku joining first may wait. Start the call in Element
  first, then join from Kenku.
- **JWT rooms** need the token in Settings. Anonymous joins are rejected with
  "connection failed" otherwise.
- The participant has no camera and no screen share.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `Could not load .../libs/lib-jitsi-meet.min.js` | Deployment blocks the file or the URL is wrong |
| `Connection failed` | Wrong domain, JWT missing/invalid, or XMPP websocket blocked |
| `Conference failed` | Room requires auth, or the room name is wrong |
| Joined but silent | E2EE enabled, or playback not running in Kenku |
| Stuck at `joining` | Waiting for a moderator; start the call in Element first |

## Code map

- `src/jitsi/renderer.ts` — lib-jitsi-meet join, PCM → WebAudio → MediaStream
- `src/jitsi/preload.ts` — config/PCM bridge
- `src/main/broadcast/JitsiBroadcast.ts` — hidden window and IPC
- `src/renderer/features/settings/Settings.tsx` — Jitsi settings UI

## Related

- [Matrix / Element audio output](./matrix.md)
- [Matrix chat control](./matrix-control.md)
