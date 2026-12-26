import { openDirectSound } from "@/services/page-sound";
import { DEFAULT_LOOP_LATENCY_MS } from "./screen-audio";

// The page's WebRTC loop for a share's sound (F0.11): decoded frames go into a
// track generator, through a pair of RTCPeerConnection in this page, and out
// of an <audio> element. Chromium's echo canceller takes WebRTC playout as its
// reference, so a viewer's microphone does not send the share back; played any
// other way it is not cancelled (−51.6 dB here, 0 dB otherwise).
//
// In a room of our voice engine the frames go to the engine instead, which
// plays them itself and needs no loop; the loop waits, empty, for its end.

declare class MediaStreamTrackGenerator extends MediaStreamTrack {
  constructor(init: { kind: "audio" });
  readonly writable: WritableStream<AudioData>;
}

/** One Opus packet the loop's sender waits to fill (WebRTC's default 20 ms). */
const LOOP_PACKET_MS = 20;
const STATS_EVERY_MS = 1_000;

export interface AudioLoop {
  /** Takes ownership of the frame. */
  write: (data: AudioData) => void;
  /** Entering the loop to playout: the packet the sender fills plus the receiver's jitter buffer. */
  latencyMs: () => number;
  /** The output device ("" the system default); a refused id leaves the current one. */
  setSinkId: (deviceId: string) => void;
  close: () => void;
}

// Without stereo=1 the loop's Opus encoder folds the share to mono; the
// bitrate costs nothing on a loop inside the page.
const stereoOpus = (sdp: string): string => {
  const pt = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp)?.[1];
  return pt
    ? sdp.replace(new RegExp(`(a=fmtp:${pt} [^\\r\\n]*)`), "$1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000")
    : sdp;
};

export function openAudioLoop(): AudioLoop {
  const generator = new MediaStreamTrackGenerator({ kind: "audio" });
  const writer = generator.writable.getWriter();
  const audio = new Audio();
  const sender = new RTCPeerConnection();
  const receiver = new RTCPeerConnection();
  const direct = openDirectSound();
  let closed = false;
  let latency = DEFAULT_LOOP_LATENCY_MS;
  let last = { delay: 0, count: 0 };

  const play = (stream: MediaStream): void => {
    if (!closed) {
      audio.srcObject = stream;
      void audio.play().catch(() => undefined);
    }
  };

  const connect = async (): Promise<void> => {
    sender.onicecandidate = (event) => event.candidate && void receiver.addIceCandidate(event.candidate);
    receiver.onicecandidate = (event) => event.candidate && void sender.addIceCandidate(event.candidate);
    const track = new Promise<MediaStreamTrack>((resolve) => {
      receiver.ontrack = (event) => resolve(event.track);
    });
    sender.addTrack(generator, new MediaStream([generator]));
    const offer = await sender.createOffer();
    await sender.setLocalDescription(offer);
    await receiver.setRemoteDescription(offer);
    // Both ends take the munged answer: the receiver builds its decoder from its own local copy.
    const answer: RTCSessionDescriptionInit = { type: "answer", sdp: stereoOpus((await receiver.createAnswer()).sdp ?? "") };
    await receiver.setLocalDescription(answer);
    await sender.setRemoteDescription(answer);
    play(new MediaStream([await track]));
  };
  // No loop: the share is still heard, only without echo cancellation.
  void connect().catch(() => play(new MediaStream([generator])));

  // The jitter buffer of the last interval, not the average since the start.
  const poll = setInterval(() => {
    void receiver
      .getStats()
      .then((report) => {
        report.forEach((entry: { type?: string; kind?: string; jitterBufferDelay?: number; jitterBufferEmittedCount?: number }) => {
          if (entry.type !== "inbound-rtp" || entry.kind !== "audio") {
            return;
          }
          const delay = entry.jitterBufferDelay ?? 0;
          const count = entry.jitterBufferEmittedCount ?? 0;
          if (count > last.count) {
            latency = LOOP_PACKET_MS + ((delay - last.delay) * 1000) / (count - last.count);
          }
          last = { delay, count };
        });
      })
      .catch(() => undefined);
  }, STATS_EVERY_MS);

  return {
    write: (data) => {
      if (closed) {
        data.close();
        return;
      }
      if (direct.write(data)) {
        data.close();
        return;
      }
      writer.write(data).catch(() => data.close());
    },
    latencyMs: () => direct.latencyMs() ?? latency,
    setSinkId: (deviceId) => {
      if (audio.sinkId !== deviceId) {
        void audio.setSinkId(deviceId).catch(() => undefined);
      }
    },
    close: () => {
      closed = true;
      direct.close();
      clearInterval(poll);
      void writer.close().catch(() => undefined);
      generator.stop();
      sender.close();
      receiver.close();
      audio.srcObject = null;
    },
  };
}
