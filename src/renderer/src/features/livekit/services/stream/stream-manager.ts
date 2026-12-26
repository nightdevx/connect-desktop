import {
  Room,
  RoomEvent,
  ConnectionState,
  DisconnectReason,
  Track,
  type RoomOptions,
} from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import { createCallEncryptionOptions, startCallEncryption } from "./call-e2ee";
import { followCallAttributes } from "./call-attributes";
import { RECONNECT_POLICY } from "./reconnect-policy";
import { mediaDiagnostics } from "@/services/media-diagnostics";
import { LiveKitMicrophoneController } from "../mic";
import {
  type LiveKitConnectRequest,
  type LiveKitStreamManagerCallbacks,
  type ParticipantMediaMap,
  type ScreenShareMode,
  type VideoPublishQuality,
  type LiveKitAudioProcessingPreferences,
  type RemoteParticipantAudioPreference,
  liveKitConnectRequest,
} from "./types";
import { RemoteMediaHandler } from "./remote-media-handler";
import { RoomEventManager } from "./room-event-manager";
import { MediaStatsCollector } from "./stats-collector";
import {
  codecForRoom,
  installH264HighPreference,
  resolveVideoCodec,
  type VideoPublishPreferences,
} from "./video-profiles";
import { CameraPublisher } from "./camera-publisher";
import { EncoderWatch } from "./encoder-watch";
import { LinkMonitor } from "./link-monitor";
import { ParticipantMediaTracker } from "./participant-media";
import { RemoteSubscriptions } from "./remote-subscriptions";
import {
  installPerLayerPli,
  recordConnectRequest,
  timeFirstRemoteAudio,
} from "./room-instrumentation";
import { ScreenPublisher } from "./screen-publisher";
import { SessionAudio } from "./session-audio";
import { createSessionContext, type SessionContext } from "./session-context";
import { SESSION_END_TEXT } from "./session-texts";
import { SpeakingMonitor } from "./speaking-monitor";

// The media session of one room at a time. This file is the room's lifecycle
// (connect, leave, drop, teardown) and the public API; the parts it drives live
// beside it: session-audio (microphone, playback), camera-publisher and
// screen-publisher (video), remote-subscriptions (what is subscribed and who
// watches whom), participant-media (the map the UI renders), speaking-monitor,
// link-monitor and encoder-watch (stats-driven guards), room-instrumentation
// (join timings). session-context.ts is the state they share.

// How long leaving a room may wait for the microphone to be muted politely.
// The mute is queued behind every other microphone operation, so without a
// ceiling a slow one held the leave open with the user still audible.
const DISCONNECT_MIC_MUTE_BUDGET_MS = 300;

// One PeerConnection per participant instead of two: one ICE and DTLS
// handshake per join, and one transport that can drop instead of two. Needs
// the SFU's /rtc/v1 path, which arrived after v1.9.1; deploy/docker-compose.coolify.yml
// in connect-backend pins v1.13.7. Measured against a local v1.13.7, join to
// audio went from 652 ms (two connections) to 577, first remote audio from
// ~290 ms to ~220.
//
// Against an older server livekit-client finds /rtc/v1 missing (404) and falls
// back to the two-connection path by itself — one failed request per join, the
// "v1 RTC path not found … Retrying" line — so a client released before the
// server is upgraded is slower to join, not broken. It was false while the
// server was v1.9.1 for exactly that reason.
const USE_SINGLE_PEER_CONNECTION = true;

// The states in which LiveKit still owns a session and is either using it or
// bringing it back by itself. SignalReconnecting is the one that matters most:
// it is what a network blip looks like — the signalling socket is being resumed
// while the media keeps flowing — and it lasts at least two seconds by design.
// It used to be missing here, so an app-level rejoin arriving in that window
// tore down a session LiveKit was about to restore.
const isLiveConnectionState = (state: ConnectionState): boolean =>
  state === ConnectionState.Connected ||
  state === ConnectionState.Reconnecting ||
  state === ConnectionState.SignalReconnecting;

// How long one signal (WebSocket) connect attempt may take, the first join and
// every resume alike. livekit-client's default is 15 s, and a resume started
// while the path is still coming back (a VPN or Wi-Fi switching routes) hangs
// for all of it before the next attempt goes through at once: a quarter of
// the long reconnects in production were 17.6-18.3 s with the media flowing
// the whole time (PLAN F5.1). A local run with a 3 s signal blackout took
// 17.3 s at 15 s and 8.3 s at 6 s. A healthy connect takes well under a
// second, so 6 s still leaves several round trips of a slow link.
const SIGNAL_CONNECT_TIMEOUT_MS = 6_000;

export class LiveKitMediaSession {
  private readonly ctx: SessionContext;
  private currentLobbyId: string | null = null;

  // No reconnect timer/attempt state here: reconnection is owned by LiveKit
  // internally and, once it gives up, by the app-level reconnect chain. These
  // fields were written but never read.
  private manualDisconnect = false;
  private replacingRoom = false;
  // Until when a disconnect is expected because the app is changing rooms on
  // somebody else's instruction. See expectRoomChange.
  private roomChangeExpectedUntil = 0;
  // Single-flight guard for connect().
  private connectPromise: Promise<void> | null = null;
  private connectingLobbyId: string | null = null;
  private connectingVideoOnly = false;
  // Bumped by every connect that installs a room and by every deliberate
  // disconnect(). An in-flight connect compares it on the way out: if it moved,
  // something newer owns the session and this attempt's failure is not a drop.
  private roomGeneration = 0;
  // The lobby a replacing connect is about to install, read by disconnect() to
  // tell "rebuilding the same room" from "moving to another one".
  private replacementLobbyId: string | null = null;

  private roomEventManager: RoomEventManager | null = null;
  private statsCollector: MediaStatsCollector | null = null;
  // End-to-end encryption of the current call room (call-e2ee.ts). Both null
  // in a lobby, which is not encrypted.
  private callEncryptionCleanup: (() => void) | null = null;
  private callEncryptionWorker: Worker | null = null;
  // The call's key, base64, for the screen engine only (getCallFrameKey).
  private callFrameKey: string | null = null;
  // Keeps the call room's own attributes in step (call-attributes.ts).
  private callAttributesCleanup: (() => void) | null = null;

  private readonly speaking: SpeakingMonitor;
  private readonly participantMedia: ParticipantMediaTracker;
  private readonly subscriptions: RemoteSubscriptions;
  private readonly link: LinkMonitor;
  private readonly encoder: EncoderWatch;
  private readonly audio: SessionAudio;
  private readonly camera: CameraPublisher;
  private readonly screen: ScreenPublisher;

  public constructor(
    private readonly callbacks: LiveKitStreamManagerCallbacks = {},
  ) {
    this.ctx = createSessionContext(
      callbacks,
      new LiveKitMicrophoneController(
        (msg) => this.callbacks.onWarning?.(msg),
        (mode) => this.callbacks.onNoiseSuppressionModeChanged?.(mode),
      ),
    );
    this.speaking = new SpeakingMonitor(this.ctx, (pub) =>
      this.participantMedia.getStreamFromPub(pub),
    );
    this.participantMedia = new ParticipantMediaTracker(this.ctx, (stream) =>
      this.speaking.updateLocalAudioSource(stream),
    );
    this.subscriptions = new RemoteSubscriptions(this.ctx, () =>
      this.participantMedia.updateMediaMap(),
    );
    this.link = new LinkMonitor(this.ctx);
    this.encoder = new EncoderWatch(this.ctx, () => this.screen.resolveScreenCodec());
    this.audio = new SessionAudio(this.ctx);
    this.camera = new CameraPublisher(this.ctx);
    this.screen = new ScreenPublisher(this.ctx, this.link, this.encoder);
  }

  public async connect(
    url: string,
    token: string,
    lobbyId: string,
    iceServers?: RTCIceServer[],
    request: LiveKitConnectRequest = liveKitConnectRequest("unspecified"),
    /** Cameras and screen shares only; see SessionContext.videoOnly. */
    videoOnly = false,
  ): Promise<void> {
    // Single-flight. Without it, a second connect() landing while the first was
    // still awaiting room.connect() took the `if (this.ctx.room)` branch and ran
    // disconnect(), which nulls this.ctx.room — and the first call then resumed and
    // dereferenced it, throwing, emitting "disconnected" and scheduling yet
    // another reconnect. A self-sustaining failure loop.
    if (this.connectPromise && this.connectingLobbyId === lobbyId && this.connectingVideoOnly === videoOnly) {
      recordConnectRequest(lobbyId, request.trigger, "joined-in-flight");
      return this.connectPromise;
    }

    this.connectingLobbyId = lobbyId;
    this.connectingVideoOnly = videoOnly;
    const attempt: Promise<void> = this.connectInternal(
      url,
      token,
      lobbyId,
      iceServers,
      request,
      videoOnly,
    ).finally(() => {
      // Only the attempt that still owns the guard may clear it. When a connect
      // for another room starts while this one is in flight, it replaces both
      // fields; clearing them unconditionally here wiped THAT attempt's
      // protection, so the next caller for the new room did not join it but
      // aborted it and started a third. That chain is the "night -> main-lobby
      // (aborted) -> main-lobby" sequence the SFU logged on startup.
      if (this.connectPromise === attempt) {
        this.connectPromise = null;
        this.connectingLobbyId = null;
      }
    });
    this.connectPromise = attempt;

    return attempt;
  }

  /**
   * Whether a session for this lobby exists and LiveKit is either using it or
   * restoring it by itself — or a connect for it is already under way.
   *
   * The workspace asks this before forcing a rejoin after the network comes
   * back: if LiveKit still owns the session, a rejoin would only replace a room
   * that is about to recover on its own.
   */
  public isRoomAliveFor(lobbyId: string): boolean {
    if (this.connectPromise && this.connectingLobbyId === lobbyId) {
      return true;
    }

    return Boolean(
      this.ctx.room &&
        this.currentLobbyId === lobbyId &&
        isLiveConnectionState(this.ctx.room.state),
    );
  }

  /**
   * Leaves the room for the next one, which may be the same room rebuilt. No
   * word about it goes out: the caller reports what comes next.
   */
  private async leaveRoomFor(lobbyId: string, sameRoom: boolean): Promise<void> {
    // Another room (a click, or a move by a moderator) ends the camera and
    // the screen share instead of carrying them over: leaving the old room
    // stops every local track, so a carried share would be a dead one. The
    // capture's own "ended" handlers turn the UI off and release it. A
    // rebuild of the SAME room after a drop is not a switch; it keeps going.
    if (!sameRoom && (this.ctx.desiredScreenEnabled || this.ctx.desiredCameraEnabled)) {
      const screenStream = this.ctx.desiredScreenEnabled ? this.ctx.desiredScreenStream : null;
      const cameraStream = this.ctx.desiredCameraEnabled ? this.ctx.desiredCameraStream : null;
      logLiveKitDebug("stream-manager", "room-switch-ends-share", {
        screen: this.ctx.desiredScreenEnabled,
        camera: this.ctx.desiredCameraEnabled,
        from: this.currentLobbyId,
        to: lobbyId,
      });
      this.ctx.desiredScreenEnabled = false;
      this.ctx.desiredScreenStream = null;
      this.ctx.desiredCameraEnabled = false;
      this.ctx.desiredCameraStream = null;
      for (const stream of [screenStream, cameraStream]) {
        if (!stream) continue;
        stream.getTracks().forEach((track) => track.stop());
        stream.getVideoTracks()[0]?.dispatchEvent(new Event("ended"));
      }
    }
    this.replacingRoom = true;
    this.replacementLobbyId = sameRoom ? this.currentLobbyId : lobbyId;
    try {
      await this.closeRoom(true);
    } finally {
      this.replacingRoom = false;
      this.replacementLobbyId = null;
    }
  }

  /**
   * The voice goes on without LiveKit, in this room or in the next. In the same
   * room the camera, the share and what is watched wait for the next connect().
   */
  public async standDown(nextLobbyId: string, sameRoom: boolean): Promise<void> {
    // An attempt under way is over; the next connect() must not join it.
    this.connectPromise = null;
    this.connectingLobbyId = null;
    this.roomGeneration += 1;
    const publishing = this.ctx.desiredCameraEnabled || this.ctx.desiredScreenEnabled;
    if (this.ctx.room || (!sameRoom && publishing)) {
      await this.leaveRoomFor(nextLobbyId, sameRoom);
    } else if (!sameRoom) {
      // Watched without a room here: shares of the own screen system.
      this.ctx.watchedScreenIdentities.clear();
    }
  }

  private async connectInternal(
    url: string,
    token: string,
    lobbyId: string,
    iceServers: RTCIceServer[] | undefined,
    request: LiveKitConnectRequest,
    videoOnly: boolean,
  ): Promise<void> {
    const { trigger } = request;
    const connectStartedAt = performance.now();

    // Idempotent while LiveKit still owns a session for this lobby: Connected,
    // Reconnecting, or SignalReconnecting (see isLiveConnectionState).
    //
    // An app-level rejoin arriving during livekit-client's own resume used to
    // tear down a session that was about to come back. That is not
    // hypothetical: the lobby websocket and the media transport are different
    // connections, but nearly every real network event hits both, and the
    // browser's `online` event drove a rejoin at exactly the moment the Room
    // was resuming. The SFU logged it as a successful resume followed one
    // second later by CLIENT_REQUEST_LEAVE and a brand-new session — a two
    // second hole in everyone's audio, plus a microphone that had to be opened
    // again, for a blip LiveKit had already handled.
    if (
      this.ctx.room &&
      this.currentLobbyId === lobbyId &&
      this.ctx.videoOnly === videoOnly &&
      isLiveConnectionState(this.ctx.room.state)
    ) {
      recordConnectRequest(lobbyId, trigger, "noop-alive", this.ctx.room.state);
      return;
    }

    const previousState = this.ctx.room?.state;
    const replacing = this.ctx.room !== null;
    let generation = ++this.roomGeneration;
    if (this.ctx.room) {
      const left = this.leaveRoomFor(lobbyId, this.currentLobbyId === lobbyId);
      // Leaving has counted too, before its first await.
      generation = this.roomGeneration;
      await left;
      // A newer connect, a leave or standDown() came while the old room closed.
      if (generation !== this.roomGeneration) {
        logLiveKitDebug("stream-manager", "connect-superseded", { lobbyId, trigger });
        return;
      }
    }

    this.currentLobbyId = lobbyId;
    this.ctx.videoOnly = videoOnly;
    this.manualDisconnect = false;

    this.callbacks.onRoomStarted?.(lobbyId, {
      hardwareSvcCodec: this.encoder.hardwareSvcCodec,
      prefs: this.buildDiagnosticsPrefs(),
    });
    recordConnectRequest(
      lobbyId,
      trigger,
      replacing ? "replaced-room" : "new-room",
      previousState,
    );

    const preferredCodec = resolveVideoCodec(this.ctx.videoPublishPreferences);
    this.ctx.resolvedVideoCodec = codecForRoom(preferredCodec, lobbyId);
    if (this.ctx.resolvedVideoCodec !== preferredCodec) {
      logLiveKitDebug("stream-manager", "codec-override", {
        from: preferredCodec,
        to: this.ctx.resolvedVideoCodec,
        reason: "e2ee",
      });
    }
    // Before the first publish: H.264 goes out as High where a hardware encoder
    // offers it, instead of Chromium's default Baseline.
    installH264HighPreference();

    // 1:1 calls are end-to-end encrypted; lobbies are not (call-e2ee.ts).
    this.endCallEncryption();
    const callEncryption = lobbyId.startsWith("call_") ? createCallEncryptionOptions() : null;
    this.callEncryptionWorker = callEncryption?.worker ?? null;

    const options: RoomOptions = {
      adaptiveStream: { pixelDensity: "screen" },
      reconnectPolicy: RECONNECT_POLICY,
      dynacast: true,
      singlePeerConnection: USE_SINGLE_PEER_CONNECTION,
      ...(callEncryption ? { encryption: callEncryption } : {}),
      publishDefaults: {
        // Defaults only. Every video publish supplies its own codec, encoding
        // and layer ladder through buildVideoPublishPlan, derived from the
        // resolution the user actually selected.
        videoCodec: this.ctx.resolvedVideoCodec,
        dtx: true,
        red: true,
        // Muting must not close the microphone. Push-to-talk drives this path on
        // every key press and release, and stopping the track meant each unmute
        // re-ran getUserMedia, rebuilt the AudioContext graph, re-registered two
        // audioWorklets and recompiled the RNNoise WASM — 200-600ms, which is the
        // first syllable of whatever the user was saying. The track is muted at
        // the sender either way, so nothing leaves the machine while it is off.
        stopMicTrackOnMute: false,
      },
    };

    // Hold the room in a local. `this.ctx.room` is mutable and read again after two
    // awaits below; a concurrent teardown would otherwise turn those reads into
    // a null dereference.
    const room = new Room(options);
    this.ctx.room = room;
    this.link.watchIceStates(room, connectStartedAt);
    installPerLayerPli(room);
    this.ctx.remoteMediaHandler = new RemoteMediaHandler(
      room,
      (identity) => this.ctx.watchedScreenIdentities.has(identity),
      videoOnly,
    );

    // Re-seed the handler with the user's actual preferences.
    //
    // connect() builds a brand-new RemoteMediaHandler on every reconnect, and
    // only the output device used to be re-applied — deafen, master volume and
    // every per-participant volume/mute reset to defaults. So a user who had
    // deafened, or dropped the master volume, or muted one loud participant,
    // silently got the whole room back at 100% one second after any socket
    // blip, with the UI still showing the old state. Ordered before
    // registerEvents so the first subscribe pass sees the right deafen flag.
    this.audio.seedRemoteMedia();

    this.roomEventManager = new RoomEventManager(
      room,
      this.callbacks,
      this.ctx.remoteMediaHandler,
      () => this.participantMedia.updateMediaMap(),
      (reason) => this.handleDisconnected(room, reason),
      () => this.restorePublishingState(),
      () => this.audio.applyMicrophoneState(),
      (identity) => this.ctx.watchedScreenIdentities.has(identity),
      {
        onData: (payload, senderIdentity) =>
          this.subscriptions.handleWatchStateData(payload, senderIdentity),
        onPeerConnected: () => this.subscriptions.publishWatchState(),
        onPeerDisconnected: (identity) =>
          this.subscriptions.handlePeerDisconnected(identity),
      },
      (identity, source, paused) =>
        this.subscriptions.handleTrackStreamState(identity, source, paused),
    );

    this.roomEventManager.registerEvents();
    if (!videoOnly) {
      this.speaking.startAudioMonitoring();
    }

    this.encoder.resetGuards();
    this.screen.resetSoftwareSvcTicks();
    this.link.resetForRoom();
    this.statsCollector = new MediaStatsCollector(room, (snapshot) => {
      this.callbacks.onMediaStats?.({
        ...snapshot,
        latency: this.link.estimateLatency(snapshot),
      });
      mediaDiagnostics.recordStats(snapshot);
      this.link.trackIcePaths(snapshot.icePaths);
      this.link.evaluateAudioGuard(snapshot);
      this.encoder.evaluateQualityLimitation(snapshot);
      this.screen.evaluateScreenEncoderCodec(snapshot);
      this.encoder.evaluateHardwareFallback(snapshot);
      this.screen.evaluateScreenLadder();
      this.link.evaluateDownlink(snapshot);
    });

    // Always, not only for a picked device. With none picked the bus used to
    // stay on the default device until the first preference change of the
    // call (a volume nudge was enough) moved it to "communications": for a
    // Bluetooth headset, into call mode in the middle of the conversation.
    navigator.mediaDevices.addEventListener(
      "devicechange",
      this.audio.handleDeviceChange,
    );
    void this.audio.applyOutputDevice();

    // Ask for the room's tracks as soon as the join response has said who is in
    // it, rather than once the transport is up. The subscription is a signalling
    // round trip plus a renegotiation; started here it runs alongside ICE and
    // DTLS, where after connect() it came on top of them (in production, the
    // ~150ms between "connected" and the first remote audio).
    room.once(RoomEvent.SignalConnected, () => {
      if (this.ctx.room === room && generation === this.roomGeneration) {
        this.subscriptions.subscribeToExistingTracks();
      }
    });

    try {
      this.callbacks.onConnectionStateChanged?.("connecting");
      // autoSubscribe and connectTimeout are ConnectOptions
      await room.connect(url, token, {
        autoSubscribe: false,
        websocketTimeout: SIGNAL_CONNECT_TIMEOUT_MS,
        ...(iceServers && iceServers.length > 0
          ? { rtcConfig: { iceServers } }
          : {}),
      });

      // Another connect replaced this room while we were awaiting. Drop ours
      // rather than publishing into an abandoned room.
      if (this.ctx.room !== room || generation !== this.roomGeneration) {
        await room.disconnect();
        return;
      }

      // Encryption goes on before anything is published: turning it on later
      // makes livekit republish every track. The key exchange runs from here.
      if (callEncryption) {
        this.callEncryptionCleanup = await startCallEncryption(
          room,
          callEncryption.keyProvider,
          {
            callId: lobbyId.slice("call_".length),
            shared: this.callbacks.sharedCallKeys?.(lobbyId) ?? null,
            videoOnly,
            onState: (state) => {
              if (this.ctx.room === room) {
                this.callbacks.onCallEncryptionChanged?.(state);
              }
            },
            onKey: (key) => {
              if (this.ctx.room === room) {
                this.callFrameKey = key;
              }
            },
          },
        );
        if (this.ctx.room !== room || generation !== this.roomGeneration) {
          return;
        }
        if (!videoOnly) {
          this.callAttributesCleanup = followCallAttributes(room);
        }
      }

      // A moderator move announced itself with expectRoomChange() so the old
      // room's eviction would not read as a kick. When the new room replaced
      // the old one directly, that eviction never reached handleDisconnected
      // (a replacing teardown is ignored there), so the window was never used up
      // and stayed armed for 15 seconds — any genuine drop of the NEW room in
      // that time was reported as final and never recovered. Arriving is the
      // end of the move.
      this.roomChangeExpectedUntil = 0;

      // Whatever the early pass got before the room was connected: no
      // TrackSubscribed was emitted for it.
      this.roomEventManager?.adoptSubscribedTracks();

      // A track that is already in counts as heard now; one still on its way
      // arrives as a TrackSubscribed, and nothing between room.connect()
      // resolving and here yields, so it cannot be missed.
      if (!videoOnly) {
        timeFirstRemoteAudio(this.ctx, room, lobbyId, request, connectStartedAt);
      }

      // Subscribe to what is already in the room BEFORE touching the
      // microphone. The two are independent — hearing the room does not depend
      // on publishing into it — and the mic path is the slow one: device
      // enumeration, getUserMedia, two audioWorklet.addModule() loads and a
      // WebAssembly compile for RNNoise. With `autoSubscribe: false` the
      // subscribe passes are the only thing that subscribes to tracks already
      // present, so putting this after `await applyMicrophoneState()` meant
      // whoever joined second sat in silence for the whole length of their own
      // microphone setup. In a 1:1 call that is always the person who answered.
      //
      // Most of this repeats the pass at the join response, which the server
      // ignores. What it adds is anything published while the room was
      // connecting: livekit-client holds TrackPublished back until connected,
      // and does not replay it either.
      //
      // (Pacing is left to `dynacast` and `adaptiveStream`. This used to be a
      // hand-rolled ladder of setTimeouts — 200ms settle, 20ms between audio
      // tracks, a 1000ms pause, then 50ms between video tracks — which pushed
      // join to ~2.5s and raced against room teardown.)
      this.subscriptions.subscribeToExistingTracks();

      // Nobody in the room gets a ParticipantConnected for themselves, so
      // this is the one announcement that has to come from this side. It
      // matters on a reconnect, where the watch set survived the drop and the
      // people still in the room have long since forgotten about it.
      this.subscriptions.publishWatchState();
      this.subscriptions.emitScreenWatchers();

      this.statsCollector?.start();

      // restorePublishingState starts with applyMicrophoneState, so the mic is
      // published here; it used to be called explicitly as well, which was a
      // second (idempotent, but still awaited) pass over the same work.
      if (!videoOnly) {
        this.ctx.microphoneController.prepareParticipantAudioContext(room.localParticipant);
      }
      await this.restorePublishingState();
    } catch (error) {
      // Superseded: a newer connect or a deliberate leave took the session
      // while this one was in flight, and the room it built has already been
      // closed by them. That newer owner reports its own state. Saying
      // "disconnected" here is what made the reconnect chain run a second join
      // for the room that had just replaced this one.
      if (generation !== this.roomGeneration) {
        logLiveKitDebug("stream-manager", "connect-superseded", {
          lobbyId,
          trigger,
        });
        return;
      }

      // Connected, but bringing the publications back failed (no microphone, a
      // capture error). The room itself is up — LiveKit has already reported
      // "connected" — so announcing "disconnected" left the badge on "no audio
      // connection" over a working room. The caller still learns of the failure.
      if (room.state !== ConnectionState.Connected) {
        this.callbacks.onConnectionStateChanged?.("disconnected");
      }
      throw error;
    }
  }

  public async disconnect(): Promise<void> {
    // An attempt under way is over; the next connect() must not join it.
    this.connectPromise = null;
    this.connectingLobbyId = null;
    await this.closeRoom(false);
  }

  private async closeRoom(replacing: boolean): Promise<void> {
    // Pin the room this call is tearing down, the same way connectInternal
    // does. `this.ctx.room` is read again after several awaits below, and callers
    // do not always await this method — leaveActiveLobby fires it and returns,
    // so answering a call right after leaving a lobby had connect() install a
    // new room while this teardown was still suspended. It would then resume,
    // disconnect the CALL's room, null it out, dispose its media handler and
    // report "disconnected": a call with no audio, recovered only by the
    // reconnect chain seconds later.
    const room = this.ctx.room;
    // A replacement under way closes its room without a word, and its next room
    // is not coming any more: the end is this leave's to tell.
    const endUntold = !replacing && this.replacingRoom;
    const rebuildingSameLobby =
      replacing &&
      this.currentLobbyId !== null &&
      this.currentLobbyId === this.replacementLobbyId;

    // First, and synchronously: a connect still in flight for this room learns
    // it was superseded by comparing this counter, and its room.connect()
    // rejects the moment room.disconnect() below closes the socket — possibly
    // before this method returns to the connect that is replacing it.
    const generation = ++this.roomGeneration;

    this.manualDisconnect = !replacing;
    this.currentLobbyId = null;
    // Watching is per-visit, and this set outlives the room: the session object
    // is created once per app mount and reused for every lobby and call after
    // it. The renderer's mirror of it is cleared on every room change, so a
    // leftover identity here was invisible — the roster showed "Yayını İzle"
    // while subscribeToExistingTracks had already resubscribed that person's
    // share on the next join, and its audio played into a stream nobody had
    // opened. Only this deliberate teardown clears it; an unexpected drop goes
    // through teardownRoomState, which keeps it so a reconnect can restore what
    // the user was actually watching.
    //
    // Rebuilding the SAME lobby is not a room change: the renderer keeps its
    // mirror (it only resets when the lobby changes), so clearing here left the
    // UI saying "watching" over a share that was no longer subscribed.
    if (!rebuildingSameLobby) {
      this.ctx.watchedScreenIdentities.clear();
    }
    this.subscriptions.forgetViewers();
    this.callbacks.onScreenWatchersChanged?.({});
    this.subscriptions.clearPausedTracks();
    this.speaking.stopAudioMonitoring();
    this.statsCollector?.stop();
    this.statsCollector = null;
    // The lowered shares belong to the room going away; nothing to restore.
    this.link.clearLoweredScreens();
    this.audio.clearMicCodecState();

    // 1. Mute the microphone before tearing the room down, so nothing is still
    // going out while the socket closes — but do not wait on it indefinitely.
    // This call joins the serialised microphone queue, so anything already in
    // that queue used to hold the whole leave with the user still audible and
    // still on the roster. microphoneController.dispose() below stops the track
    // regardless; this is politeness, not the mechanism.
    if (room && !this.ctx.videoOnly) {
      const participant = room.localParticipant;
      try {
        await Promise.race([
          this.ctx.microphoneController.applyMicrophoneState({
            enabled: false,
            participant,
            preferences: this.audio.buildMicrophonePreferences(),
            publishOptions: this.audio.buildMicrophonePublishOptions(),
          }),
          new Promise<void>((resolve) =>
            setTimeout(resolve, DISCONNECT_MIC_MUTE_BUDGET_MS),
          ),
        ]);
      } catch (err) {
        console.warn("[LiveKitMediaSession] Failed to mute mic before disconnect:", err);
      }
    }

    // Always close the room this call was asked to close, even if it is no
    // longer the current one — otherwise the old socket leaks.
    if (room) {
      // Closing a room stops every track it published. In a rebuild of the same
      // room the camera and the share go on in the next one, so only the
      // microphone ends here; that one is captured anew.
      if (rebuildingSameLobby) {
        room.localParticipant.trackPublications.forEach(({ source, track }) => {
          if (source === Track.Source.Microphone) track?.stop();
        });
      }
      await room.disconnect(!rebuildingSameLobby);
    }

    // Everything below is shared state (the local audio graph, the microphone
    // controller, the media map). If a newer room owns it now, leave it alone.
    if (this.ctx.room !== room) {
      if (endUntold && this.ctx.room === null && generation === this.roomGeneration) {
        this.callbacks.onRoomEnded?.();
        this.callbacks.onConnectionStateChanged?.("disconnected", { expected: true });
      }
      return;
    }

    // 2. Cleanup local audio monitoring (source node, analyser)
    // Not awaited: a room that came in meanwhile would be let go below.
    void this.speaking.updateLocalAudioSource(null);

    this.ctx.room = null;
    this.endCallEncryption();

    navigator.mediaDevices.removeEventListener(
      "devicechange",
      this.audio.handleDeviceChange,
    );
    if (this.ctx.remoteMediaHandler) {
      this.ctx.remoteMediaHandler.dispose();
      this.ctx.remoteMediaHandler = null;
    }

    // Not dispose(): that closes the AudioContext, and the worklet registration
    // cache is keyed on it, so every room switch paid for two addModule calls
    // and a WASM compile again. The session's own teardown still disposes.
    await this.ctx.microphoneController.releaseForRoomChange();
    this.participantMedia.reset();
    this.callbacks.onRemoteStreamsChanged?.({});
    // A replacement is followed by the new room's onRoomStarted, and a room
    // that came in meanwhile has said its own already.
    const silent = replacing || this.ctx.room !== null;
    if (!silent) {
      this.callbacks.onRoomEnded?.();
    }

    // Only when a room was actually torn down, and never while replacing it.
    //
    // A replacement is followed at once by the new room's "connecting"; saying
    // "disconnected" in between was read by the hook as a dropped connection
    // with an active lobby — the lobby being entered — and it scheduled the
    // rejoin chain for it, which is the second /lobby/join + token the backend
    // logged ~1.5s after every room change.
    //
    // A deliberate leave still reports "disconnected" (the badge needs it), but
    // flagged as expected, so nothing treats it as a drop: that used to depend
    // on activeLobbyId having been cleared first, a React commit that is not
    // guaranteed to have landed by the time this line runs.
    if ((room || endUntold) && !silent) {
      this.callbacks.onConnectionStateChanged?.("disconnected", {
        expected: true,
      });
    }
  }

  public warmUpMicrophoneChain(): Promise<void> {
    return this.audio.warmUpMicrophoneChain();
  }

  public setCameraEnabled(
    enabled: boolean,
    stream: MediaStream | null = null,
    quality: VideoPublishQuality | null = null,
  ): Promise<void> {
    return this.camera.setCameraEnabled(enabled, stream, quality);
  }

  public setScreenEnabled(
    enabled: boolean,
    stream: MediaStream | null = null,
    mode: ScreenShareMode = "slides",
    quality: VideoPublishQuality | null = null,
  ): Promise<void> {
    return this.screen.setScreenEnabled(enabled, stream, mode, quality);
  }

  public setMicrophoneEnabled(enabled: boolean): Promise<void> {
    return this.audio.setMicrophoneEnabled(enabled);
  }

  public setAudioProcessingPreferences(prefs: LiveKitAudioProcessingPreferences): void {
    this.audio.setAudioProcessingPreferences(prefs);
  }

  /** For the share's audio guard while the voice is not LiveKit's. */
  public setVoiceRoundTrip(rttMs: number | null): void {
    this.link.setVoiceRoundTrip(rttMs);
  }

  public setDeafened(deafened: boolean): void {
    this.audio.setDeafened(deafened);
  }

  public isWatchingScreen(identity: string): boolean {
    return this.subscriptions.isWatchingScreen(identity);
  }

  /** Whose shares this user watches, also those that do not come over LiveKit. */
  public watchedScreens(): string[] {
    return [...this.ctx.watchedScreenIdentities];
  }

  public setScreenSubscription(identity: string, watch: boolean): void {
    this.subscriptions.setScreenSubscription(identity, watch);
  }

  /** Whether everyone else in the room, at least one participant, carries this attribute value. */
  public remoteParticipantsHaveAttribute(key: string, value: string): boolean {
    const remotes = [...(this.ctx.room?.remoteParticipants.values() ?? [])];
    return remotes.length > 0 && remotes.every((participant) => participant.attributes?.[key] === value);
  }

  /** The 1:1 call's frame key, base64, once both sides hold it; null elsewhere. Only for the screen engine. */
  public getCallFrameKey(): string | null {
    return this.callFrameKey;
  }

  public setEncoderOverloadHandler(handler: (() => void) | null): void {
    this.encoder.setEncoderOverloadHandler(handler);
  }

  public setEncoderRecoveryHandler(handler: (() => void) | null): void {
    this.encoder.setEncoderRecoveryHandler(handler);
  }

  public resetEncoderOverloadNotice(): void {
    this.encoder.resetEncoderOverloadNotice();
  }

  public warmUpVideoEncoders(): Promise<void> {
    return this.encoder.warmUpVideoEncoders();
  }

  public setRemoteParticipantAudioPreference(identity: string, pref: RemoteParticipantAudioPreference): void {
    this.audio.setRemoteParticipantAudioPreference(identity, pref);
  }

  public replaceScreenStream(
    stream: MediaStream,
    mode: ScreenShareMode = "slides",
    quality: VideoPublishQuality | null = null,
  ): Promise<boolean> {
    return this.screen.replaceScreenStream(stream, mode, quality);
  }

  public setScreenAudioTrack(track: MediaStreamTrack | null): Promise<boolean> {
    return this.screen.setScreenAudioTrack(track);
  }

  public refreshMicrophoneProcessing(): Promise<void> {
    return this.audio.refreshMicrophoneProcessing();
  }

  public getParticipantMedia(): ParticipantMediaMap { return this.participantMedia.map; }

  // Audio first (cheapest and most missed), then the heavy video tracks. The
  // awaits already serialise these; the old fixed 500ms sleeps between them
  // just delayed the stream without changing the order.
  private async restorePublishingState(): Promise<void> {
    await this.audio.applyMicrophoneState();

    if (this.ctx.desiredCameraEnabled) {
      await this.camera.applyCameraState();
    }

    if (this.ctx.desiredScreenEnabled) {
      await this.screen.applyScreenState();
    }
  }

  private buildDiagnosticsPrefs() {
    const audio = this.ctx.audioProcessingPreferences;
    return {
      videoCodec: this.ctx.videoPublishPreferences.codec,
      hardwareAcceleration: this.ctx.videoPublishPreferences.hardwareAcceleration,
      enhancedNoiseSuppression: audio.enhancedNoiseSuppressionEnabled,
      noiseSuppressionPreset: audio.noiseSuppressionPreset,
      echoCancellation: audio.echoCancellationEnabled,
      microphoneVolumePct: audio.microphoneVolume,
      masterVolumePct: audio.masterVolume,
    };
  }

  /**
   * Codec / hardware-acceleration preferences. Applied to the next publish —
   * changing the codec of a live track means renegotiating it, which is a
   * visible glitch we do not want to trigger from a settings toggle.
   */
  public setVideoPublishPreferences(
    preferences: VideoPublishPreferences,
  ): void {
    this.ctx.videoPublishPreferences = { ...preferences };
    if (!this.ctx.room) {
      this.ctx.resolvedVideoCodec = resolveVideoCodec(this.ctx.videoPublishPreferences);
    }
  }

  /**
   * "The next disconnect is one we are about to cause."
   *
   * A moderator moving somebody between rooms evicts their old media session at
   * the SFU, and that arrives here as PARTICIPANT_REMOVED — indistinguishable
   * from being kicked, so the person being moved was told "Sesli odadan
   * çıkarıldınız." a second before landing in the new room. The join for the new
   * room is already on its way when this is called, so the old room's teardown
   * needs no explanation and no reconnect.
   *
   * Time-bounded rather than a plain flag: if the follow-up join never happens,
   * an ordinary drop a minute later must still be reported as one.
   */
  public expectRoomChange(): void {
    this.roomChangeExpectedUntil = Date.now() + 15_000;
  }

  private handleDisconnected(room: Room, reason?: DisconnectReason) {
    // Only the room this session currently holds may tear it down. A room that
    // was closed deliberately keeps its listeners until it is garbage; without
    // this check a late Disconnected from it would run teardownRoomState()
    // against whatever room replaced it.
    if (room !== this.ctx.room) return;
    if (this.manualDisconnect || this.replacingRoom) return;

    if (Date.now() < this.roomChangeExpectedUntil) {
      this.roomChangeExpectedUntil = 0;
      this.teardownRoomState();
      // "closed", not "disconnected": the latter is what schedules the rejoin
      // chain, and rejoining is precisely what must not happen to the room the
      // user was just carried out of.
      this.callbacks.onConnectionStateChanged?.("closed");
      return;
    }

    // The reason used to be ignored, so a deliberate removal and a flaky uplink
    // took the same path: tear down, tell the app, and the app immediately
    // rejoined. For a removal that is a fight with the server — most sharply
    // with DUPLICATE_IDENTITY, where the rejoin IS what caused the eviction, so
    // reconnecting reproduces the condition and the two loop.
    //
    // These four are decisions, not failures. Report them as a plain
    // disconnect and let the user act.
    const isFinal =
      reason === DisconnectReason.DUPLICATE_IDENTITY ||
      reason === DisconnectReason.PARTICIPANT_REMOVED ||
      reason === DisconnectReason.ROOM_DELETED ||
      reason === DisconnectReason.CLIENT_INITIATED;

    // Say WHICH decision. "the connection ended" with no reason is the kind of
    // message that gets reported as a random drop — which is how this whole
    // class of bug reached the user in the first place. CLIENT_INITIATED is
    // deliberately silent: we asked for it.
    if (isFinal && !this.ctx.videoOnly) {
      const explanation =
        reason === DisconnectReason.DUPLICATE_IDENTITY
          ? SESSION_END_TEXT.replaced
          : reason === DisconnectReason.PARTICIPANT_REMOVED
            ? SESSION_END_TEXT.removed
            : reason === DisconnectReason.ROOM_DELETED
              ? SESSION_END_TEXT.roomDeleted
              : null;

      if (explanation) {
        this.callbacks.onWarning?.(explanation);
      }
    }

    // Unexpected drop: discard the dead room/handlers so the app-level reconnect
    // (performPostJoinSynchronization -> connect with a fresh token) can rebuild.
    this.teardownRoomState();
    this.callbacks.onConnectionStateChanged?.(
      isFinal ? "closed" : "disconnected",
    );
  }

  private endCallEncryption(): void {
    this.callAttributesCleanup?.();
    this.callAttributesCleanup = null;
    this.callEncryptionCleanup?.();
    this.callEncryptionCleanup = null;
    this.callEncryptionWorker?.terminate();
    this.callEncryptionWorker = null;
    this.callFrameKey = null;
    this.callbacks.onCallEncryptionChanged?.(null);
  }

  // Lightweight teardown for an unexpected disconnect — releases the dead room
  // and remote media without the full manual-disconnect path (mic controller and
  // audio context stay alive for the imminent reconnect).
  private teardownRoomState(): void {
    this.endCallEncryption();
    this.currentLobbyId = null;
    this.speaking.stopAudioMonitoring();
    this.statsCollector?.stop();
    this.statsCollector = null;
    // The lowered shares belong to the room going away; nothing to restore.
    this.link.clearLoweredScreens();
    this.audio.clearMicCodecState();
    if (this.ctx.room) {
      try {
        this.ctx.room.removeAllListeners();
      } catch {
        // no-op
      }
      this.ctx.room = null;
    }
    this.roomEventManager = null;
    navigator.mediaDevices.removeEventListener(
      "devicechange",
      this.audio.handleDeviceChange,
    );
    if (this.ctx.remoteMediaHandler) {
      this.ctx.remoteMediaHandler.dispose();
      this.ctx.remoteMediaHandler = null;
    }
    this.participantMedia.reset();
    // What other people were watching belonged to the room that just went
    // away. The local watch set deliberately survives (a reconnect restores
    // the subscriptions), but nobody else's does: a viewer who left during
    // the outage would otherwise stay in the count forever.
    this.subscriptions.forgetViewers();
    this.subscriptions.clearPausedTracks();
    void this.speaking.updateLocalAudioSource(null);
    this.callbacks.onRemoteStreamsChanged?.({});
    this.callbacks.onScreenWatchersChanged?.({});
  }

  public async unpublishCamera(): Promise<void> {
    await this.setCameraEnabled(false);
  }

  public async publishCameraStream(
    stream: MediaStream,
    quality: VideoPublishQuality | null = null,
  ): Promise<void> {
    await this.setCameraEnabled(true, stream, quality);
  }

  public async unpublishScreen(): Promise<void> {
    await this.setScreenEnabled(false);
  }

  public async publishScreenStream(
    stream: MediaStream,
    mode: ScreenShareMode = "slides",
    quality: VideoPublishQuality | null = null,
  ): Promise<void> {
    await this.setScreenEnabled(true, stream, mode, quality);
  }
}

/** The camera and screen share side of the session, for UI code that has no business with its voice. */
export type LiveKitVideoSession = Pick<
  LiveKitMediaSession,
  | "publishCameraStream"
  | "unpublishCamera"
  | "publishScreenStream"
  | "unpublishScreen"
  | "replaceScreenStream"
  | "setScreenAudioTrack"
  | "setScreenSubscription"
  | "setVideoPublishPreferences"
  | "warmUpVideoEncoders"
  | "setEncoderOverloadHandler"
  | "setEncoderRecoveryHandler"
  | "resetEncoderOverloadNotice"
  | "remoteParticipantsHaveAttribute"
  | "getCallFrameKey"
>;
