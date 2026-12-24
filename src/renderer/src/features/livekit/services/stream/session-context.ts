import type { Room, VideoCodec } from "livekit-client";
import type { LiveKitMicrophoneController } from "../mic";
import { DEFAULT_AUDIO_PROCESSING_PREFERENCES } from "./constants";
import type { RemoteMediaHandler } from "./remote-media-handler";
import type {
  LiveKitAudioProcessingPreferences,
  LiveKitStreamManagerCallbacks,
  ScreenShareMode,
  VideoPublishQuality,
} from "./types";
import {
  DEFAULT_VIDEO_PUBLISH_PREFERENCES,
  resolveVideoCodec,
  type VideoPublishPreferences,
} from "./video-profiles";

/**
 * The media session's state that more than one of its parts reads or writes:
 * the room, what the user wants published, and the preferences every publish
 * follows. LiveKitMediaSession (stream-manager.ts) creates it and hands the
 * same object to each part; anything only one part uses stays private to it.
 */
export interface SessionContext {
  readonly callbacks: LiveKitStreamManagerCallbacks;
  readonly microphoneController: LiveKitMicrophoneController;
  room: Room | null;
  // The room's voice is not LiveKit's: this session carries cameras and screen
  // shares only. No microphone, nobody's voice, and no word about either.
  videoOnly: boolean;
  remoteMediaHandler: RemoteMediaHandler | null;
  // Identities whose screen share this user has explicitly chosen to watch.
  //
  // Screen video is the single most expensive thing in the room, and it used to
  // be pushed to everyone the instant someone started sharing. Watching is
  // opt-in: nothing is subscribed until an identity is in here, and it survives
  // reconnects so a hiccup does not silently stop a stream you were watching.
  readonly watchedScreenIdentities: Set<string>;
  desiredCameraEnabled: boolean;
  desiredScreenEnabled: boolean;
  desiredCameraStream: MediaStream | null;
  desiredScreenStream: MediaStream | null;
  desiredScreenMode: ScreenShareMode;
  desiredScreenQuality: VideoPublishQuality | null;
  desiredCameraQuality: VideoPublishQuality | null;
  audioProcessingPreferences: LiveKitAudioProcessingPreferences;
  videoPublishPreferences: VideoPublishPreferences;
  resolvedVideoCodec: VideoCodec;
  // Camera and screen publishes both unpublish-then-publish on the same
  // participant. Interleaving them (toggle camera while a screen share is
  // starting, or a reconnect restoring both at once) could unpublish a track
  // another in-flight call had just replaced. The mic controller already
  // serialises its work; video now does too.
  enqueueVideo<T>(operation: () => Promise<T>): Promise<T>;
}

export function createSessionContext(
  callbacks: LiveKitStreamManagerCallbacks,
  microphoneController: LiveKitMicrophoneController,
): SessionContext {
  let videoQueue: Promise<void> = Promise.resolve();
  return {
    callbacks,
    microphoneController,
    room: null,
    videoOnly: false,
    remoteMediaHandler: null,
    watchedScreenIdentities: new Set<string>(),
    desiredCameraEnabled: false,
    desiredScreenEnabled: false,
    desiredCameraStream: null,
    desiredScreenStream: null,
    desiredScreenMode: "slides",
    desiredScreenQuality: null,
    desiredCameraQuality: null,
    audioProcessingPreferences: { ...DEFAULT_AUDIO_PROCESSING_PREFERENCES },
    videoPublishPreferences: { ...DEFAULT_VIDEO_PUBLISH_PREFERENCES },
    resolvedVideoCodec: resolveVideoCodec(DEFAULT_VIDEO_PUBLISH_PREFERENCES),
    enqueueVideo<T>(operation: () => Promise<T>): Promise<T> {
      const run = videoQueue.then(operation, operation);
      videoQueue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}
