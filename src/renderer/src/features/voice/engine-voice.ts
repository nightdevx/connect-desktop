import {
  HANDS_FREE_TEXT,
  liveKitConnectRequest as voiceConnectRequest,
} from "@/features/livekit";
import { logLiveKitDebug } from "@/services/debug-log";
import type { ActiveNoiseSuppressionMode } from "@/features/voice-processing";
import type { VoiceBridgeEvent, VoiceEngineSnapshot, VoiceRoomRef } from "@shared/voice-engine-bridge";
import type {
  VoiceConnectionEvent,
  VoiceDeviceError,
  VoiceDevicesEvent,
  VoiceDeviceStateEvent,
  VoiceEndedEvent,
  VoiceRoomEvent,
  VoiceServerErrorEvent,
} from "@shared/voice-engine-protocol";
import {
  FINAL_ENDS,
  MICROPHONE_ERROR_TEXT,
  commandKey,
  memberId,
  toCommands,
  toVoiceMembers,
  toVoiceQuality,
  toVoiceStats,
  type VoiceWishes,
} from "./engine-voice-mapping";
import type {
  VoiceAudioPreferences,
  VoiceConnectionQuality,
  VoiceConnectRequest,
  VoiceCredentials,
  VoiceMemberMap,
  VoiceParticipantAudio,
  VoiceSession,
  VoiceSessionEvents,
} from "./voice-session";

// Voice over our own engine, which main owns (voice-engine-bridge.ts). The
// engine brings a lost connection back by itself and main a crashed engine;
// here that is one room that stays, until `ended` or `roomLost` says otherwise.

/** A drop the engine repairs sooner is not shown, like a signal blip in LiveKit. */
const DROP_SHOWN_AFTER_MS = 1_000;

/** The backend switches a microphone off by taking the right to speak and giving it back at once. */
const SWITCHED_OFF_WITHIN_MS = 2_000;

/** How long expectRoomChange holds, as in stream-manager.ts. */
const ROOM_CHANGE_WINDOW_MS = 15_000;

/** After these the server does not let this user in, however often it is asked. */
const JOIN_REFUSED = new Set(["not_allowed", "room_full", "version_mismatch"]);

/** One room, from the wish to enter it until it is left. */
interface Stay {
  roomId: string;
  ref: VoiceRoomRef;
  entry: Promise<void>;
  resolveEntry: () => void;
  rejectEntry: (error: Error) => void;
  entered: boolean;
  /** The engine has turned to this room: an `ended` before that is about the one before. */
  started: boolean;
  switching: boolean;
  room: VoiceRoomEvent | null;
  /** Loudest first, as the engine names them. */
  speakers: string[];
  quality: Record<string, VoiceConnectionQuality>;
  dropTimer: ReturnType<typeof setTimeout> | null;
  dropShown: boolean;
  inputError: VoiceDeviceError | null;
}

const createStay = (roomId: string, ref: VoiceRoomRef): Stay => {
  let resolveEntry = (): void => undefined;
  let rejectEntry = (_error: Error): void => undefined;
  const entry = new Promise<void>((resolve, reject) => {
    resolveEntry = resolve;
    rejectEntry = reject;
  });
  // An adopted room has nobody waiting for it.
  entry.catch(() => undefined);
  return {
    roomId,
    ref,
    entry,
    resolveEntry,
    rejectEntry,
    entered: false,
    started: false,
    switching: false,
    room: null,
    speakers: [],
    quality: {},
    dropTimer: null,
    dropShown: false,
    inputError: null,
  };
};

export interface EngineVoice extends VoiceSession {
  /**
   * Takes over the room main kept running through a page reload, muted and
   * deafened as it is there. Call it right after voiceEngineAttach answered.
   * Returns the room's id as connect() takes it, or null when there is none.
   */
  adopt(snapshot: VoiceEngineSnapshot): string | null;
}

class EngineVoiceSession implements EngineVoice {
  private stay: Stay | null = null;
  private unsubscribe: (() => void) | null = null;
  private roomChangeExpectedUntil = 0;
  /** Since when a moderator has this user's microphone. */
  private silencedAt: number | null = null;

  private readonly wishes: VoiceWishes = {
    micEnabled: false,
    deafened: false,
    preferences: null,
    participants: new Map(),
  };
  /** What the engine was last told, by commandKey. */
  private readonly sent = new Map<string, string>();

  private members: VoiceMemberMap = {};
  private noiseMode: ActiveNoiseSuppressionMode = "none";
  private devices: VoiceDevicesEvent | null = null;
  private output: VoiceDeviceStateEvent | null = null;
  /** Until the user leaves: neither a rejoin nor another room says it again. */
  private readonly warnedInputErrors = new Set<VoiceDeviceError>();
  private handsFreeWarnedId: string | null = null;

  public constructor(private readonly events: VoiceSessionEvents) {}

  public connect(
    roomId: string,
    credentials: VoiceCredentials,
    request: VoiceConnectRequest = voiceConnectRequest("unspecified"),
  ): Promise<void> {
    if (credentials.provider !== "ses") {
      return Promise.reject(new Error(`not a voice engine room: ${credentials.provider}`));
    }
    const previous = this.stay;
    if (previous?.roomId === roomId) {
      this.logRequest(roomId, request, previous.entered ? "noop-alive" : "joined-in-flight");
      return previous.entry;
    }

    if (previous) {
      this.release(previous);
      previous.resolveEntry();
    }
    const stay = createStay(roomId, credentials.room);
    this.begin(stay);
    this.logRequest(roomId, request, previous ? "replaced-room" : "new-room");
    this.events.onConnectionStateChanged("connecting", { expected: false });
    void this.enter(stay);
    return stay.entry;
  }

  public adopt(snapshot: VoiceEngineSnapshot): string | null {
    const ref = snapshot.room;
    if (!ref || this.stay) {
      return null;
    }
    const stay = createStay(ref.kind === "call" ? `call_${ref.id}` : ref.id, ref);
    this.wishes.micEnabled = !snapshot.muted;
    this.wishes.deafened = snapshot.deafened;
    this.begin(stay);
    this.devices = snapshot.devices;
    stay.started = true;
    // The page before this one has said it already.
    if (snapshot.input?.error) {
      this.warnedInputErrors.add(snapshot.input.error);
    }
    this.events.onConnectionStateChanged("connecting", { expected: false });
    if (snapshot.members) {
      this.onRoom(stay, snapshot.members);
    }
    for (const event of [snapshot.speakers, snapshot.connection, snapshot.input, snapshot.output]) {
      if (event) {
        this.onEvent(event);
      }
    }
    void this.sendWishes();
    return stay.roomId;
  }

  public async disconnect(): Promise<void> {
    const stay = this.stay;
    this.stay = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.warnedInputErrors.clear();
    if (stay) {
      this.release(stay);
      stay.resolveEntry();
    }
    this.events.onRoomEnded();
    if (stay) {
      this.events.onConnectionStateChanged("disconnected", { expected: true });
      await this.leaveEngineRoom();
    }
  }

  public isRoomAliveFor(roomId: string): boolean {
    return this.stay?.roomId === roomId;
  }

  public expectRoomChange(): void {
    this.roomChangeExpectedUntil = Date.now() + ROOM_CHANGE_WINDOW_MS;
  }

  public async setMicrophoneEnabled(enabled: boolean): Promise<void> {
    this.wishes.micEnabled = enabled;
    const stay = this.stay;
    if (stay && !enabled) {
      // Or the ring would light again on unmuting, before a word is said.
      stay.speakers = stay.speakers.filter((userId) => userId !== stay.room?.you);
    }
    this.publishMembers();
    this.warnAboutInput();
    const failed = await this.sendWishes();
    // Before the room is entered it is sent again; the entry reports trouble.
    if (failed.includes("setMuted") && stay?.entered && stay === this.stay) {
      throw new Error("the voice engine did not take the microphone state");
    }
  }

  public setDeafened(deafened: boolean): void {
    this.wishes.deafened = deafened;
    this.publishMembers();
    void this.sendWishes();
  }

  public setParticipantAudio(userId: string, audio: VoiceParticipantAudio): void {
    this.wishes.participants.set(userId, audio);
    void this.sendWishes();
  }

  public setAudioPreferences(preferences: VoiceAudioPreferences): void {
    this.wishes.preferences = preferences;
    this.publishNoiseMode();
    void this.sendWishes();
  }

  // The engine changes its processing without a gap and is warm on its own.
  public refreshMicrophone(): Promise<void> {
    return Promise.resolve();
  }

  public warmUp(): Promise<void> {
    return Promise.resolve();
  }

  // --- entering and leaving --------------------------------------------------

  private begin(stay: Stay): void {
    this.stay = stay;
    // Everything again for every room, as LiveKit's voice does: the settings'
    // microphone test and a new engine may have changed it since.
    this.sent.clear();
    this.unsubscribe ??= window.desktopApi.onVoiceEngineEvent((event) => this.onEvent(event));
    const { preferences } = this.wishes;
    this.events.onRoomStarted(
      stay.roomId,
      preferences
        ? {
            prefs: {
              // Video is LiveKit's; whoever owns it fills these two in.
              videoCodec: "none",
              hardwareAcceleration: false,
              enhancedNoiseSuppression: preferences.enhancedNoiseSuppressionEnabled,
              noiseSuppressionPreset: preferences.noiseSuppressionPreset,
              echoCancellation: preferences.echoCancellationEnabled,
              microphoneVolumePct: preferences.microphoneVolume,
              masterVolumePct: preferences.masterVolume,
            },
          }
        : {},
    );
  }

  private async enter(stay: Stay): Promise<void> {
    const api = window.desktopApi;
    // Handed over before the join, so the room starts with them.
    void this.sendWishes();
    try {
      const attached = await api.voiceEngineAttach();
      if (stay !== this.stay) {
        return;
      }
      if (!attached.ok || !attached.data) {
        throw new Error(attached.error?.message ?? "voice engine not available");
      }
      this.devices = attached.data.devices;
      // Not told again when the devices stay open from one room to the next.
      if (attached.data.input) {
        this.onEvent(attached.data.input);
      }
      const joined = await api.voiceEngineJoin(stay.ref);
      if (!joined.ok) {
        throw new Error(joined.error?.message ?? "voice engine did not take the join");
      }
    } catch (error) {
      if (stay === this.stay) {
        this.lose("disconnected", error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  /** Forgets what belonged to a room that is over or being replaced. */
  private release(stay: Stay): void {
    if (stay.dropTimer !== null) {
      clearTimeout(stay.dropTimer);
    }
    this.members = {};
    this.devices = null;
    this.output = null;
    this.events.onMembersChanged({});
    this.events.onSpeakingChanged([]);
    this.setNoiseMode("none");
  }

  /** The room is gone without this user having left it. */
  private lose(state: "disconnected" | "closed", error: Error): void {
    const stay = this.stay;
    if (!stay) {
      return;
    }
    this.stay = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.release(stay);
    logLiveKitDebug("session", "voice-room-lost", { state, reason: error.message });
    this.events.onConnectionStateChanged(state, { expected: false });
    stay.rejectEntry(error);
  }

  private async leaveEngineRoom(): Promise<void> {
    try {
      await window.desktopApi.voiceEngineLeave();
    } catch {
      // Main is gone, and the engine with it.
    }
  }

  /** Whether the end is the move somebody announced with expectRoomChange. */
  private takeExpectedRoomChange(stay: Stay): boolean {
    if (!stay.entered || Date.now() >= this.roomChangeExpectedUntil) {
      return false;
    }
    this.roomChangeExpectedUntil = 0;
    return true;
  }

  // --- events ----------------------------------------------------------------

  private onEvent(event: VoiceBridgeEvent): void {
    const stay = this.stay;
    if (!stay) {
      return;
    }
    switch (event.type) {
      case "connection":
        return this.onConnection(stay, event);
      case "room":
        return this.onRoom(stay, event);
      case "speakers":
        if (stay.entered) {
          stay.speakers = event.userIds;
          this.publishSpeaking();
        }
        return;
      case "ended":
        return this.onEnded(stay, event);
      case "roomLost":
        if (event.room.kind === stay.ref.kind && event.room.id === stay.ref.id) {
          this.lose(
            this.takeExpectedRoomChange(stay) ? "closed" : "disconnected",
            new Error(`voice room lost: ${event.reason}`),
          );
        }
        return;
      case "serverError":
        return this.onServerError(stay, event);
      case "stats":
        if (stay.entered) {
          this.events.onStats(toVoiceStats(event));
        }
        return;
      case "devices":
        this.devices = event;
        return this.warnAboutHandsFree();
      case "deviceState":
        if (event.direction === "input") {
          stay.inputError = event.state === "failed" ? (event.error ?? "other") : null;
          return this.warnAboutInput();
        }
        this.output = event;
        return this.warnAboutHandsFree();
      default:
    }
  }

  private onConnection(stay: Stay, { state }: VoiceConnectionEvent): void {
    if (!stay.entered) {
      stay.started ||= state === "connecting" || state === "switching";
      stay.switching ||= state === "switching";
      return;
    }
    if (state === "joined") {
      if (stay.dropTimer !== null) {
        clearTimeout(stay.dropTimer);
        stay.dropTimer = null;
      }
      if (stay.dropShown) {
        stay.dropShown = false;
        this.events.onConnectionStateChanged("connected", { expected: false });
      }
      // What could not be sent while the engine was away.
      void this.sendWishes();
    } else if (state !== "switching" && stay.dropTimer === null && !stay.dropShown) {
      stay.dropTimer = setTimeout(() => {
        stay.dropTimer = null;
        stay.dropShown = true;
        this.events.onConnectionStateChanged("reconnecting", { expected: false });
      }, DROP_SHOWN_AFTER_MS);
    }
  }

  private onRoom(stay: Stay, event: VoiceRoomEvent): void {
    // The old room is still told until the new one answers.
    if (event.roomId !== stay.ref.id) {
      return;
    }
    const couldSpeak = this.canSpeak(stay);
    stay.room = event;
    const canSpeak = this.canSpeak(stay);

    if (!stay.entered) {
      stay.entered = true;
      // Arriving is the end of a move: a later drop of this room is a real one.
      this.roomChangeExpectedUntil = 0;
      this.events.onConnectionStateChanged("connected", { expected: false });
      this.publishNoiseMode();
    }
    // The first word about it is how the room was entered, not a decision.
    if (couldSpeak !== null && canSpeak !== null && canSpeak !== couldSpeak) {
      if (canSpeak && this.silencedAt !== null && Date.now() - this.silencedAt < SWITCHED_OFF_WITHIN_MS) {
        this.events.onMicrophoneSwitchedOff();
      } else {
        this.events.onMicrophonePermissionChanged(canSpeak);
      }
      this.silencedAt = canSpeak ? null : Date.now();
    }

    this.publishMembers();
    for (const member of event.members) {
      const id = memberId(stay.roomId, member);
      const quality = toVoiceQuality(member.quality);
      if (stay.quality[id] !== quality) {
        stay.quality[id] = quality;
        this.events.onConnectionQualityChanged(id, quality);
      }
    }
    // The music bot's volume needs the id it has here.
    void this.sendWishes();
    stay.resolveEntry();
  }

  private onEnded(stay: Stay, { reason, next }: VoiceEndedEvent): void {
    if (!stay.entered && !stay.started) {
      return;
    }
    const error = new Error(`voice room ended: ${reason}`);
    if (this.takeExpectedRoomChange(stay)) {
      this.lose("closed", error);
      return;
    }
    const text = FINAL_ENDS[reason];
    if (text) {
      this.events.onWarning(text);
    }
    this.lose(text !== undefined || next === "stop" ? "closed" : "disconnected", error);
  }

  private onServerError(stay: Stay, { code }: VoiceServerErrorEvent): void {
    logLiveKitDebug("session", "voice-server-error", { code });
    if (stay.entered || !stay.started) {
      return;
    }
    // A refused switch leaves the engine in the old room, which the UI has left.
    // bad_ticket is not a refusal: main gets a new one.
    if (JOIN_REFUSED.has(code) || (stay.switching && code !== "bad_ticket")) {
      void this.leaveEngineRoom();
      this.lose("disconnected", new Error(`voice server refused the join: ${code}`));
    }
  }

  // --- what the UI is told ---------------------------------------------------

  private canSpeak(stay: Stay): boolean | null {
    return stay.room?.members.find((member) => member.userId === stay.room?.you)?.canSpeak ?? null;
  }

  private publishMembers(): void {
    const stay = this.stay;
    if (!stay?.room) {
      return;
    }
    const next = toVoiceMembers(stay.roomId, stay.room, this.wishes);
    // A room event also comes for a change nobody shows, and every new map
    // renders every tile.
    if (JSON.stringify(next) !== JSON.stringify(this.members)) {
      this.members = next;
      this.events.onMembersChanged(next);
    }
    this.publishSpeaking();
  }

  // The engine names everyone who talks, also the ones this user muted for
  // themselves and while deafened. A closed microphone puts the ring out at
  // once instead of after the engine's hold.
  private publishSpeaking(): void {
    const stay = this.stay;
    if (!stay?.room) {
      return;
    }
    const talking = new Set(stay.speakers);
    this.events.onSpeakingChanged(
      stay.room.members
        .filter((member) => talking.has(member.userId))
        .map((member) => memberId(stay.roomId, member))
        .filter((id) => this.members[id]?.microphone.published && !this.members[id].microphone.muted)
        .sort(),
    );
  }

  private publishNoiseMode(): void {
    if (this.stay?.entered) {
      this.setNoiseMode(this.wishes.preferences?.enhancedNoiseSuppressionEnabled ? "processor" : "none");
    }
  }

  private setNoiseMode(mode: ActiveNoiseSuppressionMode): void {
    if (mode !== this.noiseMode) {
      this.noiseMode = mode;
      this.events.onNoiseSuppressionModeChanged(mode);
    }
  }

  // Only somebody who wants to talk needs to hear about the microphone; the
  // engine keeps trying either way.
  private warnAboutInput(): void {
    const stay = this.stay;
    if (!stay?.inputError || !this.wishes.micEnabled || this.warnedInputErrors.has(stay.inputError)) {
      return;
    }
    this.warnedInputErrors.add(stay.inputError);
    this.events.onWarning(MICROPHONE_ERROR_TEXT[stay.inputError]);
  }

  private warnAboutHandsFree(): void {
    const id = this.output?.state === "open" ? this.output.device : null;
    if (
      id !== null &&
      id !== this.handsFreeWarnedId &&
      this.devices?.outputs.find((device) => device.id === id)?.handsFree
    ) {
      this.handsFreeWarnedId = id;
      this.events.onWarning(HANDS_FREE_TEXT);
    }
  }

  // --- what the engine is told -----------------------------------------------

  /** Sends what changed since it was last sent; returns the kinds that failed. */
  private async sendWishes(): Promise<string[]> {
    const stay = this.stay;
    if (!stay) {
      return [];
    }
    const failed: string[] = [];
    await Promise.all(
      toCommands(this.wishes, stay.roomId, stay.room).map(async (command) => {
        const key = commandKey(command);
        const value = JSON.stringify(command);
        if (this.sent.get(key) === value) {
          return;
        }
        this.sent.set(key, value);
        const ok = await window.desktopApi.voiceEngineCommand(command).then(
          (result) => result.ok,
          () => false,
        );
        if (!ok) {
          failed.push(key);
          if (this.sent.get(key) === value) {
            this.sent.delete(key);
          }
        }
      }),
    );
    return failed;
  }

  private logRequest(
    lobbyId: string,
    { trigger }: VoiceConnectRequest,
    outcome: "noop-alive" | "joined-in-flight" | "new-room" | "replaced-room",
  ): void {
    logLiveKitDebug("session", "connect-request", { lobbyId, trigger, outcome, previousState: null });
  }
}

/** Voice over our own engine, for the rooms the backend gives to it. */
export const createEngineVoice = (events: VoiceSessionEvents): EngineVoice =>
  new EngineVoiceSession(events);
