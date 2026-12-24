import {
  CALL_E2EE_ATTRIBUTE,
  EMPTY_MEDIA_STATS,
  createCallKeys,
  followCallAttributes,
  liveKitConnectRequest,
  type CallKeys,
  type LiveKitVideoSession,
  type VideoPublishPreferences,
} from "@/features/livekit";
import type { DesktopResult, LiveKitTokenPayload } from "@shared/desktop-api-types";
import {
  VOICE_ATTRIBUTE,
  type MediaSession,
  type MediaSessionRequest,
  type VoiceBridgeEvent,
  type VoiceEngineSnapshot,
  type VoicePageCommand,
  type VoiceRoomRef,
} from "@shared/voice-engine-bridge";
import type { VoiceRoomEvent, VoiceRoomMember } from "@shared/voice-engine-protocol";
import type { EngineVoice } from "./engine-voice";
import type { LiveKitVideoEvents, LiveKitVideoLink } from "./livekit-voice";
import { createVideoLink } from "./video-link";
import type {
  VoiceAudioPreferences,
  VoiceConnectionState,
  VoiceConnectRequest,
  VoiceCredentials,
  VoiceMemberMap,
  VoiceParticipantAudio,
  VoiceSession,
  VoiceSessionEvents,
} from "./voice-session";
import { createWatchPresence } from "./watch-presence";

// One VoiceSession over the two voice systems. A room is on LiveKit or on the
// own voice server ("ses", in the engine main runs), the backend decides which,
// and may change its mind while the room is running. The UI sees one session
// either way:
//
// - a wish (microphone, deafen, volumes, devices) goes to both, so a change of
//   system loses none. Only the active one has the microphone or plays voices.
// - events come from the active one only.
// - a change is told by the lobby stream, by the engine's `ended` and by main's
//   `roomLost`. The first one starts it, and the backend is asked before
//   anything is torn down, so a word that is late or wrong changes nothing.
// - what a system restores by itself is its own business. A change that fails
//   is reported as a drop, and the workspace's rejoin chain does the rest.
//
// In a ses room LiveKit still carries cameras and old-style screen shares, and
// is connected only while there are any (video-link.ts).
//
// A 1:1 call (`call_<id>`) is such a room too, encrypted end to end. While it is
// or was on the own voice server its keys are here, one pair for the call: the
// engine and LiveKit both get the key, and the safety code stays when a camera
// or a change of system brings LiveKit in. A call that never was there has its
// keys in LiveKit's session (call-e2ee.ts).

type Provider = VoiceCredentials["provider"];

export interface VoiceBridge {
  attach: () => Promise<DesktopResult<VoiceEngineSnapshot>>;
  onEvent: (listener: (event: VoiceBridgeEvent) => void) => () => void;
  command: (command: VoicePageCommand) => Promise<DesktopResult<unknown>>;
  createMediaSession: (request: MediaSessionRequest) => Promise<DesktopResult<MediaSession>>;
  createLiveKitToken: (payload: {
    room: string;
    videoOnly?: boolean;
  }) => Promise<DesktopResult<LiveKitTokenPayload>>;
}

export interface VoiceSwitchDeps {
  userId: string;
  events: VoiceSessionEvents;
  videoEvents: LiveKitVideoEvents;
  bridge: VoiceBridge;
  createLiveKit: (
    events: VoiceSessionEvents,
    videoEvents: LiveKitVideoEvents,
  ) => { voice: VoiceSession; video: LiveKitVideoSession; link: LiveKitVideoLink };
  createEngine: (events: VoiceSessionEvents) => EngineVoice;
  /** The page's own sound through the engine (services/page-sound.ts). */
  pageSound: { start: () => unknown; stop: () => void };
  /** The page was reloaded in this room, and its voice is still running. */
  onAdopted: (room: AdoptedVoiceRoom) => void;
}

export interface AdoptedVoiceRoom {
  roomId: string;
  micEnabled: boolean;
  headphoneEnabled: boolean;
}

/** A room as the lobby list has it. */
export interface RoomVoice {
  id: string;
  voiceProvider?: string;
  voiceEpoch?: number;
}

/** A roster row, as far as it says that somebody shares a screen. */
export interface RosterShare {
  userId: string;
  screenSharing: boolean;
  screenProvider?: string;
}

export interface VoiceSwitch {
  voice: VoiceSession;
  video: LiveKitVideoSession;
  /** Asks the backend which system carries the room's voice, and for the way in. */
  requestCredentials: (roomId: string) => Promise<VoiceCredentials>;
  roomsTold: (rooms: RoomVoice[]) => void;
  rosterTold: (roomId: string, members: RosterShare[]) => void;
  /** The other side answered: which system carries the call. The caller may be on the other one. */
  callTold: (call: RoomVoice) => void;
  /** The call ended without this side hanging up; its voice goes with it. */
  callOver: (roomId: string) => void;
  dispose: () => Promise<void>;
}

const ASK_RETRY_DELAYS_MS = [500, 1_000];

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const ignore = (): void => undefined;

const deferred = (): { promise: Promise<void>; resolve: () => void } => {
  let resolve: () => void = ignore;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const CALL_PREFIX = "call_";
const isCall = (roomId: string): boolean => roomId.startsWith(CALL_PREFIX);
/** How the backend, main and the engine name the room. */
const refOf = (roomId: string): VoiceRoomRef =>
  isCall(roomId) ? { kind: "call", id: roomId.slice(CALL_PREFIX.length) } : { kind: "room", id: roomId };

const sameSet = (left: Set<string>, right: Set<string>): boolean =>
  left.size === right.size && [...left].every((entry) => right.has(entry));

export const createVoiceSwitch = (deps: VoiceSwitchDeps): VoiceSwitch => {
  const { events, bridge, videoEvents, pageSound } = deps;

  let active: Provider = "livekit";
  // The room the voice is in or on its way to, also while it is down.
  let room: string | null = null;
  let available = false;
  let disposed = false;

  // Counts every connect, change and leave; an older one stands back when it moved.
  let turn = 0;
  let change: Promise<void> | null = null;
  let changePhase: "asking" | "entering" = "asking";
  let changeStarted = deferred();
  let superseded = deferred();
  /** Between the two systems, when neither can answer for the room. */
  let handover = false;
  /** The system before, on its way out. Nothing is entered before it is gone. */
  let leaving: Promise<unknown> | null = null;
  // The active system is finished and says so; the user is not to hear of it.
  let hushed = false;

  const told = new Map<string, { provider: Provider; epoch: number }>();
  let asked: { roomId: string; epoch: number } | null = null;
  /** Words up to this epoch are older than what this page already acted on. */
  let knownEpoch = 0;
  /** The room the page asked the way in for last; null once it left. */
  let wanted: string | null = null;
  /** The call that ended last. Its way in may still have been asked for then. */
  let overCall: string | null = null;
  /** The voice server cannot be reached for this room. */
  let unreachableRoom: string | null = null;

  const wishes = {
    microphone: null as boolean | null,
    deafened: null as boolean | null,
    preferences: null as VoiceAudioPreferences | null,
    people: new Map<string, VoiceParticipantAudio>(),
  };

  let lastState: VoiceConnectionState = "disconnected";
  let diagnosticsOpen = false;
  let voiceMembers: VoiceMemberMap = {};
  let videoMembers: VoiceMemberMap = {};
  let videoPreferences: VideoPublishPreferences | null = null;

  /** In the ses room: from here on its attributes and messages work. */
  let joined = false;
  let speakerOpen = false;
  const local = { camera: false, screen: false };
  /** What the others were told about them; null: maybe on. */
  const shown: Record<keyof typeof local, boolean | null> = { camera: false, screen: false };
  /** The others with a camera on, or about to be. */
  let cameras = new Set<string>();
  /** The others with an old-style screen share. */
  let sharers = new Set<string>();
  /** Everybody else in the ses room. */
  let others: VoiceRoomMember[] = [];
  /** Of the call this page is in, from its first entry to the own voice server until it is left. */
  let callKeys: CallKeys | null = null;
  let stopCallAttributes = ignore;

  // Neither call does anything twice. It ends by itself with a crashed engine,
  // whose return tells its connection and its speaker again.
  const syncPageSound = (): void => {
    if (joined && speakerOpen) {
      void pageSound.start();
    } else {
      pageSound.stop();
    }
  };

  const setJoined = (next: boolean): void => {
    if (next !== joined) {
      joined = next;
      syncPageSound();
      stopCallAttributes();
      stopCallAttributes =
        joined && room !== null && isCall(room)
          ? followCallAttributes({
              localParticipant: {
                setAttributes: async (set) => void (await bridge.command({ type: "setAttributes", set })),
              },
            })
          : ignore;
    }
  };

  // --- what the active system says -------------------------------------------

  const emitMembers = (): void => {
    if (active === "livekit") {
      events.onMembersChanged(voiceMembers);
      return;
    }
    // Who is there is the voice's to say. A camera is known from its attribute
    // and an old-style share from the roster, both before LiveKit is connected.
    events.onMembersChanged(
      Object.fromEntries(
        Object.entries(voiceMembers).map(([userId, member]) => [
          userId,
          {
            ...member,
            cameraEnabled: member.cameraEnabled || videoMembers[userId]?.cameraEnabled === true,
            screenAvailable:
              member.screenAvailable || sharers.has(userId) || videoMembers[userId]?.screenAvailable === true,
          },
        ]),
      ),
    );
  };

  const setState = (state: VoiceConnectionState, expected: boolean): void => {
    lastState = state;
    events.onConnectionStateChanged(state, { expected });
  };

  const eventsOf = (provider: Provider): VoiceSessionEvents => {
    const heard = (): boolean => active === provider && !hushed;
    return {
      onMembersChanged: (members) => {
        if (heard()) {
          voiceMembers = members;
          emitMembers();
        } else if (provider === "livekit" && active === "ses") {
          videoMembers = members;
          emitMembers();
        }
      },
      onSpeakingChanged: (userIds) => {
        if (heard()) events.onSpeakingChanged(userIds);
      },
      onConnectionStateChanged: (state, { expected }) => {
        const over = state === "disconnected" || state === "closed";
        if (provider === "livekit" && active === "ses") {
          if (over && !expected) link.dropped();
          return;
        }
        // A change of system is no news for the user while it goes well.
        if (!heard() || (change && (state === "connecting" || state === "reconnecting"))) {
          return;
        }
        if (provider === "ses" && over) {
          setJoined(false);
          if (state === "closed" && room !== null) {
            // The end, as when LiveKit closes its room: camera and share too.
            link.leave();
            void liveKit.link.standDown(room, false);
          }
        }
        setState(state, expected);
      },
      onConnectionQualityChanged: (userId, quality) => {
        if (heard()) events.onConnectionQualityChanged(userId, quality);
      },
      onMicrophonePermissionChanged: (allowed) => {
        if (heard()) events.onMicrophonePermissionChanged(allowed);
      },
      onMicrophoneSwitchedOff: () => {
        if (heard()) events.onMicrophoneSwitchedOff();
      },
      onNoiseSuppressionModeChanged: (mode) => {
        if (heard()) events.onNoiseSuppressionModeChanged(mode);
      },
      onStats: (stats) => {
        if (heard()) events.onStats(stats);
      },
      // LiveKit's also in a ses room: what is left there is about cameras and shares.
      onWarning: (message) => {
        if (provider === "livekit" || heard()) events.onWarning(message);
      },
      onRoomStarted: (roomId, client) => {
        if (!heard()) {
          return;
        }
        diagnosticsOpen = true;
        events.onRoomStarted(
          roomId,
          provider === "ses" && client.prefs && videoPreferences
            ? {
                ...client,
                prefs: {
                  ...client.prefs,
                  videoCodec: videoPreferences.codec,
                  hardwareAcceleration: videoPreferences.hardwareAcceleration,
                },
              }
            : client,
          provider,
        );
      },
      onRoomEnded: () => {
        if (heard()) {
          diagnosticsOpen = false;
          events.onRoomEnded();
        }
      },
    };
  };

  // --- the two systems --------------------------------------------------------

  const liveKit = deps.createLiveKit(eventsOf("livekit"), {
    ...videoEvents,
    onScreenWatchersChanged: (watchers) => {
      if (active === "livekit") videoEvents.onScreenWatchersChanged?.(watchers);
    },
    // With the keys here LiveKit's session has nothing to say about them, nor
    // has the end of its connection.
    onCallEncryptionChanged: (state) => {
      if (active === "livekit" && !callKeys) videoEvents.onCallEncryptionChanged?.(state);
    },
    sharedCallKeys: (roomId) => (callKeys && roomId === CALL_PREFIX + callKeys.callId ? callKeys : null),
  });

  let engineSession: EngineVoice | null = null;
  // Made for the first ses room; whoever never enters one never has it.
  const engine = (): EngineVoice => {
    if (engineSession) {
      return engineSession;
    }
    const session = deps.createEngine(eventsOf("ses"));
    engineSession = session;
    if (wishes.preferences) session.setAudioPreferences(wishes.preferences);
    for (const [userId, audio] of wishes.people) session.setParticipantAudio(userId, audio);
    if (wishes.deafened !== null) session.setDeafened(wishes.deafened);
    if (wishes.microphone !== null) void session.setMicrophoneEnabled(wishes.microphone).catch(ignore);
    return session;
  };

  const isAlive = (roomId: string): boolean =>
    active === "livekit"
      ? liveKit.voice.isRoomAliveFor(roomId)
      : engineSession?.isRoomAliveFor(roomId) === true;

  // --- LiveKit in a ses room --------------------------------------------------

  const link = createVideoLink({
    open: async (roomId) => {
      const result = await bridge.createLiveKitToken({ room: roomId, videoOnly: true });
      if (!result.ok || !result.data) {
        throw new Error(result.error?.message ?? "no LiveKit token");
      }
      if (active !== "ses" || room !== roomId) {
        return;
      }
      const { serverUrl, token, iceServers } = result.data;
      await liveKit.link.connect(serverUrl, token, roomId, iceServers, liveKitConnectRequest("video-only"), true);
    },
    close: async (roomId) => {
      await liveKit.link.standDown(roomId, true);
      videoEvents.onMediaStats?.(EMPTY_MEDIA_STATS);
    },
    isOpen: (roomId) => liveKit.link.isRoomAliveFor(roomId),
  });

  const syncVideo = (): void => {
    if (active !== "ses" || !joined) {
      return;
    }
    // A room's roster tells of an old-style share; a call has none.
    for (const kind of room !== null && isCall(room) ? (["camera", "screen"] as const) : (["camera"] as const)) {
      if (local[kind] !== shown[kind]) {
        shown[kind] = local[kind];
        void bridge
          .command({ type: "setAttributes", set: { [VOICE_ATTRIBUTE[kind]]: local[kind] ? "1" : "" } })
          .catch(ignore);
      }
    }
    link.setWanted(local.camera || local.screen || cameras.size > 0 || sharers.size > 0);
  };

  const publish = async (kind: keyof typeof local, run: () => Promise<void>): Promise<void> => {
    local[kind] = true;
    // First, so that the others connect while this side still does.
    syncVideo();
    try {
      if (active === "ses") {
        await link.ensure();
        // Stopped while connecting: nothing may go out after that.
        if (!local[kind]) return;
      }
      await run();
    } catch (error) {
      local[kind] = false;
      syncVideo();
      throw error;
    }
  };

  const unpublish = async (kind: keyof typeof local, run: () => Promise<void>): Promise<void> => {
    local[kind] = false;
    try {
      await run();
    } finally {
      syncVideo();
    }
  };

  const presence = createWatchPresence({
    watched: () => liveKit.link.watchedScreens(),
    send: (topic, data, to) =>
      void bridge.command({ type: "roomMessage", topic, data, ...(to ? { to } : {}) }).catch(ignore),
    onChanged: (watchers) => videoEvents.onScreenWatchersChanged?.(watchers),
  });

  const onRoom = (event: VoiceRoomEvent): void => {
    if (active !== "ses" || room === null || event.roomId !== refOf(room).id) {
      return;
    }
    knownEpoch = Math.max(knownEpoch, event.epoch);
    presence.onRoom(event);
    others = event.members.filter((member) => member.userId !== event.you);
    const having = (key: string): Set<string> =>
      new Set(others.filter((member) => member.attributes[key] === "1").map((member) => member.userId));
    cameras = having(VOICE_ATTRIBUTE.camera);
    if (isCall(room)) {
      callKeys?.peerTold(others.map((member) => member.attributes[CALL_E2EE_ATTRIBUTE]).find(Boolean));
      const next = having(VOICE_ATTRIBUTE.screen);
      if (!sameSet(next, sharers)) {
        sharers = next;
        emitMembers();
      }
    }
    syncVideo();
  };

  // --- entering, changing, leaving --------------------------------------------

  const requestCredentials = async (roomId: string): Promise<VoiceCredentials> => {
    await attached;
    asked = { roomId, epoch: told.get(roomId)?.epoch ?? 0 };
    const withoutVoiceEngine = unreachableRoom === roomId;
    if (!(available || withoutVoiceEngine)) {
      const result = await bridge.createLiveKitToken({ room: roomId });
      if (!result.ok || !result.data) {
        throw new Error(result.error?.message ?? "Ses sunucusuna bağlanılamadı");
      }
      const { serverUrl, token, iceServers } = result.data;
      return { provider: "livekit", serverUrl, token, iceServers };
    }
    const ref = refOf(roomId);
    const result = await bridge.createMediaSession(
      withoutVoiceEngine ? { room: ref, withoutVoiceEngine } : { room: ref },
    );
    if (!result.ok || !result.data) {
      throw new Error(result.error?.message ?? "Ses sunucusuna bağlanılamadı");
    }
    if (result.data.provider === "ses") {
      return { provider: "ses", room: ref };
    }
    const { serverUrl, token, iceServers } = result.data.livekit;
    return { provider: "livekit", serverUrl, token, iceServers };
  };

  /** The engine's half of a call, before it enters: nothing is heard or sent without the key. */
  const prepareCall = async (mine: number, callId: string): Promise<void> => {
    if (!callKeys) {
      const keys = await createCallKeys(callId, (key, safetyCode) => {
        if (active === "ses") void bridge.command({ type: "setE2eeKey", key }).catch(ignore);
        videoEvents.onCallEncryptionChanged?.({ encrypted: true, safetyCode });
      });
      if (mine !== turn) {
        keys.dispose();
        return;
      }
      callKeys = keys;
      videoEvents.onCallEncryptionChanged?.({ encrypted: false, safetyCode: null });
    }
    const { publicKey, key } = callKeys;
    // The engine keeps a key beyond its room: null puts out the last call's.
    for (const command of [
      { type: "setE2eeKey", key: key() },
      { type: "setAttributes", set: { [CALL_E2EE_ATTRIBUTE]: publicKey } },
    ] satisfies VoicePageCommand[]) {
      const result = await bridge.command(command);
      if (mine !== turn) {
        return;
      }
      if (!result.ok) {
        throw new Error(result.error?.message ?? "the voice engine did not take the call's key");
      }
    }
  };

  const forgetCall = (): void => {
    if (!callKeys) {
      return;
    }
    callKeys.dispose();
    callKeys = null;
    void bridge.command({ type: "setE2eeKey", key: null }).catch(ignore);
    void bridge.command({ type: "setAttributes", set: { [CALL_E2EE_ATTRIBUTE]: "" } }).catch(ignore);
    videoEvents.onCallEncryptionChanged?.(null);
  };

  const leaveBehind = (work: Promise<unknown>[]): void => {
    const all: Promise<unknown> = Promise.allSettled([leaving, ...work]).then(() => {
      if (leaving === all) leaving = null;
    });
    leaving = all;
  };

  const enter = async (
    mine: number,
    roomId: string,
    credentials: VoiceCredentials,
    request?: VoiceConnectRequest,
  ): Promise<void> => {
    const changed = credentials.provider !== active;
    const sameRoom = room === roomId;
    const callId = isCall(roomId) ? refOf(roomId).id : null;
    // Between a call and any other room the engine leaves for real, or it would
    // take the attributes of the one into the other.
    const apart = !sameRoom && room !== null && (callId !== null || isCall(room));
    const epoch = asked?.roomId === roomId ? asked.epoch : 0;
    knownEpoch = sameRoom ? Math.max(knownEpoch, epoch) : epoch;
    room = roomId;
    active = credentials.provider;
    hushed = false;
    if (active === "livekit") {
      // The room has moved: the next one to enter it asks as usual.
      unreachableRoom = null;
    }

    if (!sameRoom) {
      forgetCall();
    }
    if (active === "livekit" && !changed && !leaving) {
      return liveKit.voice.connect(roomId, credentials, request);
    }

    if (!sameRoom) {
      sharers = new Set();
      local.camera = false;
      local.screen = false;
    }
    if (changed || !sameRoom) {
      link.leave();
      setJoined(false);
      cameras = new Set();
      others = [];
      videoMembers = {};
      if (active === "livekit") {
        leaveBehind([
          engineSession?.disconnect() ?? Promise.resolve(),
          ...(sameRoom ? [] : [liveKit.link.standDown(roomId, false)]),
        ]);
      } else {
        leaveBehind([
          liveKit.link.standDown(roomId, sameRoom),
          ...(apart && engineSession ? [engineSession.disconnect()] : []),
        ]);
      }
    }
    if (changed) {
      // As after any rebuilt room: what the next map holds is how things stand,
      // not news with a sound to it.
      voiceMembers = {};
      events.onMembersChanged({});
      events.onSpeakingChanged([]);
    }
    if (!joined) {
      presence.reset();
    }
    const calling = active === "ses" ? callId : null;
    if (leaving || calling !== null) {
      handover = true;
      try {
        // First out, then in: never two open microphones.
        while (leaving) await leaving;
        if (mine === turn && calling !== null) await prepareCall(mine, calling);
      } finally {
        if (mine === turn) handover = false;
      }
      if (mine !== turn) {
        return;
      }
    }

    if (credentials.provider === "livekit") {
      return liveKit.voice.connect(roomId, credentials, request);
    }
    link.enter(roomId);
    if (!joined) {
      // The attribute outlives a change of room, but not a lost session.
      shown.camera &&= null;
      shown.screen &&= null;
    }
    await engine().connect(roomId, credentials, request);
    if (mine === turn) {
      setJoined(true);
      syncVideo();
    }
  };

  /** Neither system has the room: a drop like any other, for the rejoin chain. */
  const giveUp = async (mine: number, roomId: string): Promise<void> => {
    hushed = true;
    setJoined(false);
    link.leave();
    leaveBehind([engineSession?.disconnect() ?? Promise.resolve(), liveKit.link.standDown(roomId, true)]);
    await leaving;
    if (mine === turn && lastState !== "disconnected") {
      voiceMembers = {};
      events.onMembersChanged({});
      events.onSpeakingChanged([]);
      setState("disconnected", false);
    }
  };

  const runChange = async (mine: number, roomId: string): Promise<void> => {
    let credentials: VoiceCredentials | null = null;
    for (let attempt = 0; credentials === null && attempt <= ASK_RETRY_DELAYS_MS.length; attempt += 1) {
      if (attempt > 0) await wait(ASK_RETRY_DELAYS_MS[attempt - 1]);
      if (mine !== turn) return;
      credentials = await requestCredentials(roomId).catch(() => null);
    }
    if (mine !== turn) {
      return;
    }
    if (credentials) {
      if (credentials.provider === active && !hushed && isAlive(roomId)) {
        // The word was wrong: the room is where this page has it.
        knownEpoch = Math.max(knownEpoch, asked?.epoch ?? 0);
        return;
      }
      changePhase = "entering";
      const over = superseded.promise;
      try {
        await Promise.race([
          enter(mine, roomId, credentials, liveKitConnectRequest("voice-system-change")),
          over,
        ]);
        return;
      } catch (error) {
        console.error("[voice] change of system failed:", error);
      }
      if (mine !== turn) return;
    }
    await giveUp(mine, roomId);
  };

  const supersede = (): number => {
    turn += 1;
    handover = false;
    superseded.resolve();
    superseded = deferred();
    return turn;
  };

  const startChange = (): void => {
    if (room === null || disposed) {
      return;
    }
    const mine = supersede();
    changePhase = "asking";
    const running: Promise<void> = runChange(mine, room).finally(() => {
      if (change === running) {
        change = null;
        followStream();
      }
    });
    change = running;
    changeStarted.resolve();
    changeStarted = deferred();
  };

  const hear = ({ id, voiceProvider, voiceEpoch }: RoomVoice): void => {
    told.set(id, { provider: voiceProvider === "ses" ? "ses" : "livekit", epoch: voiceEpoch ?? 0 });
  };

  /** Acts on the lobby stream's word about the room, if it is news. */
  const followStream = (): void => {
    const word = room === null ? undefined : told.get(room);
    if (!word || !available || change || handover || word.epoch <= knownEpoch) {
      return;
    }
    if (word.provider === active) {
      knownEpoch = word.epoch;
      return;
    }
    // Without a voice there is nothing to change: whoever brings it back asks.
    if (lastState !== "disconnected" && lastState !== "closed") {
      startChange();
    }
  };

  /** The engine is out of the room and stays out. */
  const engineLost = (): void => {
    hushed = true;
    setJoined(false);
    // Asking already: this is the second word of the same change.
    if (!change || changePhase === "entering") {
      startChange();
    }
  };

  const onBridgeEvent = (event: VoiceBridgeEvent): void => {
    switch (event.type) {
      case "available":
        available = event.available;
        return;
      case "room":
        onRoom(event);
        return;
      case "roomMessage":
        if (active === "ses") presence.onMessage(event);
        return;
      case "connection":
        if (event.state === "joined") syncPageSound();
        return;
      case "deviceState":
        if (event.direction === "output") {
          speakerOpen = event.state === "open";
          syncPageSound();
        }
        return;
      case "ended":
        if (active === "ses" && event.reason === "providerChanged") engineLost();
        return;
      case "roomLost":
        if (active === "ses" && room !== null && event.room.kind === refOf(room).kind && event.room.id === refOf(room).id) {
          if (event.reason === "unreachable") unreachableRoom = room;
          engineLost();
        }
        return;
      default:
    }
  };

  const adopt = (snapshot: VoiceEngineSnapshot, roomId: string): void => {
    room = roomId;
    active = "ses";
    wishes.microphone = !snapshot.muted;
    wishes.deafened = snapshot.deafened;
    void liveKit.voice.setMicrophoneEnabled(!snapshot.muted).catch(ignore);
    liveKit.voice.setDeafened(snapshot.deafened);
    link.enter(roomId);
    setJoined(true);
    // The page before may have had its camera on.
    shown.camera = null;
    engine().adopt(snapshot);
    if (snapshot.members) onRoom(snapshot.members);
    syncVideo();
    deps.onAdopted({ roomId, micEnabled: !snapshot.muted, headphoneEnabled: !snapshot.deafened });
  };

  // Before the engine session exists, so that this hears `ended` and `roomLost`
  // first and can keep what follows from the user.
  const stopListening = bridge.onEvent(onBridgeEvent);
  const attached: Promise<void> = bridge.attach().then(
    (result) => {
      if (disposed || !result.ok || !result.data) {
        return;
      }
      available = result.data.available;
      speakerOpen = result.data.output?.state === "open";
      // Main ends a call with its page, as LiveKit's ends with it.
      if (result.data.room?.kind === "room" && room === null) {
        adopt(result.data, result.data.room.id);
      }
    },
    // No voice engine here: every room is LiveKit's.
    ignore,
  );

  const disconnect = async (): Promise<void> => {
    const plain = active === "livekit" && !change && !leaving;
    const mine = supersede();
    change = null;
    room = null;
    link.leave();
    local.camera = false;
    local.screen = false;
    forgetCall();
    if (plain) {
      return liveKit.voice.disconnect();
    }
    setJoined(false);
    presence.reset();
    leaveBehind([engineSession?.disconnect() ?? Promise.resolve(), liveKit.voice.disconnect()]);
    await leaving;
    if (mine !== turn) {
      return;
    }
    active = "livekit";
    hushed = false;
    shown.camera = false;
    shown.screen = false;
    cameras = new Set();
    others = [];
    sharers = new Set();
    voiceMembers = {};
    videoMembers = {};
    videoEvents.onMediaStats?.(EMPTY_MEDIA_STATS);
    // Whatever the system that was not heard just now did not say itself.
    events.onMembersChanged({});
    events.onSpeakingChanged([]);
    if (diagnosticsOpen) {
      diagnosticsOpen = false;
      events.onRoomEnded();
    }
    if (lastState !== "disconnected") {
      setState("disconnected", true);
    }
  };

  const voice: VoiceSession = {
    connect: async (roomId, credentials, request) => {
      // Left, or gone elsewhere, while the way in was being asked for.
      if (roomId === overCall || roomId !== wanted) {
        return;
      }
      const mine = supersede();
      change = null;
      const started = changeStarted.promise.then(() => true);
      let changed: boolean;
      try {
        changed = await Promise.race([
          started,
          enter(mine, roomId, credentials, request).then(() => false),
        ]);
      } catch (error) {
        // Failed because the room changed systems meanwhile: the change goes on.
        if (!change) throw error;
        changed = true;
      }
      if (!changed) {
        if (mine === turn) followStream();
        return;
      }
      while (change) await change;
      if (hushed && room === roomId) {
        throw new Error("the room's voice could not be brought back");
      }
    },
    disconnect: () => {
      wanted = null;
      return disconnect();
    },
    isRoomAliveFor: (roomId) => (change || handover ? room === roomId : isAlive(roomId)),
    expectRoomChange: () => {
      liveKit.voice.expectRoomChange();
      engineSession?.expectRoomChange();
    },
    setMicrophoneEnabled: (enabled) => {
      wishes.microphone = enabled;
      const viaLiveKit = liveKit.voice.setMicrophoneEnabled(enabled);
      const viaEngine = engineSession?.setMicrophoneEnabled(enabled);
      if (active === "ses" && viaEngine) {
        viaLiveKit.catch(ignore);
        return viaEngine;
      }
      viaEngine?.catch(ignore);
      return viaLiveKit;
    },
    setDeafened: (deafened) => {
      wishes.deafened = deafened;
      // LiveKit's also in a ses room: a shared screen has sound.
      liveKit.voice.setDeafened(deafened);
      engineSession?.setDeafened(deafened);
    },
    setParticipantAudio: (userId, audio) => {
      wishes.people.set(userId, audio);
      liveKit.voice.setParticipantAudio(userId, audio);
      engineSession?.setParticipantAudio(userId, audio);
    },
    setAudioPreferences: (preferences) => {
      wishes.preferences = preferences;
      liveKit.voice.setAudioPreferences(preferences);
      engineSession?.setAudioPreferences(preferences);
    },
    refreshMicrophone: () =>
      active === "ses" && engineSession
        ? engineSession.refreshMicrophone()
        : liveKit.voice.refreshMicrophone(),
    warmUp: () => liveKit.voice.warmUp(),
  };

  const { video: inner } = liveKit;
  const video: LiveKitVideoSession = {
    publishCameraStream: (...args) => publish("camera", () => inner.publishCameraStream(...args)),
    unpublishCamera: () => unpublish("camera", () => inner.unpublishCamera()),
    publishScreenStream: (...args) => publish("screen", () => inner.publishScreenStream(...args)),
    unpublishScreen: () => unpublish("screen", () => inner.unpublishScreen()),
    replaceScreenStream: (...args) => inner.replaceScreenStream(...args),
    setScreenAudioTrack: (...args) => inner.setScreenAudioTrack(...args),
    setScreenSubscription: (...args) => {
      inner.setScreenSubscription(...args);
      if (active === "ses") presence.watchedChanged();
    },
    setVideoPublishPreferences: (preferences) => {
      videoPreferences = preferences;
      inner.setVideoPublishPreferences(preferences);
    },
    warmUpVideoEncoders: () => inner.warmUpVideoEncoders(),
    setEncoderOverloadHandler: (...args) => inner.setEncoderOverloadHandler(...args),
    setEncoderRecoveryHandler: (...args) => inner.setEncoderRecoveryHandler(...args),
    resetEncoderOverloadNotice: () => inner.resetEncoderOverloadNotice(),
    remoteParticipantsHaveAttribute: (key, value) =>
      active === "ses"
        ? others.length > 0 && others.every((member) => member.attributes[key] === value)
        : inner.remoteParticipantsHaveAttribute(key, value),
    getCallFrameKey: () => (callKeys ? callKeys.key() : inner.getCallFrameKey()),
  };

  return {
    voice,
    video,
    requestCredentials: (roomId) => {
      wanted = roomId;
      return requestCredentials(roomId);
    },
    roomsTold: (rooms) => {
      // The list holds no calls and says nothing about them.
      for (const id of [...told.keys()].filter((known) => !isCall(known))) told.delete(id);
      rooms.forEach(hear);
      followStream();
    },
    callTold: (call) => {
      hear(call);
      followStream();
    },
    callOver: (roomId) => {
      overCall = roomId;
      if (room === roomId) void disconnect();
    },
    rosterTold: (roomId, members) => {
      if (roomId !== room) {
        return;
      }
      const next = new Set(
        members
          .filter(
            (member) =>
              member.userId !== deps.userId && member.screenSharing && member.screenProvider !== "ekran",
          )
          .map((member) => member.userId),
      );
      if (sameSet(next, sharers)) {
        return;
      }
      sharers = next;
      if (active === "ses") {
        emitMembers();
        syncVideo();
      }
    },
    dispose: () => {
      disposed = true;
      stopListening();
      return disconnect();
    },
  };
};
