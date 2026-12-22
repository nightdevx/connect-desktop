import type { EngineFrame } from "../frame-source";
import { CODEC_FAILURE_LIMIT } from "./frame-decoder";

// A share's sound (F5.4): the engine's Opus frames (48 kHz stereo, 20 ms)
// decoded here and handed to the page's WebRTC loop (audio-loop.ts), the one
// path echo cancellation sees (F0.11). Both streams carry the publisher's
// capture clock, so the sound follows the picture on screen: a frame enters
// the loop when the shown picture is one loop latency before it, and while a
// share has sound its pictures wait that same latency (plan: "görüntü aynı
// kadar bekletilir"). That latency changes and sound stops and comes back; the
// wait follows slowly (holdMs), or every change would be a hitch in the picture.

/** The plan's sync bound: sound within ±40 ms of the picture. */
export const AV_SYNC_TOLERANCE_MS = 40;
/** The loop's latency until its stats say otherwise (F0.11: ~35–40 ms). */
export const DEFAULT_LOOP_LATENCY_MS = 40;
/** Pictures wait at most this long: what MAX_HELD_PICTURES carries at 60 fps. Beyond, the sound is a little late. */
export const MAX_HOLD_MS = 80;
/** Sound and picture this close are in step: the wait stays as it is. */
export const HOLD_SLACK_MS = 20;
/** The wait changes by at most this share of real time: a few single pictures, not a visible stop or jump. */
export const HOLD_SLEW = 0.03;
/** Sound this recent: the share has sound, and pictures wait for it. */
export const AUDIO_ACTIVE_MS = 1_000;
/** A timestamp this far from the picture's is another timeline (a restart), not lag: played as it comes. */
export const RESYNC_MS = 1_000;
/** Late sound skipped in a row at most; beyond, it is heard late. */
export const MAX_CATCH_UP_MS = 500;
/** Decoded frames waiting for their picture (500 ms); beyond, the oldest is dropped. */
export const MAX_AUDIO_QUEUE = 25;
/** Pictures waiting for the sound; beyond, the oldest is shown early (never dropped). */
export const MAX_HELD_PICTURES = 6;

/** One engine Opus frame (F4.1): 20 ms of 48 kHz stereo. */
const FRAME_US = 20_000;
const FRAME_SAMPLES = 960;
/**
 * The engine sends nothing in silence (DTX). A hole in the loop's input reads
 * to its jitter buffer as a delay spike that raises its latency, so a hole
 * this long past its due time is filled with silence, paced like sound...
 */
export const FILL_SLACK_MS = 40;
/** ...for at most this long after the last real frame: beyond, the stream has stopped. */
export const SILENCE_FILL_MAX_MS = 10_000;

export const OPUS_CONFIG: AudioDecoderConfig = { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 };

/** Today's per-share screen audio control (percent 0–200, muted) as a gain, mapped as the LiveKit path maps it. */
export const screenAudioGain = (percent: number, muted: boolean): number => {
  if (muted) {
    return 0;
  }
  if (!Number.isFinite(percent)) {
    return 1;
  }
  return Math.min(200, Math.max(0, percent)) / 100;
};

/** Scales planar samples in place, ramping `from` to `to` over the frame (no click), clipped to ±1. */
export const scaleSamples = (planes: Float32Array[], from: number, to: number): void => {
  for (const plane of planes) {
    const n = plane.length;
    for (let i = 0; i < n; i++) {
      const gain = from + ((to - from) * (i + 1)) / n;
      plane[i] = Math.max(-1, Math.min(1, plane[i] * gain));
    }
  }
};

/** Where the shown picture is on the publisher's clock. */
export class AvSync {
  private anchor: { ptsUs: number; atMs: number } | null = null;

  pictureShown(ptsUs: number, atMs: number): void {
    this.anchor = { ptsUs, atMs };
  }

  /**
   * Milliseconds until a sound frame of `ptsUs` should enter the loop so it is
   * heard with its picture, which waits `holdMs`; negative: late. null: no
   * picture to follow (none shown yet, or another timeline), play it now.
   */
  audioWait(ptsUs: number, nowMs: number, holdMs: number): number | null {
    if (!this.anchor) {
      return null;
    }
    // A still screen sends no pictures; the clock runs on from the last one.
    const pictureUs = this.anchor.ptsUs + (nowMs - this.anchor.atMs) * 1000;
    const wait = (ptsUs - pictureUs) / 1000 - holdMs;
    return Math.abs(wait) > RESYNC_MS ? null : wait;
  }
}

/** The part of AudioDecoder this uses; tests pass a fake. */
export interface AudioDecoderLike {
  readonly state: CodecState;
  configure(config: AudioDecoderConfig): void;
  decode(chunk: EncodedAudioChunk): void;
  close(): void;
}

export interface ScreenAudioDeps {
  /** The loop's input; it owns the frame. */
  play: (data: AudioData) => void;
  /** What the loop adds from entering it to the speaker. */
  loopLatencyMs: () => number;
  createDecoder?: (init: AudioDecoderInit) => AudioDecoderLike;
  createChunk?: (init: EncodedAudioChunkInit) => EncodedAudioChunk;
  createAudioData?: (init: AudioDataInit) => AudioData;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

/** Counted, never silent: F5.6 reports them. */
export interface ScreenAudioStats {
  played: number;
  /** Late by more than the bound: skipped to catch up. */
  droppedLate: number;
  /** The wait queue was full. */
  droppedOverflow: number;
  decodeErrors: number;
  /** Pictures shown before their wait ended because too many waited. */
  picturesEarly: number;
  /** Silent frames written into a hole of the sound stream (DTX). */
  silenceFilled: number;
}

interface QueuedSound {
  data: AudioData;
  ptsUs: number;
}

interface HeldPicture {
  picture: VideoFrame;
  at: number;
  show: (picture: VideoFrame) => void;
}

/** One share's sound, kept in step with its picture. */
export class ScreenAudio {
  private readonly sync = new AvSync();
  private readonly now: () => number;
  private readonly setTimer: (run: () => void, ms: number) => unknown;
  private readonly clearTimer: (timer: unknown) => void;
  private decoder: AudioDecoderLike | null = null;
  // Decoder failures without one frame out; at the limit this share stays silent.
  private failures = 0;
  // pts of the frames inside the decoder. Its output is numbered on from its first frame, so after a
  // hole (silence, a lost frame) that number is too early; frames come out in order, one for one.
  private decoding: number[] = [];
  private queue: QueuedSound[] = [];
  private held: HeldPicture[] = [];
  private audioTimer: unknown = null;
  private pictureTimer: unknown = null;
  private lastAudioAt = Number.NEGATIVE_INFINITY;
  // How long pictures wait for the sound now, and when that was last worked out.
  private hold = 0;
  private holdAt = 0;
  // The share had sound while a picture came.
  private sounded = false;
  // pts of the first late frame skipped in a row.
  private catchUpFrom: number | null = null;
  private gain = 1;
  private lastGain = 1;
  private closed = false;
  readonly stats: ScreenAudioStats = { played: 0, droppedLate: 0, droppedOverflow: 0, decodeErrors: 0, picturesEarly: 0, silenceFilled: 0 };
  // End (pts) of the last frame written into the loop, and when that end is due there.
  private writtenUntil: number | null = null;
  private writtenUntilAt = 0;
  // Silence written since the last real frame.
  private filledMs = 0;
  private fillTimer: unknown = null;

  constructor(private readonly deps: ScreenAudioDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
    this.clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  }

  /** Today's per-share control: percent 0–200, muted; `masterPercent` is the app's output volume (0–200). */
  setVolume(percent: number, muted: boolean, masterPercent = 100): void {
    this.gain = screenAudioGain(percent, muted) * screenAudioGain(masterPercent, false);
  }

  /** An engine frame of this share; anything but Opus is ignored. */
  push(frame: EngineFrame): void {
    if (this.closed || frame.codec !== "opus") {
      return;
    }
    this.lastAudioAt = this.now();
    const decoder = this.openDecoder();
    if (!decoder) {
      return;
    }
    // Every Opus frame stands alone.
    const init: EncodedAudioChunkInit = { type: "key", timestamp: frame.ptsUs, data: frame.data };
    this.decoding.push(frame.ptsUs);
    try {
      decoder.decode(this.deps.createChunk ? this.deps.createChunk(init) : new EncodedAudioChunk(init));
    } catch {
      this.fail(decoder);
    }
  }

  /** A decoded picture on its way to `show`; while the share has sound it waits about the loop's latency. */
  showPicture(picture: VideoFrame, show: (picture: VideoFrame) => void): void {
    if (this.closed) {
      picture.close();
      return;
    }
    const now = this.now();
    this.held.push({ picture, at: now + this.holdMs(now), show });
    if (this.held.length > MAX_HELD_PICTURES) {
      this.stats.picturesEarly += 1;
      this.held[0].at = now;
    }
    this.releasePictures();
  }

  close(): void {
    this.closed = true;
    this.clearTimer(this.audioTimer);
    this.clearTimer(this.pictureTimer);
    this.clearTimer(this.fillTimer);
    if (this.decoder && this.decoder.state !== "closed") {
      this.decoder.close();
    }
    this.decoder = null;
    for (const { data } of this.queue) {
      data.close();
    }
    for (const { picture } of this.held) {
      picture.close();
    }
    this.queue = [];
    this.held = [];
  }

  private holdMs(now: number): number {
    const sounding = now - this.lastAudioAt < AUDIO_ACTIVE_MS;
    const target = sounding ? this.loopMs() : 0;
    if (sounding && !this.sounded) {
      this.sounded = true;
      this.hold = target; // the share's first sound: in step from the start
    } else {
      const goal = Math.max(target - HOLD_SLACK_MS, Math.min(target + HOLD_SLACK_MS, this.hold));
      const most = (now - this.holdAt) * HOLD_SLEW;
      this.hold += Math.max(-most, Math.min(most, goal - this.hold));
    }
    this.holdAt = now;
    return this.hold;
  }

  private loopMs(): number {
    const ms = this.deps.loopLatencyMs();
    return Number.isFinite(ms) ? Math.min(MAX_HOLD_MS, Math.max(0, ms)) : DEFAULT_LOOP_LATENCY_MS;
  }

  private openDecoder(): AudioDecoderLike | null {
    if (this.decoder && this.decoder.state !== "closed") {
      return this.decoder;
    }
    if (this.failures >= CODEC_FAILURE_LIMIT) {
      return null;
    }
    const decoder = (this.deps.createDecoder ?? ((init) => new AudioDecoder(init)))({
      output: (data) => {
        if (this.decoder !== decoder || this.closed) {
          data.close();
          return;
        }
        this.failures = 0;
        this.enqueue({ data, ptsUs: this.decoding.shift() ?? data.timestamp });
      },
      error: () => this.fail(decoder),
    });
    this.decoder = decoder;
    this.decoding = [];
    try {
      decoder.configure(OPUS_CONFIG);
    } catch {
      this.fail(decoder);
      return null;
    }
    return decoder;
  }

  // The next frame builds a new decoder, up to the limit.
  private fail(decoder: AudioDecoderLike): void {
    if (this.decoder !== decoder || this.closed) {
      return;
    }
    this.stats.decodeErrors += 1;
    this.failures += 1;
    this.decoder = null;
    if (decoder.state !== "closed") {
      decoder.close();
    }
  }

  private enqueue(sound: QueuedSound): void {
    if (this.queue.length >= MAX_AUDIO_QUEUE) {
      this.queue.shift()?.data.close();
      this.stats.droppedOverflow += 1;
    }
    this.queue.push(sound);
    this.pumpAudio();
  }

  private pumpAudio(): void {
    this.clearTimer(this.audioTimer);
    this.audioTimer = null;
    while (this.queue.length > 0 && !this.closed) {
      const head = this.queue[0];
      const wait = this.sync.audioWait(head.ptsUs, this.now(), this.hold);
      // Under a millisecond early is due: no timer resolves finer.
      if (wait !== null && wait >= 1) {
        this.audioTimer = this.setTimer(() => this.pumpAudio(), wait);
        return;
      }
      this.queue.shift();
      // Late sound is skipped to catch up; still late after MAX_CATCH_UP_MS of
      // it, the lag is the path's own and skipping would only silence it.
      if (wait !== null && wait < -AV_SYNC_TOLERANCE_MS) {
        this.catchUpFrom ??= head.ptsUs;
        if (head.ptsUs - this.catchUpFrom < MAX_CATCH_UP_MS * 1000) {
          head.data.close();
          this.stats.droppedLate += 1;
          continue;
        }
      } else {
        this.catchUpFrom = null;
      }
      this.play(head);
    }
  }

  private play({ data, ptsUs }: QueuedSound): void {
    // A hole before this frame (silence the timer has not reached yet) is filled first.
    if (this.writtenUntil !== null) {
      const holeUs = ptsUs - this.writtenUntil;
      const frames = Math.floor(holeUs / FRAME_US);
      if (frames > 0 && (frames * FRAME_US) / 1000 <= SILENCE_FILL_MAX_MS - this.filledMs) {
        for (let i = 0; i < frames; i++) {
          this.writeSilence(this.writtenUntil + i * FRAME_US);
        }
      }
    }
    const end = ptsUs + (data.duration || FRAME_US);
    // Sound already covered by silence (late after a hole) keeps the later end; another timeline does not.
    const covered = this.writtenUntil !== null && this.writtenUntil > end && this.writtenUntil - end < RESYNC_MS * 1000;
    if (!covered) {
      this.writtenUntil = end;
      this.writtenUntilAt = this.now() + (end - ptsUs) / 1000;
    }
    this.filledMs = 0;
    this.scheduleFill();
    this.writeSound(data);
  }

  private scheduleFill(): void {
    this.clearTimer(this.fillTimer);
    this.fillTimer = null;
    if (this.closed || this.writtenUntil === null || this.filledMs >= SILENCE_FILL_MAX_MS) {
      return;
    }
    this.fillTimer = this.setTimer(() => this.fillDue(), Math.max(0, this.writtenUntilAt + FILL_SLACK_MS - this.now()));
  }

  // Silence for each frame overdue by the slack, one per 20 ms after that.
  private fillDue(): void {
    this.fillTimer = null;
    // Sound waiting in the queue fills its own hole when it plays.
    if (this.closed || this.writtenUntil === null || this.queue.length > 0) {
      return;
    }
    while (this.writtenUntilAt + FILL_SLACK_MS <= this.now() + 0.5 && this.filledMs < SILENCE_FILL_MAX_MS) {
      this.writeSilence(this.writtenUntil);
      this.writtenUntil += FRAME_US;
      this.writtenUntilAt += FRAME_US / 1000;
      this.filledMs += FRAME_US / 1000;
    }
    this.scheduleFill();
  }

  private writeSilence(ptsUs: number): void {
    const init: AudioDataInit = {
      format: "f32-planar",
      sampleRate: OPUS_CONFIG.sampleRate,
      numberOfFrames: FRAME_SAMPLES,
      numberOfChannels: OPUS_CONFIG.numberOfChannels,
      timestamp: ptsUs,
      data: new Float32Array(FRAME_SAMPLES * OPUS_CONFIG.numberOfChannels),
    };
    this.stats.silenceFilled += 1;
    this.deps.play(this.deps.createAudioData ? this.deps.createAudioData(init) : new AudioData(init));
  }

  private writeSound(data: AudioData): void {
    const from = this.lastGain;
    const to = this.gain;
    this.lastGain = to;
    this.stats.played += 1;
    if (from === 1 && to === 1) {
      this.deps.play(data);
      return;
    }
    this.deps.play(this.regain(data, from, to));
  }

  private regain(data: AudioData, from: number, to: number): AudioData {
    const planes: Float32Array[] = [];
    for (let i = 0; i < data.numberOfChannels; i++) {
      const plane = new Float32Array(data.numberOfFrames);
      data.copyTo(plane, { planeIndex: i, format: "f32-planar" });
      planes.push(plane);
    }
    scaleSamples(planes, from, to);
    const joined = new Float32Array(data.numberOfFrames * planes.length);
    planes.forEach((plane, i) => joined.set(plane, i * data.numberOfFrames));
    const init: AudioDataInit = {
      format: "f32-planar",
      sampleRate: data.sampleRate,
      numberOfFrames: data.numberOfFrames,
      numberOfChannels: data.numberOfChannels,
      timestamp: data.timestamp,
      data: joined,
    };
    data.close();
    return this.deps.createAudioData ? this.deps.createAudioData(init) : new AudioData(init);
  }

  private releasePictures(): void {
    this.clearTimer(this.pictureTimer);
    this.pictureTimer = null;
    let shown = false;
    while (this.held.length > 0 && !this.closed) {
      const head = this.held[0];
      const now = this.now();
      if (head.at - now >= 1) {
        this.pictureTimer = this.setTimer(() => this.releasePictures(), head.at - now);
        break;
      }
      this.held.shift();
      this.sync.pictureShown(head.picture.timestamp, now);
      shown = true;
      head.show(head.picture);
    }
    // The picture clock moved: waiting sound may be due.
    if (shown) {
      this.pumpAudio();
    }
  }
}
