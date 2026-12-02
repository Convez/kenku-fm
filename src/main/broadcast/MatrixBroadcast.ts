import { BrowserWindow, ipcMain } from "electron";
import { createHash, randomBytes } from "crypto";
import {
  AudioFrame,
  AudioSource,
  LocalAudioTrack,
  Room,
  TrackPublishOptions,
  TrackSource,
} from "@livekit/rtc-node";
import { AccessToken } from "livekit-server-sdk";

/**
 * Matrix / Element Call audio output.
 *
 * Element Web group calls are MatrixRTC sessions backed by a LiveKit SFU.
 * Kenku joins the call as a real MatrixRTC member:
 *
 *   1. join the Matrix room
 *   2. publish an `m.call.member` state event
 *   3. obtain a LiveKit token bound to that membership
 *   4. publish the mixed capture stream as a microphone track
 *
 * Step 2 matters: Element Call only renders (and only plays audio from) LiveKit
 * participants whose identity matches a MatrixRTC member. A bare LiveKit token
 * connects fine but stays silent.
 *
 * Three token modes:
 *  - "homeserver": MSC4195 native (`/_matrix/client/v1/rtc/livekit/get_token`).
 *    Tuwunel implements this; no extra daemon needed.
 *  - "jwtService": external lk-jwt-service via OpenID + legacy `/sfu/get`.
 *  - "livekit": mint a token locally from the SFU API key/secret.
 */

export type MatrixMode = "homeserver" | "jwtService" | "livekit";

export type MatrixConfig = {
  mode: MatrixMode;
  homeserverUrl: string;
  accessToken: string;
  /** lk-jwt-service base URL, e.g. https://matrix-rtc.example.com */
  jwtServiceUrl?: string;
  /** LiveKit websocket URL. Optional in homeserver mode (discovered). */
  livekitUrl?: string;
  livekitApiKey?: string;
  livekitApiSecret?: string;
  /** Optional explicit LiveKit room name, otherwise derived from the Matrix room */
  livekitRoom?: string;
  /** MatrixRTC slot id used when requesting a token */
  slotId?: string;
};

export type MatrixRoom = {
  id: string;
  name: string;
};

type MatrixSession = {
  matrixRoomId: string;
  livekitRoom: string;
  livekitUrl: string;
  membershipId: string;
  stateKey: string;
  deviceId: string;
  room: Room;
  source: AudioSource;
  track: LocalAudioTrack;
  refreshTimer?: ReturnType<typeof setInterval>;
};

const DEFAULT_SLOT_ID = "m.call#ROOM";
const SAMPLE_RATE = 48000;
const CHANNELS = 2;
/** 10ms at 48kHz, stereo, 16-bit */
const FRAME_BYTES = 480 * CHANNELS * 2;
/** Membership lifetime and refresh interval */
const MEMBERSHIP_TTL_MS = 2 * 60 * 60 * 1000;
const MEMBERSHIP_REFRESH_MS = 10 * 60 * 1000;

function trimUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Tuwunel and matrix-js-sdk normalise the unstable slot spelling before
 * hashing, so local derivation must do the same.
 */
function normalizeSlotId(slotId: string): string {
  return slotId === "m.call#ROOM" ? "m.call#room" : slotId;
}

/**
 * Deterministic LiveKit room alias used by MatrixRTC:
 * base64(sha256(JSON.stringify([matrixRoomId, slotId]))) without padding.
 * Standard base64 (not base64url) to match lk-jwt-service and Tuwunel.
 */
export function livekitRoomAlias(
  matrixRoomId: string,
  slotId: string = DEFAULT_SLOT_ID,
): string {
  return createHash("sha256")
    .update(JSON.stringify([matrixRoomId, normalizeSlotId(slotId)]))
    .digest("base64")
    .replace(/=+$/, "");
}

/** State key used for the room-wide m.call member event. */
export function memberStateKey(
  userId: string,
  deviceId: string,
  application = "m.call",
): string {
  return `_${userId}_${deviceId}_${application}`;
}

export class MatrixBroadcast {
  window: BrowserWindow;
  config?: MatrixConfig;
  userId?: string;
  deviceId = `KENKU${randomBytes(3).toString("hex").toUpperCase()}`;
  sessions: Map<string, MatrixSession> = new Map();
  _format = { sampleRate: SAMPLE_RATE, channels: CHANNELS };
  _pcmBuffer: Buffer = Buffer.alloc(0);
  _frameChain: Promise<void> = Promise.resolve();
  _pendingFrames = 0;

  constructor(window: BrowserWindow) {
    this.window = window;
    ipcMain.on("MATRIX_CONNECT", this._handleConnect);
    ipcMain.on("MATRIX_DISCONNECT", this._handleDisconnect);
    ipcMain.on("MATRIX_JOIN_ROOM", this._handleJoinRoom);
    ipcMain.on("MATRIX_LEAVE_ROOM", this._handleLeaveRoom);
  }

  destroy() {
    ipcMain.off("MATRIX_CONNECT", this._handleConnect);
    ipcMain.off("MATRIX_DISCONNECT", this._handleDisconnect);
    ipcMain.off("MATRIX_JOIN_ROOM", this._handleJoinRoom);
    ipcMain.off("MATRIX_LEAVE_ROOM", this._handleLeaveRoom);
    for (const roomId of [...this.sessions.keys()]) {
      this._disconnectSession(roomId);
    }
  }

  /** Called when the capture pipeline starts, with the real PCM format. */
  start(format?: { sampleRate: number; channels: number }) {
    if (format) {
      this._format = format;
    }
    this._pcmBuffer = Buffer.alloc(0);
  }

  stop() {
    this._pcmBuffer = Buffer.alloc(0);
  }

  /**
   * Feed raw interleaved s16le PCM from the capture manager. Frames are
   * trimmed to 10ms and pushed to every joined LiveKit room.
   */
  pushPcm(data: Buffer) {
    if (this.sessions.size === 0) {
      return;
    }
    this._pcmBuffer = Buffer.concat([this._pcmBuffer, data]);
    while (this._pcmBuffer.length >= FRAME_BYTES) {
      const chunk = this._pcmBuffer.subarray(0, FRAME_BYTES);
      this._pcmBuffer = this._pcmBuffer.subarray(FRAME_BYTES);
      this._pushFrame(chunk);
    }
  }

  _pushFrame(chunk: Buffer) {
    // Drop frames instead of building an unbounded queue if the SFU is slow.
    if (this._pendingFrames > 50) {
      return;
    }
    const samples = new Int16Array(FRAME_BYTES / 2);
    Buffer.from(samples.buffer).set(chunk);
    const frame = new AudioFrame(
      samples,
      this._format.sampleRate,
      this._format.channels,
      samples.length / this._format.channels,
    );
    this._pendingFrames += 1;
    this._frameChain = this._frameChain
      .then(async () => {
        for (const session of this.sessions.values()) {
          await session.source.captureFrame(frame);
        }
      })
      .catch((err) => {
        console.error("Matrix audio frame error", err);
      })
      .finally(() => {
        this._pendingFrames -= 1;
      });
  }

  _handleConnect = async (
    event: Electron.IpcMainEvent,
    config: MatrixConfig,
  ) => {
    try {
      this.config = { ...config, homeserverUrl: trimUrl(config.homeserverUrl) };
      let rooms: MatrixRoom[] = [];
      try {
        rooms = await this._listRooms();
      } catch (err: any) {
        // Room listing is optional; keep the connection usable and surface the
        // problem without blocking publishing.
        console.warn("Matrix room listing failed", err);
        event.reply(
          "ERROR",
          `Matrix room list unavailable: ${err.message ?? String(err)}`,
        );
      }
      event.reply("MATRIX_READY", { userId: this.userId, rooms });
      event.reply("MATRIX_ROOMS", rooms);
    } catch (err: any) {
      event.reply("MATRIX_DISCONNECTED");
      event.reply("ERROR", `Error connecting to Matrix: ${err.message}`);
    }
  };

  _handleDisconnect = async (event: Electron.IpcMainEvent) => {
    for (const roomId of [...this.sessions.keys()]) {
      await this._disconnectSession(roomId);
    }
    this.config = undefined;
    this.userId = undefined;
    event.reply("MATRIX_DISCONNECTED");
    event.reply("MATRIX_ROOMS", []);
  };

  _handleJoinRoom = async (
    event: Electron.IpcMainEvent,
    matrixRoomId: string,
  ) => {
    try {
      if (!this.config) {
        throw new Error("Matrix is not connected");
      }
      if (!this.userId) {
        throw new Error("Matrix user is unknown");
      }
      if (this.sessions.has(matrixRoomId)) {
        event.reply("MATRIX_ROOM_JOINED", matrixRoomId);
        return;
      }

      await this._ensureJoined(matrixRoomId);

      const slotId = this.config.slotId || DEFAULT_SLOT_ID;
      const livekitRoom =
        this.config.livekitRoom ||
        livekitRoomAlias(matrixRoomId, slotId);
      const membershipId = `${this.userId}:${this.deviceId}`;
      const stateKey = memberStateKey(this.userId, this.deviceId);

      // Resolve the SFU first: its URL goes into the membership event.
      const target = await this._resolveLiveKitTarget(matrixRoomId, slotId);

      // Publish membership before connecting: Element Call will not attach
      // media to a participant that has no member event.
      await this._publishMembership(
        matrixRoomId,
        stateKey,
        target.url,
        slotId,
      );

      const room = new Room();
      await room.connect(target.url, target.token, {
        autoSubscribe: false,
        dynacast: false,
      });
      const source = new AudioSource(SAMPLE_RATE, CHANNELS);
      const track = LocalAudioTrack.createAudioTrack("kenku-fm", source);
      if (!room.localParticipant) {
        throw new Error("LiveKit room has no local participant");
      }
      await room.localParticipant.publishTrack(
        track,
        new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }),
      );

      const session: MatrixSession = {
        matrixRoomId,
        livekitRoom,
        livekitUrl: target.url,
        membershipId,
        stateKey,
        deviceId: this.deviceId,
        room,
        source,
        track,
      };
      session.refreshTimer = setInterval(() => {
        this._publishMembership(
          matrixRoomId,
          stateKey,
          target.url,
          slotId,
        ).catch((err) => console.warn("Membership refresh failed", err));
      }, MEMBERSHIP_REFRESH_MS);

      this.sessions.set(matrixRoomId, session);
      event.reply("MATRIX_ROOM_JOINED", matrixRoomId);
      event.reply("MESSAGE", `Joined ${matrixRoomId}`);
      room.on("disconnected", () => {
        this.sessions.delete(matrixRoomId);
        this.window.webContents.send("MATRIX_ROOM_LEFT", matrixRoomId);
      });
    } catch (err: any) {
      event.reply("MATRIX_ROOM_LEFT", matrixRoomId);
      event.reply(
        "ERROR",
        `Error joining Matrix call: ${err.message ?? String(err)}`,
      );
    }
  };

  _handleLeaveRoom = async (
    event: Electron.IpcMainEvent,
    matrixRoomId: string,
  ) => {
    await this._disconnectSession(matrixRoomId);
    event.reply("MATRIX_ROOM_LEFT", matrixRoomId);
  };

  async _disconnectSession(matrixRoomId: string) {
    const session = this.sessions.get(matrixRoomId);
    if (!session) {
      return;
    }
    this.sessions.delete(matrixRoomId);
    if (session.refreshTimer) {
      clearInterval(session.refreshTimer);
    }
    // Leave the membership immediately so Element does not show a ghost.
    try {
      await this._sendMembership(session.matrixRoomId, session.stateKey, {
        application: "m.call",
        call_id: "",
        scope: "m.room",
        device_id: session.deviceId,
        membershipID: session.membershipId,
        expires: 0,
        "m.call.intent": "audio",
        focus_active: { type: "livekit", focus_selection: "multi_sfu" },
      });
    } catch (err) {
      console.warn("Could not clear MatrixRTC membership", err);
    }
    try {
      await session.room.disconnect();
    } catch (err) {
      console.error("Error disconnecting Matrix room", err);
    }
  }

  async _ensureJoined(roomId: string): Promise<void> {
    try {
      await this._matrixFetch(
        `/_matrix/client/v3/join/${encodeURIComponent(roomId)}`,
        { method: "POST", body: "{}" },
      );
    } catch (err: any) {
      // Already joined is fine.
      if (!String(err.message).includes("M_FORBIDDEN")) {
        throw err;
      }
    }
  }

  async _publishMembership(
    roomId: string,
    stateKey: string,
    livekitUrl: string,
    slotId: string,
  ): Promise<void> {
    if (!this.userId) {
      throw new Error("Matrix user is unknown");
    }
    const membershipId = `${this.userId}:${this.deviceId}`;
    await this._sendMembership(roomId, stateKey, {
      application: "m.call",
      call_id: "",
      scope: "m.room",
      device_id: this.deviceId,
      membershipID: membershipId,
      expires: Date.now() + MEMBERSHIP_TTL_MS,
      "m.call.intent": "audio",
      capabilities: ["m.call.audio"],
      focus_active: { type: "livekit", focus_selection: "multi_sfu" },
      foci_preferred: [{ type: "livekit", url: livekitUrl }],
      // Record the slot for clients that read it from the membership.
      "org.matrix.msc4143.rtc_slot": slotId,
    });
  }

  async _sendMembership(
    roomId: string,
    stateKey: string,
    content: Record<string, unknown>,
  ): Promise<void> {
    const url = `/_matrix/client/v3/rooms/${encodeURIComponent(
      roomId,
    )}/state/m.call.member/${encodeURIComponent(stateKey)}`;
    await this._matrixFetch(url, {
      method: "PUT",
      body: JSON.stringify(content),
    });
  }

  _authHeaders(): Record<string, string> {
    if (!this.config?.accessToken) {
      throw new Error("Missing Matrix access token");
    }
    return { Authorization: `Bearer ${this.config.accessToken}` };
  }

  async _matrixFetch(path: string, init?: RequestInit): Promise<any> {
    if (!this.config?.homeserverUrl) {
      throw new Error("Missing homeserver URL");
    }
    const res = await fetch(`${this.config.homeserverUrl}${path}`, {
      ...init,
      headers: {
        ...this._authHeaders(),
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`${res.status} ${res.statusText}: ${body.slice(0, 300)}`);
    }
    return res.json();
  }

  async _listRooms(): Promise<MatrixRoom[]> {
    const whoami = await this._matrixFetch("/_matrix/client/v3/account/whoami");
    this.userId = whoami.user_id;
    const joined = await this._matrixFetch("/_matrix/client/v3/joined_rooms");
    const roomIds: string[] = joined.joined_rooms ?? [];
    return Promise.all(
      roomIds.map(async (id) => ({ id, name: await this._roomName(id) })),
    );
  }

  async _roomName(roomId: string): Promise<string> {
    const encoded = encodeURIComponent(roomId);
    try {
      const name = await this._matrixFetch(
        `/_matrix/client/v3/rooms/${encoded}/state/m.room.name`,
      );
      if (name?.name) {
        return name.name;
      }
    } catch {
      // fall through
    }
    try {
      const alias = await this._matrixFetch(
        `/_matrix/client/v3/rooms/${encoded}/state/m.room.canonical_alias`,
      );
      if (alias?.alias) {
        return alias.alias;
      }
    } catch {
      // fall through
    }
    return roomId;
  }

  /**
   * Discover the LiveKit focus URL advertised by the homeserver.
   * Tuwunel serves the stable MSC4143 endpoint; fall back to the unstable one.
   */
  async _discoverLiveKitUrl(): Promise<string | undefined> {
    if (this.config?.livekitUrl) {
      return trimUrl(this.config.livekitUrl);
    }
    const paths = [
      "/_matrix/client/v1/rtc/transports",
      "/_matrix/client/unstable/org.matrix.msc4143/rtc/transports",
    ];
    for (const path of paths) {
      try {
        const data = await this._matrixFetch(path);
        const transports = data.transports ?? data.rtc_transports ?? [];
        const livekit = transports.find(
          (t: any) => t.type === "livekit" || t.type === "m.livekit",
        );
        if (livekit?.url) {
          return trimUrl(livekit.url);
        }
      } catch {
        // try next path
      }
    }
    return undefined;
  }

  async _resolveLiveKitTarget(
    matrixRoomId: string,
    slotId: string,
  ): Promise<{ url: string; token: string; roomName: string }> {
    if (!this.config) {
      throw new Error("Matrix is not connected");
    }
    const roomName =
      this.config.livekitRoom ||
      livekitRoomAlias(matrixRoomId, slotId);

    if (this.config.mode === "livekit") {
      const { livekitApiKey, livekitApiSecret } = this.config;
      const livekitUrl = await this._discoverLiveKitUrl();
      if (!livekitUrl || !livekitApiKey || !livekitApiSecret) {
        throw new Error(
          "Direct LiveKit mode needs a URL, API key and API secret",
        );
      }
      const token = await this._mintLiveKitToken(
        livekitApiKey,
        livekitApiSecret,
        roomName,
      );
      return { url: livekitUrl, token, roomName };
    }

    if (this.config.mode === "homeserver") {
      const livekitUrl = await this._discoverLiveKitUrl();
      if (!livekitUrl) {
        throw new Error(
          "Homeserver did not advertise a LiveKit transport (/rtc/transports)",
        );
      }
      const body = {
        url: livekitUrl,
        room_id: matrixRoomId,
        slot_id: slotId,
        member_id: `${this.userId}:${this.deviceId}`,
      };
      const paths = [
        "/_matrix/client/v1/rtc/livekit/get_token",
        "/_matrix/client/unstable/io.element.msc4195/rtc/livekit/get_token",
      ];
      let lastError: unknown;
      for (const path of paths) {
        try {
          const data = await this._matrixFetch(path, {
            method: "POST",
            body: JSON.stringify(body),
          });
          if (!data.jwt) {
            throw new Error("Homeserver returned no jwt");
          }
          return { url: livekitUrl, token: data.jwt, roomName };
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error
        ? lastError
        : new Error("Could not obtain a LiveKit token from the homeserver");
    }

    // External lk-jwt-service, legacy /sfu/get with an OpenID token.
    const jwtServiceUrl = this.config.jwtServiceUrl;
    if (!jwtServiceUrl) {
      throw new Error("Missing JWT service URL");
    }
    const openId = await this._matrixFetch(
      `/_matrix/client/v3/user/${encodeURIComponent(
        this.userId as string,
      )}/openid/request_token`,
      { method: "POST", body: "{}" },
    );
    const res = await fetch(`${trimUrl(jwtServiceUrl)}/sfu/get`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room: matrixRoomId,
        openid_token: openId,
        device_id: this.deviceId,
      }),
    });
    if (!res.ok) {
      throw new Error(
        `JWT service error ${res.status}: ${(await res.text()).slice(0, 200)}`,
      );
    }
    const data = await res.json();
    if (!data.url || !data.jwt) {
      throw new Error("JWT service returned no url/jwt");
    }
    return { url: data.url, token: data.jwt, roomName };
  }

  /**
   * The identity must match the value Element Call derives for the membership
   * (`<userId>:<deviceId>`), otherwise the participant is filtered out.
   */
  async _mintLiveKitToken(
    apiKey: string,
    apiSecret: string,
    roomName: string,
  ): Promise<string> {
    const at = new AccessToken(apiKey, apiSecret, {
      identity: `${this.userId}:${this.deviceId}`,
      name: "Kenku FM",
      ttl: "6h",
    });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
    });
    return await at.toJwt();
  }
}
