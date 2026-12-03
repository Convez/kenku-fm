import type { JitsiConfig } from "./preload";

/**
 * Hidden renderer that joins a Jitsi conference with lib-jitsi-meet and
 * publishes Kenku's mixed PCM stream as its microphone.
 *
 * The PCM arrives over IPC from AudioCaptureManagerMain, is queued into a
 * WebAudio graph, and exposed to lib-jitsi-meet as a MediaStream through a
 * getUserMedia override. That keeps the audio path identical to every other
 * output.
 */

const w = window as any;

let audioContext: AudioContext | undefined;
let destination: MediaStreamAudioDestinationNode | undefined;
let nextTime = 0;
let connection: any;
let conference: any;
let stopped = false;

function ensureAudio(): MediaStreamAudioDestinationNode {
  if (!audioContext) {
    audioContext = new AudioContext({
      sampleRate: 48000,
      latencyHint: "playback",
    });
    destination = audioContext.createMediaStreamDestination();
  }
  return destination as MediaStreamAudioDestinationNode;
}

function enqueuePcm(data: Uint8Array) {
  if (!audioContext || !destination || stopped) {
    return;
  }
  const samples = new Int16Array(
    data.buffer,
    data.byteOffset,
    Math.floor(data.byteLength / 2),
  );
  const frames = Math.floor(samples.length / 2);
  if (frames === 0) {
    return;
  }
  const buffer = audioContext.createBuffer(2, frames, 48000);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < frames; i += 1) {
    left[i] = samples[i * 2] / 32768;
    right[i] = samples[i * 2 + 1] / 32768;
  }
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(destination);

  const now = audioContext.currentTime;
  // Keep a small lead so bursts do not starve the graph.
  if (nextTime < now + 0.02) {
    nextTime = now + 0.05;
  }
  source.start(nextTime);
  nextTime += buffer.duration;
}

function loadLibJitsiMeet(baseUrl: string): Promise<any> {
  if (w.JitsiMeetJS) {
    return Promise.resolve(w.JitsiMeetJS);
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${baseUrl}/libs/lib-jitsi-meet.min.js`;
    script.async = true;
    script.onload = () => {
      if (w.JitsiMeetJS) {
        resolve(w.JitsiMeetJS);
      } else {
        reject(new Error("lib-jitsi-meet loaded but JitsiMeetJS is missing"));
      }
    };
    script.onerror = () =>
      reject(
        new Error(
          `Could not load ${baseUrl}/libs/lib-jitsi-meet.min.js — does this deployment serve it?`,
        ),
      );
    document.head.appendChild(script);
  });
}

async function start(config: JitsiConfig) {
  stopped = false;
  const streamDestination = ensureAudio();
  await audioContext?.resume();

  // lib-jitsi-meet asks the browser for a microphone. Hand it our mixed stream.
  const mediaDevices = navigator.mediaDevices as any;
  mediaDevices.getUserMedia = async (constraints: any) => {
    if (constraints && constraints.audio) {
      return streamDestination.stream;
    }
    throw new Error("Kenku FM only provides an audio track");
  };
  mediaDevices.enumerateDevices = async () => [
    {
      deviceId: "kenku",
      kind: "audioinput",
      label: "Kenku FM",
      groupId: "kenku",
    },
  ];

  const JitsiMeetJS = await loadLibJitsiMeet(config.baseUrl);
  JitsiMeetJS.init({});

  const connectionEvents = JitsiMeetJS.events.connection;
  const conferenceEvents = JitsiMeetJS.events.conference;

  connection = new JitsiMeetJS.JitsiConnection(null, config.jwt || null, {
    hosts: {
      domain: config.domain,
      muc: `conference.${config.domain}`,
    },
    serviceUrl: `wss://${config.domain}/xmpp-websocket`,
    clientNode: "https://jitsi.org/jitsi-meet",
  });

  connection.addEventListener(
    connectionEvents.CONNECTION_ESTABLISHED,
    () => {
      try {
        conference = connection.initJitsiConference(config.room, {
          openBridgeChannel: "websocket",
        });
        conference.setDisplayName(config.displayName);
        conference.addEventListener(
          conferenceEvents.CONFERENCE_JOINED,
          async () => {
            try {
              const tracks = await JitsiMeetJS.createLocalTracks({
                devices: ["audio"],
              });
              for (const track of tracks) {
                await conference.addTrack(track);
              }
              w.jitsi.status("joined");
            } catch (err: any) {
              w.jitsi.error(`Could not publish audio: ${err.message}`);
            }
          },
        );
        conference.addEventListener(
          conferenceEvents.CONFERENCE_FAILED,
          (err: any) =>
            w.jitsi.error(
              `Conference failed: ${err?.message ?? String(err)}`,
            ),
        );
        conference.addEventListener(
          conferenceEvents.CONFERENCE_ERROR,
          (err: any) =>
            w.jitsi.error(`Conference error: ${err?.message ?? String(err)}`),
        );
        conference.join();
        w.jitsi.status("joining");
      } catch (err: any) {
        w.jitsi.error(`Could not join conference: ${err.message}`);
      }
    },
  );

  connection.addEventListener(
    connectionEvents.CONNECTION_FAILED,
    (err: any) =>
      w.jitsi.error(`Connection failed: ${err?.message ?? String(err)}`),
  );
  connection.addEventListener(
    connectionEvents.CONNECTION_DISCONNECTED,
    () => w.jitsi.status("disconnected"),
  );

  w.jitsi.status("connecting");
  connection.connect();
}

function stop() {
  stopped = true;
  try {
    conference?.leave();
  } catch {
    // ignore
  }
  try {
    connection?.disconnect();
  } catch {
    // ignore
  }
  conference = undefined;
  connection = undefined;
  audioContext?.close();
  audioContext = undefined;
  destination = undefined;
  nextTime = 0;
}

w.jitsi.onConfig((config: JitsiConfig) => {
  start(config).catch((err) => w.jitsi.error(err.message));
});
w.jitsi.onPcm((data: Uint8Array) => enqueuePcm(data));
w.jitsi.onStop(() => stop());
