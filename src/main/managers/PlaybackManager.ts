import { createAudioResource } from "@discordjs/voice";
import { BrowserWindow } from "electron";
import { DiscordBroadcast } from "../broadcast/DiscordBroadcast";
import { MatrixBroadcast } from "../broadcast/MatrixBroadcast";
import { AudioCaptureManagerMain } from "./AudioCaptureManagerMain";

export class PlaybackManager {
  discord: DiscordBroadcast;
  matrix: MatrixBroadcast;
  audioCaptureManager: AudioCaptureManagerMain;

  constructor(window: BrowserWindow) {
    this.discord = new DiscordBroadcast(window);
    this.matrix = new MatrixBroadcast(window);
    this.audioCaptureManager = new AudioCaptureManagerMain();
    this.audioCaptureManager.on("streamStart", (stream) => {
      const resource = createAudioResource(stream);
      this.discord.audioPlayer.play(resource);
    });
    this.audioCaptureManager.on("streamEnd", () => {
      this.discord.audioPlayer.stop();
      this.matrix.stop();
    });
    // Matrix/LiveKit needs the raw PCM, not the Opus encoded stream above.
    this.audioCaptureManager.on("pcmStart", (format) => {
      this.matrix.start(format);
    });
    this.audioCaptureManager.on("pcmData", (data) => {
      this.matrix.pushPcm(data);
    });
  }

  destroy() {
    this.discord.destroy();
    this.matrix.destroy();
    this.audioCaptureManager.destroy();
  }
}
