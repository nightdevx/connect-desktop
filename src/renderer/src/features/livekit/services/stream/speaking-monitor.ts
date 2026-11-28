import { Track, type Participant, type TrackPublication } from "livekit-client";
import type { SessionContext } from "./session-context";
import {
  NOT_SPEAKING,
  advanceSpeaking,
  readRmsLevel,
  type SpeakingTrack,
} from "./speaking";

const AUDIO_LEVEL_SAMPLE_INTERVAL_MS = 100;

// A publication that exists and is not muted. Covers a self-mute and a
// moderator's force-mute identically, which is what we want: either way nothing
// is on the wire, so nobody can be speaking.
const isMicrophoneLive = (participant: Participant): boolean => {
  const publication = participant.getTrackPublication(Track.Source.Microphone);
  return !!publication && !publication.isMuted;
};

/**
 * Who is speaking, for everybody in the room: the local voice off its capture
 * graph, everyone else off the playback bus (./speaking.ts has the rule).
 */
export class SpeakingMonitor {
  private localAnalyser: AnalyserNode | null = null;
  private localAudioSource: MediaStreamAudioSourceNode | null = null;
  // Resolved speaking state per LiveKit identity — everyone in the room,
  // including the local participant. Owned here rather than derived in React so
  // there is exactly one answer to "is this person talking", arrived at the same
  // way for everybody. See ./speaking.ts for why that matters.
  private readonly speakingByIdentity = new Map<string, SpeakingTrack>();
  private lastCapturedStreamId: string | null = null;
  private monitorTimer: number | null = null;
  private analyserBuffer: Uint8Array<ArrayBuffer> | null = null;

  public constructor(
    private readonly ctx: SessionContext,
    private readonly getStreamFromPub: (pub?: TrackPublication) => MediaStream | null,
  ) {}

  // Audio-level monitoring runs only while connected to a room.
  //
  // This used to be a requestAnimationFrame loop that rebuilt the whole
  // participant media map at display refresh rate. Every pass produced fresh
  // objects, so React re-rendered every participant tile ~60 times a second —
  // during a screen share that competed directly with the encoder for CPU.
  // A speaking indicator does not need 60Hz; 10Hz is imperceptibly different
  // and only emits when something actually changed.
  public startAudioMonitoring() {
    if (this.monitorTimer !== null) return;
    this.monitorTimer = window.setInterval(() => {
      this.sampleSpeakingState();
    }, AUDIO_LEVEL_SAMPLE_INTERVAL_MS);
  }

  public stopAudioMonitoring(): void {
    if (this.monitorTimer !== null) {
      window.clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
    this.speakingByIdentity.clear();
  }

  private readLocalAudioLevel(): number | null {
    // The analyser hangs off one MediaStreamTrack, and the published one is
    // replaced without any room event: switching the microphone restarts the
    // capture and the voice processor hands LiveKit a new output track. The
    // analyser used to be rebound only from updateMediaMap, so after a switch it
    // read the ended track: everyone else saw you talking, your own ring stayed
    // dark until you left and rejoined. Checked here because every sample passes
    // through, whatever replaced the track.
    const micStream = this.getStreamFromPub(
      this.ctx.room?.localParticipant.getTrackPublication(Track.Source.Microphone),
    );
    if ((micStream?.id ?? null) !== this.lastCapturedStreamId) {
      void this.updateLocalAudioSource(micStream);
      return null;
    }

    if (!this.localAnalyser) {
      return null;
    }

    const sampleCount = this.localAnalyser.fftSize;
    if (!this.analyserBuffer || this.analyserBuffer.length !== sampleCount) {
      this.analyserBuffer = new Uint8Array(new ArrayBuffer(sampleCount));
    }

    return readRmsLevel(this.localAnalyser, this.analyserBuffer);
  }

  /**
   * This person's voice level, or null when we are not receiving it.
   *
   * The local participant is measured off the capture graph; everyone else off
   * the playback bus they are already being decoded into. Both are the real
   * waveform, so both answer the same question with the same accuracy — which is
   * the point, and used not to be true.
   */
  private readSpeechLevel(participant: Participant): number | null {
    if (participant === this.ctx.room?.localParticipant) {
      return this.readLocalAudioLevel();
    }
    return this.ctx.remoteMediaHandler?.readMicLevel(participant.identity) ?? null;
  }

  // One tick of the speaking state machine for every participant, and a media-map
  // update only when somebody's answer actually flipped.
  //
  // This is the only writer of isSpeaking. It used to be split: the local ring
  // came from an analyser here, and remote rings were derived in React from the
  // server's active-speaker list, with a second hold timer of their own. Two
  // signals, two smoothing constants, two sets of edge cases — and the remote one
  // was the coarse estimate, which is why other people's rings were the ones that
  // came and went.
  private sampleSpeakingState(): void {
    const room = this.ctx.room;
    if (!room) return;

    let changed = false;
    const present = new Set<string>();

    const participants: Participant[] = [
      room.localParticipant,
      ...Array.from(room.remoteParticipants.values()),
    ];

    for (const participant of participants) {
      const identity = participant.identity;
      present.add(identity);

      const previous = this.speakingByIdentity.get(identity) ?? NOT_SPEAKING;
      const next = advanceSpeaking(previous, {
        level: this.readSpeechLevel(participant),
        serverSpeaking: participant.isSpeaking,
        micLive: isMicrophoneLive(participant),
      });

      if (next.speaking !== previous.speaking) {
        changed = true;
      }

      if (next.speaking) {
        this.speakingByIdentity.set(identity, next);
      } else {
        this.speakingByIdentity.delete(identity);
      }
    }

    // Somebody who left mid-word would otherwise keep their entry forever, and
    // an identity that reconnects inherits it.
    for (const identity of Array.from(this.speakingByIdentity.keys())) {
      if (!present.has(identity)) {
        this.speakingByIdentity.delete(identity);
        changed = true;
      }
    }

    if (changed) {
      this.emitSpeakingIdentities();
    }
  }

  private emitSpeakingIdentities(): void {
    this.ctx.callbacks.onSpeakingChanged?.(
      Array.from(this.speakingByIdentity.keys()).sort(),
    );
  }

  public async updateLocalAudioSource(stream: MediaStream | null) {
    if (!stream) {
      this.localAudioSource?.disconnect();
      this.localAudioSource = null;
      this.localAnalyser = null;
      this.lastCapturedStreamId = null;
      return;
    }

    if (stream.id === this.lastCapturedStreamId) return;

    try {
      const context = this.ctx.microphoneController.getOrCreateAudioContext();
      if (!context || context.state === "closed") {
        return;
      }

      if (context.state === "suspended") {
        await context.resume();
      }

      this.localAudioSource?.disconnect();

      this.localAnalyser = context.createAnalyser();
      this.localAnalyser.fftSize = 256;

      // Straight into the analyser, with no gain node in between. The stream fed
      // here is the PUBLISHED track, which has already had the processor's gain
      // applied — multiplying by microphoneVolume a second time made the meter
      // read gain squared against the fixed speaking thresholds, so at 50% mic
      // volume your own speaking ring stayed dark while everyone else saw you
      // talking. That asymmetry is exactly what the speaking gate exists to
      // remove.
      this.localAudioSource = context.createMediaStreamSource(stream);
      this.localAudioSource.connect(this.localAnalyser);
      this.lastCapturedStreamId = stream.id;
    } catch (err) {
      console.warn("[LiveKitMediaSession] Failed to setup local audio analysis:", err);
    }
  }
}
