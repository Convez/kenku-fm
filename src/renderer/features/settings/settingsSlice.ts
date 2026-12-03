import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type ConnectionStatus = "disconnected" | "connecting" | "ready";
export type StreamingMode = "lowLatency" | "performance";
export type MatrixMode = "homeserver" | "jwtService" | "livekit";

export interface MatrixSettings {
  matrixMode: MatrixMode;
  matrixHomeserverUrl: string;
  matrixAccessToken: string;
  matrixJwtServiceUrl: string;
  matrixLivekitUrl: string;
  matrixLivekitApiKey: string;
  matrixLivekitApiSecret: string;
  matrixLivekitRoom: string;
  matrixSlotId: string;
  matrixAutoConnect: boolean;
}

export interface JitsiSettings {
  jitsiUrl: string;
  jitsiJwt: string;
  jitsiDisplayName: string;
  jitsiAutoJoin: boolean;
}

export interface SettingsState extends MatrixSettings, JitsiSettings {
  discordToken: string;
  urlBarEnabled: boolean;
  remoteEnabled: boolean;
  remoteAddress: string;
  remotePort: string;
  externalInputsEnabled: boolean;
  multipleInputsEnabled: boolean;
  multipleOutputsEnabled: boolean;
  streamingMode: StreamingMode;
}

const initialState: SettingsState = {
  discordToken: "",
  matrixMode: "homeserver",
  matrixHomeserverUrl: "",
  matrixAccessToken: "",
  matrixJwtServiceUrl: "",
  matrixLivekitUrl: "",
  matrixLivekitApiKey: "",
  matrixLivekitApiSecret: "",
  matrixLivekitRoom: "",
  matrixSlotId: "m.call#ROOM",
  matrixAutoConnect: false,
  jitsiUrl: "",
  jitsiJwt: "",
  jitsiDisplayName: "Kenku FM",
  jitsiAutoJoin: false,
  urlBarEnabled: true,
  remoteEnabled: false,
  remoteAddress: "127.0.0.1",
  remotePort: "3333",
  externalInputsEnabled: false,
  multipleInputsEnabled: false,
  multipleOutputsEnabled: false,
  streamingMode: "performance",
};

export const connectionSlice = createSlice({
  name: "settings",
  initialState,
  reducers: {
    setDiscordToken: (state, action: PayloadAction<string>) => {
      state.discordToken = action.payload;
    },
    setURLBarEnabled: (state, action: PayloadAction<boolean>) => {
      state.urlBarEnabled = action.payload;
    },
    setRemoteEnabled: (state, action: PayloadAction<boolean>) => {
      state.remoteEnabled = action.payload;
    },
    setRemoteAddress: (state, action: PayloadAction<string>) => {
      state.remoteAddress = action.payload;
    },
    setRemotePort: (state, action: PayloadAction<string>) => {
      state.remotePort = action.payload;
    },
    setExternalInputsEnabled: (state, action: PayloadAction<boolean>) => {
      state.externalInputsEnabled = action.payload;
    },
    setMultipleInputsEnabled: (state, action: PayloadAction<boolean>) => {
      state.multipleInputsEnabled = action.payload;
    },
    setMultipleOutputsEnabled: (state, action: PayloadAction<boolean>) => {
      state.multipleOutputsEnabled = action.payload;
    },
    setStreamingMode: (state, action: PayloadAction<StreamingMode>) => {
      state.streamingMode = action.payload;
    },
    setMatrixSetting: (
      state,
      action: PayloadAction<{ key: keyof MatrixSettings; value: string }>
    ) => {
      (state as Record<string, unknown>)[action.payload.key] =
        action.payload.value;
    },
    setJitsiSetting: (
      state,
      action: PayloadAction<{ key: keyof JitsiSettings; value: string }>
    ) => {
      (state as Record<string, unknown>)[action.payload.key] =
        action.payload.value;
    },
    setMatrixAutoConnect: (state, action: PayloadAction<boolean>) => {
      state.matrixAutoConnect = action.payload;
    },
    setJitsiAutoJoin: (state, action: PayloadAction<boolean>) => {
      state.jitsiAutoJoin = action.payload;
    },
  },
});

export const {
  setDiscordToken,
  setURLBarEnabled,
  setRemoteEnabled,
  setRemoteAddress,
  setRemotePort,
  setExternalInputsEnabled,
  setMultipleInputsEnabled,
  setMultipleOutputsEnabled,
  setStreamingMode,
  setMatrixSetting,
  setJitsiSetting,
  setMatrixAutoConnect,
  setJitsiAutoJoin,
} = connectionSlice.actions;

export default connectionSlice.reducer;
