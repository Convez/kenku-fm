# Matrix / Element audio output

This fork adds a Matrix output alongside the existing Discord output. Kenku can
publish its mixed audio into an **Element Web group call** (MatrixRTC / LiveKit)
instead of, or in addition to, a Discord voice channel.

## How it works

Element Web group calls are MatrixRTC sessions backed by a **LiveKit SFU**. Kenku
joins as a real MatrixRTC participant, not just as a raw SFU client:

1. join the Matrix room
2. publish an `m.call.member` state event
3. obtain a LiveKit token bound to that membership
4. connect to LiveKit and publish the capture stream as a microphone track

Step 2 is the part that is easy to miss. Element Call only renders — and only
plays audio from — LiveKit participants whose identity matches a MatrixRTC
member. A bare LiveKit token connects fine but stays silent.

The same path works for **voice and video calls**: Element Call uses one
room-wide MatrixRTC slot (`m.call#ROOM`) for both, and Kenku publishes an
audio-only microphone track. It joins a video call as a participant without a
camera.

The LiveKit room name is derived from the Matrix room and slot:

```
livekit_room = base64(sha256(JSON.stringify([matrixRoomId, slotId]))).replace(/=+$/, "")
slotId       = "m.call#ROOM"     // room-wide call slot
```

Standard base64 (not base64url), matching lk-jwt-service and Tuwunel.
Tuwunel normalises `m.call#ROOM` to `m.call#room` before hashing; Kenku does the
same.

Audio path:

```
browser views / local files / external inputs
        │  Web Audio mix (48 kHz, stereo, s16le, 20 ms frames)
        ▼
AudioCaptureManagerMain ──► Opus encoder ──► Discord
        └────────────────► raw PCM ──────► MatrixBroadcast ──► LiveKit
```

## Token modes

### 1. Homeserver (MSC4195) — recommended for Tuwunel

Tuwunel implements MSC4195 natively: it advertises `rtc_foci`, mints LiveKit
tokens and creates the LiveKit room. No lk-jwt-service and no appservice needed.

Kenku uses:
- `GET /_matrix/client/v1/rtc/transports` (falls back to the unstable MSC4143 path)
- `POST /_matrix/client/v1/rtc/livekit/get_token` (falls back to the unstable MSC4195 path)

### 2. JWT service (`/sfu/get`)

An external [lk-jwt-service](https://github.com/element-hq/lk-jwt-service) with
the legacy `OpenID → /sfu/get` flow. Useful when the homeserver does not
implement MSC4195. Kenku still publishes the membership event.

### 3. Direct LiveKit

Kenku mints its own token from the LiveKit API key/secret. The identity is set
to `<userId>:<deviceId>` so Element Call matches it to the membership. This
needs access to the SFU credentials, which usually means you self-host LiveKit.

## Encryption (important)

Element Call uses **per-participant E2EE when the Matrix room has
`m.room.encryption`**. Kenku does not implement the Matrix key-transport
handshake, so it cannot publish into an encrypted room.

**Use a dedicated unencrypted room for audio** (for example `#kenku-radio`).
Audio is still encrypted in transit to the SFU, just not end-to-end.

Implementing per-participant E2EE (`FrameCryptor` + Matrix key transport) is out
of scope for this version.

## Setup

1. Create or pick a Matrix user for the bot. A dedicated account is cleaner.
2. Make sure the bot is joined to the voice room (Kenku will try to join it).
3. Open **Settings → Matrix**.
4. Audio transport: **Homeserver (MSC4195)**.
5. Enter the homeserver URL and an access token.
   Element Web: *Settings → Help & About → Access Token* (advanced section).
6. Leave LiveKit URL empty to use the one advertised by the homeserver, or set
   it explicitly if discovery fails.
7. Connect.
8. Open the **Output** list. Joined Matrix rooms appear under "Matrix".
9. Start the call in Element Web, then select the room in Kenku.

Kenku creates the LiveKit room if it does not exist yet, so it can start the
call by itself; humans can join afterwards.

## Verifying

- In Element Web, Kenku appears as a participant named **Kenku FM**.
- Check the membership event:
  `GET /_matrix/client/v3/rooms/{roomId}/state/m.call.member/{stateKey}`
  where `stateKey = _<userId>_<deviceId>_m.call`.
- If audio is silent but the participant is listed, check that the room has no
  `m.room.encryption` state event.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `Matrix is not connected` | Press Connect in Settings first |
| `No token is issued for that url` | `livekitUrl` does not exactly match `[global.livekit].url` in Tuwunel |
| `403 Access to this room is not permitted` | Bot is not joined, or room ACL blocks publishing |
| Participant connects but is invisible | `m.call.member` was not written (state event rejected) |
| Visible but silent | Room is encrypted; use an unencrypted room |
| No Matrix rooms listed | Access token expired or lacks `joined_rooms` scope |
| `401` from LiveKit | API key/secret mismatch (direct mode only) |

## Code map

- `src/main/broadcast/MatrixBroadcast.ts` — membership, token acquisition, LiveKit publishing
- `src/main/managers/AudioCaptureManagerMain.ts` — emits raw PCM alongside the Opus stream
- `src/main/managers/PlaybackManager.ts` — fans the capture out to Discord and Matrix
- `src/renderer/features/settings/Settings.tsx` — Matrix configuration UI
- `src/renderer/features/output/OutputListItems.tsx` — Matrix rooms in the output picker
