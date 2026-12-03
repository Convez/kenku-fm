import { BrowserWindow, ipcMain } from "electron";

declare const JITSI_WINDOW_WEBPACK_ENTRY: string;
declare const JITSI_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

export type JitsiConfig = {
  /** Full Jitsi room URL, e.g. https://meet.jit.si/MyRoom */
  url: string;
  /** Optional JWT for deployments that require one */
  jwt?: string;
  displayName?: string;
};

type ParsedJitsiUrl = {
  baseUrl: string;
  domain: string;
  room: string;
};

function parseJitsiUrl(input: string): ParsedJitsiUrl {
  const raw = input.trim();
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const url = new URL(withScheme);
  const room = decodeURIComponent(
    url.pathname.replace(/^\/+/, "").split("/")[0],
  );
  if (!url.hostname || !room) {
    throw new Error(
      "Jitsi URL must include a room, e.g. https://meet.jit.si/MyRoom",
    );
  }
  return {
    baseUrl: `${url.protocol}//${url.host}`,
    domain: url.hostname,
    room,
  };
}

/**
 * Jitsi output.
 *
 * A hidden renderer runs lib-jitsi-meet and joins the conference. The mixed
 * PCM stream is forwarded over IPC and published as the participant's
 * microphone. Independent from the MatrixRTC/LiveKit path: Jitsi uses its own
 * XMPP signalling and media transport.
 */
export class JitsiBroadcast {
  window: BrowserWindow;
  renderer?: BrowserWindow;
  active = false;
  config?: JitsiConfig;

  constructor(window: BrowserWindow) {
    this.window = window;
    ipcMain.on("JITSI_CONNECT", this._handleConnect);
    ipcMain.on("JITSI_DISCONNECT", this._handleDisconnect);
    ipcMain.on("JITSI_RENDERER_STATUS", this._handleStatus);
    ipcMain.on("JITSI_RENDERER_ERROR", this._handleError);
  }

  destroy() {
    ipcMain.off("JITSI_CONNECT", this._handleConnect);
    ipcMain.off("JITSI_DISCONNECT", this._handleDisconnect);
    ipcMain.off("JITSI_RENDERER_STATUS", this._handleStatus);
    ipcMain.off("JITSI_RENDERER_ERROR", this._handleError);
    this._closeRenderer();
  }

  /** Called when the capture pipeline starts; nothing to reset. */
  start() {
    // no-op: the renderer owns the audio graph and resets on join
  }

  stop() {
    // Keep the call alive when playback stops; the participant stays muted by
    // absence of PCM. Disconnect explicitly with JITSI_DISCONNECT.
  }

  pushPcm(data: Buffer) {
    if (!this.active || !this.renderer || this.renderer.isDestroyed()) {
      return;
    }
    this.renderer.webContents.send("JITSI_PCM", data);
  }

  _handleConnect = async (
    event: Electron.IpcMainEvent,
    config: JitsiConfig,
  ) => {
    try {
      const parsed = parseJitsiUrl(config.url);
      this.config = config;
      this.active = true;
      event.reply("JITSI_STATUS", "connecting");
      this._ensureRenderer();
      const sendConfig = () => {
        this.renderer?.webContents.send("JITSI_CONFIG", {
          baseUrl: parsed.baseUrl,
          domain: parsed.domain,
          room: parsed.room,
          jwt: config.jwt || undefined,
          displayName: config.displayName || "Kenku FM",
        });
      };
      if (this.renderer?.webContents.isLoading()) {
        this.renderer.webContents.once("did-finish-load", sendConfig);
      } else {
        sendConfig();
      }
    } catch (err: any) {
      this.active = false;
      event.reply("JITSI_STATUS", "disconnected");
      this.window.webContents.send("ERROR", err.message);
    }
  };

  _handleDisconnect = (event: Electron.IpcMainEvent) => {
    this.active = false;
    this.renderer?.webContents.send("JITSI_STOP");
    event.reply("JITSI_STATUS", "disconnected");
  };

  _handleStatus = (_: Electron.IpcMainEvent, status: string) => {
    this.active = status !== "disconnected";
    this.window.webContents.send("JITSI_STATUS", status);
  };

  _handleError = (_: Electron.IpcMainEvent, message: string) => {
    this.window.webContents.send("ERROR", message);
    this.window.webContents.send("JITSI_STATUS", "error");
  };

  _ensureRenderer() {
    if (this.renderer && !this.renderer.isDestroyed()) {
      return;
    }
    this.renderer = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: JITSI_WINDOW_PRELOAD_WEBPACK_ENTRY,
        sandbox: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
    this.renderer.loadURL(JITSI_WINDOW_WEBPACK_ENTRY);
    this.renderer.webContents.on("render-process-gone", (_e, details) => {
      this.active = false;
      this.window.webContents.send(
        "JITSI_ERROR",
        `Jitsi renderer stopped: ${details.reason}`,
      );
      this.window.webContents.send("JITSI_STATUS", "error");
    });
  }

  _closeRenderer() {
    this.active = false;
    if (this.renderer && !this.renderer.isDestroyed()) {
      this.renderer.destroy();
    }
    this.renderer = undefined;
  }
}
