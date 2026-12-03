import { createAudioResource } from "@discordjs/voice";
import { BrowserWindow } from "electron";
import { DiscordBroadcast } from "../broadcast/DiscordBroadcast";
import { JitsiBroadcast } from "../broadcast/JitsiBroadcast";
import { MatrixBroadcast } from "../broadcast/MatrixBroadcast";
import { AudioCaptureManagerMain } from "./AudioCaptureManagerMain";

export class PlaybackManager {
  discord: DiscordBroadcast;
  matrix: MatrixBroadcast;
  jitsi: JitsiBroadcast;
  audioCaptureManager: AudioCaptureManagerMain;

  constructor(window: BrowserWindow) {
    this.discord = new DiscordBroadcast(window);
    this.matrix = new MatrixBroadcast(window);
    this.jitsi = new JitsiBroadcast(window);
    this.audioCaptureManager = new AudioCaptureManagerMain();
    this.audioCaptureManager.on("streamStart", (stream) => {
      const resource = createAudioResource(stream);
      this.discord.audioPlayer.play(resource);
    });
    this.audioCaptureManager.on("streamEnd", () => {
      this.discord.audioPlayer.stop();
      this.matrix.stop();
      this.jitsi.stop();
    });
    // Matrix/LiveKit needs the raw PCM, not the Opus encoded stream above.
    this.audioCaptureManager.on("pcmStart", (format) => {
      this.matrix.start(format);
      this.jitsi.start();
    });
    this.audioCaptureManager.on("pcmData", (data) => {
      this.matrix.pushPcm(data);
      this.jitsi.pushPcm(data);
    });
  }

  destroy() {
    this.discord.destroy();
    this.matrix.destroy();
    this.jitsi.destroy();
    this.audioCaptureManager.destroy();
  }
}
