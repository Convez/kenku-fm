#!/usr/bin/env node
/**
 * Matrix control bot for Kenku FM.
 *
 * Listens for commands in one Matrix room and drives the Kenku remote REST API
 * (Settings -> Remote, default http://127.0.0.1:3333).
 *
 * Requirements:
 *   - Kenku FM running with the remote enabled
 *   - an unencrypted Matrix room (this bot does not implement E2EE)
 *   - a Matrix access token for the bot account
 *
 * Usage:
 *   MATRIX_HOMESERVER=https://matrix.example.com \
 *   MATRIX_ACCESS_TOKEN=... \
 *   MATRIX_ROOM_ID='!abc:example.com' \
 *   node scripts/matrix-control-bot.js
 *
 * Optional:
 *   KENKU_URL=http://127.0.0.1:3333
 *   COMMAND_PREFIX=!kenku
 *   ALLOWED_SENDERS='@me:example.com,@dm:example.com'  (default: anyone in the room)
 *   BOT_NAME=kenku
 */

const HOMESERVER = (process.env.MATRIX_HOMESERVER || "").replace(/\/+$/, "");
const TOKEN = process.env.MATRIX_ACCESS_TOKEN || "";
const ROOM_ID = process.env.MATRIX_ROOM_ID || "";
const KENKU_URL = (process.env.KENKU_URL || "http://127.0.0.1:3333").replace(
  /\/+$/,
  "",
);
const PREFIX = process.env.COMMAND_PREFIX || "!kenku";
const ALLOWED = (process.env.ALLOWED_SENDERS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

if (!HOMESERVER || !TOKEN || !ROOM_ID) {
  console.error(
    "Missing config. Set MATRIX_HOMESERVER, MATRIX_ACCESS_TOKEN and MATRIX_ROOM_ID.",
  );
  process.exit(1);
}

const auth = { Authorization: `Bearer ${TOKEN}` };

async function matrix(method, path, body) {
  const res = await fetch(`${HOMESERVER}${path}`, {
    method,
    headers: {
      ...auth,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function kenku(method, path, body) {
  const res = await fetch(`${KENKU_URL}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Kenku ${method} ${path} -> ${res.status} ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

let txn = 0;
let BOT_USER_ID = "";
async function say(text) {
  const id = `${Date.now()}-${txn++}`;
  const path = `/_matrix/client/v3/rooms/${encodeURIComponent(
    ROOM_ID,
  )}/send/m.room.message/${id}`;
  await matrix("PUT", path, { msgtype: "m.text", body: text });
}

function fmtTime(seconds) {
  if (!Number.isFinite(seconds)) return "?";
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function statusText() {
  const p = await kenku("GET", "/v1/playlist/playback");
  const parts = [p.playing ? "playing" : "paused"];
  if (p.playlist) parts.push(`playlist: ${p.playlist.title}`);
  if (p.track) {
    parts.push(
      `track: ${p.track.title} (${fmtTime(p.track.progress)}/${fmtTime(
        p.track.duration,
      )})`,
    );
  }
  parts.push(`volume ${Math.round(p.volume * 100)}%`);
  if (p.muted) parts.push("muted");
  if (p.shuffle) parts.push("shuffle");
  if (p.repeat !== "off") parts.push(`repeat ${p.repeat}`);
  return parts.join(" · ");
}

const HELP = [
  `${PREFIX} status`,
  `${PREFIX} playlists`,
  `${PREFIX} play <playlist-id>`,
  `${PREFIX} pause | resume | next | prev`,
  `${PREFIX} volume <0-100>`,
  `${PREFIX} mute on|off`,
  `${PREFIX} shuffle on|off`,
  `${PREFIX} repeat off|track|playlist`,
  `${PREFIX} seek <seconds>`,
  `${PREFIX} soundboards`,
  `${PREFIX} sfx <sound-id>`,
  `${PREFIX} stopsfx <sound-id>`,
].join("\n");

function parseBool(value) {
  if (value === "on" || value === "1" || value === "true") return true;
  if (value === "off" || value === "0" || value === "false") return false;
  return undefined;
}

async function handleCommand(body) {
  const args = body.slice(PREFIX.length).trim().split(/\s+/);
  const cmd = (args.shift() || "help").toLowerCase();

  switch (cmd) {
    case "help":
      return HELP;

    case "status":
      return statusText();

    case "playlists": {
      const data = await kenku("GET", "/v1/playlist");
      if (!data.playlists.length) return "No playlists.";
      return data.playlists
        .map((p) => `${p.id} — ${p.title} (${p.tracks.length} tracks)`)
        .join("\n");
    }

    case "play": {
      const id = args[0];
      if (!id) return `Usage: ${PREFIX} play <playlist-id>`;
      await kenku("PUT", "/v1/playlist/play", { id });
      return `Playing playlist ${id}.`;
    }

    case "pause":
      await kenku("PUT", "/v1/playlist/playback/pause", {});
      return "Paused.";

    case "resume":
      await kenku("PUT", "/v1/playlist/playback/play", {});
      return "Resumed.";

    case "next":
      await kenku("POST", "/v1/playlist/playback/next", {});
      return "Next track.";

    case "prev":
    case "previous":
      await kenku("POST", "/v1/playlist/playback/previous", {});
      return "Previous track.";

    case "volume": {
      const value = Number(args[0]);
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        return `Usage: ${PREFIX} volume <0-100>`;
      }
      await kenku("PUT", "/v1/playlist/playback/volume", {
        volume: value / 100,
      });
      return `Volume ${value}%.`;
    }

    case "mute": {
      const state = parseBool(args[0]);
      if (state === undefined) return `Usage: ${PREFIX} mute on|off`;
      await kenku("PUT", "/v1/playlist/playback/mute", { mute: state });
      return state ? "Muted." : "Unmuted.";
    }

    case "shuffle": {
      const state = parseBool(args[0]);
      if (state === undefined) return `Usage: ${PREFIX} shuffle on|off`;
      await kenku("PUT", "/v1/playlist/playback/shuffle", { shuffle: state });
      return state ? "Shuffle on." : "Shuffle off.";
    }

    case "repeat": {
      const mode = args[0];
      if (!["off", "track", "playlist"].includes(mode)) {
        return `Usage: ${PREFIX} repeat off|track|playlist`;
      }
      await kenku("PUT", "/v1/playlist/playback/repeat", { repeat: mode });
      return `Repeat ${mode}.`;
    }

    case "seek": {
      const to = Number(args[0]);
      if (!Number.isFinite(to) || to < 0) {
        return `Usage: ${PREFIX} seek <seconds>`;
      }
      await kenku("PUT", "/v1/playlist/playback/seek", { to });
      return `Seeked to ${fmtTime(to)}.`;
    }

    case "soundboards": {
      const data = await kenku("GET", "/v1/soundboard");
      if (!data.soundboards.length) return "No soundboards.";
      return data.soundboards
        .map((s) => `${s.id} — ${s.title} (${s.sounds.length} sounds)`)
        .join("\n");
    }

    case "sfx": {
      const id = args[0];
      if (!id) return `Usage: ${PREFIX} sfx <sound-id>`;
      await kenku("PUT", "/v1/soundboard/play", { id });
      return `Playing sound ${id}.`;
    }

    case "stopsfx": {
      const id = args[0];
      if (!id) return `Usage: ${PREFIX} stopsfx <sound-id>`;
      await kenku("PUT", "/v1/soundboard/stop", { id });
      return `Stopped sound ${id}.`;
    }

    default:
      return `Unknown command. Try ${PREFIX} help`;
  }
}

async function onMessage(event) {
  if (event.type !== "m.room.message") return;
  if (event.room_id !== ROOM_ID) return;
  if (event.sender === BOT_USER_ID) return;
  const body = event.content?.body;
  if (typeof body !== "string" || !body.startsWith(PREFIX)) return;
  if (ALLOWED.length && !ALLOWED.includes(event.sender)) return;

  console.log(`[${event.event_id}] ${event.sender}: ${body}`);
  try {
    const reply = await handleCommand(body);
    if (reply) await say(reply);
  } catch (err) {
    console.error(err);
    await say(`Error: ${err.message}`);
  }
}

async function main() {
  console.log(`Control bot listening in ${ROOM_ID}`);
  console.log(`Kenku API: ${KENKU_URL} | prefix: ${PREFIX}`);

  const me = await matrix("GET", "/_matrix/client/v3/account/whoami");
  BOT_USER_ID = me.user_id;
  console.log(`Bot user: ${BOT_USER_ID}`);

  // Prime the sync token so old messages are not replayed.
  let since;
  try {
    const first = await matrix(
      "GET",
      "/_matrix/client/v3/sync?timeout=0&filter=%7B%22room%22%3A%7B%22timeline%22%3A%7B%22limit%22%3A1%7D%7D%7D",
    );
    since = first.next_batch;
  } catch (err) {
    console.error("Initial sync failed:", err.message);
    process.exit(1);
  }

  for (;;) {
    try {
      const url =
        `/_matrix/client/v3/sync?since=${encodeURIComponent(since)}` +
        "&timeout=30000&filter=%7B%22room%22%3A%7B%22timeline%22%3A%7B%22limit%22%3A50%7D%7D%7D";
      const res = await matrix("GET", url);
      since = res.next_batch;
      const events = res.rooms?.join?.[ROOM_ID]?.timeline?.events || [];
      for (const event of events) {
        await onMessage(event);
      }
    } catch (err) {
      console.error("Sync error:", err.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

main();
