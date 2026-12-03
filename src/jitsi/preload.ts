import { contextBridge, ipcRenderer } from "electron";

export type JitsiConfig = {
  baseUrl: string;
  domain: string;
  room: string;
  jwt?: string;
  displayName: string;
};

export type JitsiApi = {
  onConfig: (callback: (config: JitsiConfig) => void) => void;
  onPcm: (callback: (data: Uint8Array) => void) => void;
  onStop: (callback: () => void) => void;
  status: (message: string) => void;
  error: (message: string) => void;
};

const api: JitsiApi = {
  onConfig: (callback) => {
    ipcRenderer.on("JITSI_CONFIG", (_, config: JitsiConfig) =>
      callback(config),
    );
  },
  onPcm: (callback) => {
    ipcRenderer.on("JITSI_PCM", (_, data: Uint8Array) => callback(data));
  },
  onStop: (callback) => {
    ipcRenderer.on("JITSI_STOP", () => callback());
  },
  status: (message) => {
    ipcRenderer.send("JITSI_RENDERER_STATUS", message);
  },
  error: (message) => {
    ipcRenderer.send("JITSI_RENDERER_ERROR", message);
  },
};

contextBridge.exposeInMainWorld("jitsi", api);

declare global {
  interface Window {
    jitsi: JitsiApi;
  }
}
