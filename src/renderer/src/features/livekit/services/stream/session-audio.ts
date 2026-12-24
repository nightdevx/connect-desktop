import { Track, type TrackPublishOptions } from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import { resolvePlaybackDevice } from "../audio-devices";
import type { MicrophoneProcessingPreferences } from "../mic/types";
import { summarizeAudioCodecs } from "./audio-codec-summary";
import { DEFAULT_AUDIO_PROCESSING_PREFERENCES } from "./constants";
import type { SessionContext } from "./session-context";
import type {
  LiveKitAudioProcessingPreferences,
  RemoteParticipantAudioPreference,
} from "./types";

// NOTE: this is the budget BEFORE redundancy. Publishing sets red: true, which
// sends every payload twice, so a speaking participant costs ~130 kbps on the
// wire — the diagnostics measure exactly that ceiling. Worth knowing when
// reading a bandwidth-limited session: it is the fixed tax the video ladder is
// trying to fit underneath, and it does not shed under congestion the way video
// does. Lowering it is a listening decision, not a bug fix (48k was tried and
// judged too low), so it stays where it was tuned.
const MICROPHONE_BITRATE_BPS = 64_000;

/**
 * The session's audio: publishing the microphone, its processing preferences,
 * where remote playback goes, and the remote-audio state (deafen, per-person
 * volume) that has to outlive the RemoteMediaHandler rebuilt on every room.
 */
export class SessionAudio {
  private desiredMicEnabled = false;
  // Desired remote-audio state, owned by the manager rather than the
  // RemoteMediaHandler, which is discarded and rebuilt on every reconnect.
  private desiredDeafened = false;
  private readonly remoteAudioPreferences = new Map<string, RemoteParticipantAudioPreference>();
  // Track whose codecs were already logged, and the one retry for a sender
  // that has not negotiated yet (single peer connection mode).
  private micCodecLoggedSid: string | null = null;
  private micCodecRetryTimer: ReturnType<typeof setTimeout> | null = null;
  // The Hands-Free endpoint the user was last told about, so a device change
  // that lands on the same one does not repeat it.
  private handsFreeWarnedLabel: string | null = null;
  // Bumped by every output-device resolution; only the latest one applies.
  private outputDeviceGeneration = 0;

  public constructor(private readonly ctx: SessionContext) {}

  /** Seeds a new room's RemoteMediaHandler with the user's actual preferences. */
  public seedRemoteMedia(): void {
    const handler = this.ctx.remoteMediaHandler;
    if (!handler) {
      return;
    }
    handler.setMasterVolume(
      this.ctx.audioProcessingPreferences.masterVolume ??
        DEFAULT_AUDIO_PROCESSING_PREFERENCES.masterVolume,
    );
    handler.setVoiceLevelling(
      this.ctx.audioProcessingPreferences.voiceLevellingEnabled,
    );
    handler.setDeafened(this.desiredDeafened);
    for (const [participantId, preference] of this.remoteAudioPreferences) {
      this.applyRemoteParticipantAudioPreference(participantId, preference);
    }
  }

  /**
   * Prepare the microphone chain before there is a room to publish into.
   *
   * Called once when the session is created, so the first join does not pay for
   * the AudioContext, the worklet loads and the RNNoise compile on its critical
   * path. Safe to call repeatedly.
   */
  public warmUpMicrophoneChain(): Promise<void> {
    return this.ctx.microphoneController.warmUp(
      this.ctx.audioProcessingPreferences.enhancedNoiseSuppressionEnabled,
    );
  }

  public async setMicrophoneEnabled(enabled: boolean): Promise<void> {
    this.desiredMicEnabled = enabled;
    await this.applyMicrophoneState();
  }

  public setAudioProcessingPreferences(prefs: LiveKitAudioProcessingPreferences): void {
    void this.applyAudioProcessing(prefs);
  }

  public setDeafened(deafened: boolean): void {
    // Remember it here, not only in the handler: connect() throws the handler
    // away and builds a new one on every reconnect.
    this.desiredDeafened = deafened;
    this.ctx.remoteMediaHandler?.setDeafened(deafened);
  }

  private async applyAudioProcessing(prefs: LiveKitAudioProcessingPreferences): Promise<void> {
    const changed = 
      this.ctx.audioProcessingPreferences.enhancedNoiseSuppressionEnabled !== prefs.enhancedNoiseSuppressionEnabled ||
      this.ctx.audioProcessingPreferences.noiseSuppressionPreset !== prefs.noiseSuppressionPreset ||
      this.ctx.audioProcessingPreferences.selectedAudioInputDeviceId !== prefs.selectedAudioInputDeviceId;

    const masterVolumeChanged = this.ctx.audioProcessingPreferences.masterVolume !== prefs.masterVolume;
    const micVolumeChanged = this.ctx.audioProcessingPreferences.microphoneVolume !== prefs.microphoneVolume;

    this.ctx.audioProcessingPreferences = { ...prefs };

    // Apply master volume to all remote audio elements
    if (masterVolumeChanged && this.ctx.remoteMediaHandler) {
      this.ctx.remoteMediaHandler.setMasterVolume(prefs.masterVolume);
    }

    if (micVolumeChanged) {
      // One gain stage, inside the microphone processor chain. The meter reads
      // the published track, so it already sees this change — applying it a
      // second time on the way to the analyser is what made the local level bar
      // and the local speaking gate disagree with every other client.
      this.ctx.microphoneController.setMicrophoneGain(prefs.microphoneVolume);
    }

    if (changed && this.ctx.room?.localParticipant.isMicrophoneEnabled) {
      await this.ctx.microphoneController.refreshMicrophoneProcessing({
        participant: this.ctx.room.localParticipant,
        preferences: this.buildMicrophonePreferences(prefs),
        publishOptions: this.buildMicrophonePublishOptions(),
      });
    }

    this.ctx.remoteMediaHandler?.setVoiceLevelling(prefs.voiceLevellingEnabled);
    void this.applyOutputDevice();
  }

  public readonly handleDeviceChange = (): void => {
    void this.applyOutputDevice();
  };

  /**
   * Points remote playback at its device. Run for every new room, every
   * preference change and every device change: with no device picked, which
   * endpoint plays depends on the device list (audio-devices.ts), and a
   * headset plugged in mid-call changes it.
   */
  public async applyOutputDevice(): Promise<void> {
    const handler = this.ctx.remoteMediaHandler;
    if (!handler) {
      return;
    }

    const prefs = this.ctx.audioProcessingPreferences;
    const generation = ++this.outputDeviceGeneration;
    const choice = await resolvePlaybackDevice(
      prefs.selectedAudioOutputDeviceId,
      prefs.selectedAudioInputDeviceId,
    );
    // A later call (a newer preference, device list or room) owns the answer.
    if (
      generation !== this.outputDeviceGeneration ||
      handler !== this.ctx.remoteMediaHandler
    ) {
      return;
    }
    await handler.setAudioOutputDevice(choice.deviceId);

    if (choice.handsFree && choice.label !== this.handsFreeWarnedLabel) {
      this.handsFreeWarnedLabel = choice.label;
      logLiveKitDebug("stream-manager", "hands-free-output", {
        picked: Boolean(prefs.selectedAudioOutputDeviceId),
      });
      this.ctx.callbacks.onWarning?.(
        "Bluetooth kulaklık arama (Hands-Free) modunda: sesler telefon kalitesinde ve daha gecikmeli gelir. Kulaklığın mikrofonu yerine başka bir mikrofon kullanırsan kulaklık stereo moda geçer.",
      );
    }
  }

  public buildMicrophonePreferences(
    source: LiveKitAudioProcessingPreferences = this.ctx.audioProcessingPreferences,
  ): MicrophoneProcessingPreferences {
    return {
      enhancedNoiseSuppressionEnabled: source.enhancedNoiseSuppressionEnabled,
      echoCancellationEnabled: source.echoCancellationEnabled,
      noiseSuppressionPreset: source.noiseSuppressionPreset,
      selectedAudioInputDeviceId: source.selectedAudioInputDeviceId,
      microphoneVolume: source.microphoneVolume,
    };
  }

  public buildMicrophonePublishOptions(): TrackPublishOptions {
    return {
      dtx: true,
      red: true,
      // "high" is also livekit-client's default for audio; stated so that a
      // library default cannot quietly change it. Video encodings are left at
      // the browser's default, "low", which is already where they belong.
      audioPreset: { maxBitrate: MICROPHONE_BITRATE_BPS, priority: "high" },
    };
  }

  public async applyMicrophoneState(): Promise<void> {
    if (!this.ctx.room || this.ctx.videoOnly) return;
    await this.ctx.microphoneController.applyMicrophoneState({
      enabled: this.desiredMicEnabled,
      participant: this.ctx.room.localParticipant,
      preferences: this.buildMicrophonePreferences(),
      publishOptions: this.buildMicrophonePublishOptions(),
    });
    this.logMicrophoneCodec(true);
  }

  // Once per publish: the bandwidth analysis assumes Opus + RED + FEC + DTX,
  // and this records whether that is what actually got negotiated.
  private logMicrophoneCodec(retry: boolean): void {
    const publication = this.ctx.room?.localParticipant.getTrackPublication(Track.Source.Microphone);
    const sid = publication?.trackSid;
    if (!publication?.track || !sid || sid === this.micCodecLoggedSid) return;
    const summary = summarizeAudioCodecs(publication.track.sender?.getParameters().codecs);
    if (summary) {
      this.micCodecLoggedSid = sid;
      logLiveKitDebug("stream-manager", "mic-codec", summary);
    } else if (retry && this.micCodecRetryTimer === null) {
      this.micCodecRetryTimer = setTimeout(() => {
        this.micCodecRetryTimer = null;
        this.logMicrophoneCodec(false);
      }, 3000);
    }
  }

  public clearMicCodecState(): void {
    if (this.micCodecRetryTimer !== null) clearTimeout(this.micCodecRetryTimer);
    this.micCodecRetryTimer = null;
    this.micCodecLoggedSid = null;
  }

  public setRemoteParticipantAudioPreference(identity: string, pref: RemoteParticipantAudioPreference): void {
    // Remember it, so a reconnect can re-apply it to the fresh handler.
    this.remoteAudioPreferences.set(identity, pref);
    this.applyRemoteParticipantAudioPreference(identity, pref);
  }

  private applyRemoteParticipantAudioPreference(
    identity: string,
    pref: RemoteParticipantAudioPreference,
  ): void {
    if (!this.ctx.remoteMediaHandler) {
      return;
    }

    this.ctx.remoteMediaHandler.setParticipantVolume(identity, pref.volumePercent / 100);
    this.ctx.remoteMediaHandler.setParticipantMuted(identity, pref.muted);

    // Screen share audio controls
    if (pref.screenAudioMuted !== undefined) {
      this.ctx.remoteMediaHandler.setScreenAudioMuted(identity, pref.screenAudioMuted);
    }
    if (pref.screenAudioVolumePercent !== undefined) {
      this.ctx.remoteMediaHandler.setScreenAudioVolume(identity, pref.screenAudioVolumePercent);
    }
  }

  public async refreshMicrophoneProcessing(): Promise<void> {
    if (!this.ctx.room || this.ctx.videoOnly) return;
    await this.ctx.microphoneController.refreshMicrophoneProcessing({
      participant: this.ctx.room.localParticipant,
      preferences: this.buildMicrophonePreferences(),
      publishOptions: this.buildMicrophonePublishOptions(),
    });
  }
}
