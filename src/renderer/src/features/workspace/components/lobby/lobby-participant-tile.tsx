import { memo, useEffect, useRef, useState, type MouseEvent } from "react";
import { Avatar, Tooltip } from "antd";
import {
  AudioOutlined,
  AudioMutedOutlined,
  CustomerServiceOutlined,
  MutedOutlined,
  DesktopOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  PicRightOutlined,
  SignalFilled,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { Track } from "livekit-client";
import type { LobbyStateMember } from "@shared/desktop-api-types";
import { logLiveKitDebug } from "@/services/debug-log";
import { hueStyle } from "../../workspace-utils";
import { BlankFace } from "@/ui/blank-face";
import { AudioDeviceDropdown } from "../common/AudioDeviceDropdown";
import { useWindowActive, useWindowVisible } from "../../hooks/media/use-window-active";
import {
  closePip,
  openPip,
  pipKeyFor,
  usePipKey,
} from "../../hooks/media/pip-stream";
import {
  useConnectionQuality,
  useTrackPaused,
  type ParticipantConnectionQuality,
} from "@/features/livekit";
import {
  ScreenEngineViewer,
  useEkranPicture,
  useEkranWatch,
  useSelfPreview,
  useSelfPreviewPicture,
} from "@/features/screen-engine";
import { ScreenWatcherBadge } from "./lobby-screen-watchers";
import { StreamPreviewImage } from "./stream-preview-image";
import { useLobbyEmoteFlash } from "@/store/lobby-emote-flash";
import { useUiStore } from "@/store/ui-store";

// useWindowActive reports whether this app window is in the foreground.
//
// It only gates the LOCAL preview: the person sharing their screen is looking
// at the real thing, not at a thumbnail of it, and decoding + compositing that
// thumbnail behind another window is pure waste on the machine already paying
// to capture and encode the stream. Remote streams are deliberately NOT paused
// — watching one is now an explicit choice, and stopping it because the viewer
// alt-tabbed would undo that choice for them.
const CONNECTION_QUALITY_LABEL: Record<ParticipantConnectionQuality, string> = {
  excellent: "Bağlantı iyi",
  good: "Bağlantı iyi",
  poor: "Bağlantısı zayıf",
  lost: "Bağlantısı koptu",
  unknown: "Bağlantı durumu bilinmiyor",
};

// Written out rather than interpolated so the class names stay greppable —
// scripts/check-css-classes.cjs matches literals, and a built-up name is
// exactly the kind that survives a stylesheet rename with nothing to show it.
const CONNECTION_QUALITY_CLASS: Record<ParticipantConnectionQuality, string> = {
  excellent: "ct-quality-excellent",
  good: "ct-quality-good",
  poor: "ct-quality-poor",
  lost: "ct-quality-lost",
  unknown: "ct-quality-unknown",
};

export interface LobbyParticipantView extends LobbyStateMember {
  isLocalUser: boolean;
  isPlaceholder?: boolean;
  // Derived locally from LiveKit's active-speaker signal, not from the server.
  speaking: boolean;
}


interface LobbyParticipantTileProps {
  participant: LobbyParticipantView;
  avatarUrl?: string | null;
  previewStream?: Track | MediaStream | null;
  kind?: "camera" | "screen" | "avatar";
  isSelected?: boolean;
  isFocusedLayout?: boolean;
  isCompact?: boolean;
  onActivate?: (event: MouseEvent<HTMLElement>) => void;
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
  // Local User Device Props
  audioInputDevices?: MediaDeviceInfo[];
  audioOutputDevices?: MediaDeviceInfo[];
  selectedAudioInputDeviceId?: string | null;
  selectedAudioOutputDeviceId?: string | null;
  onSelectAudioInputDevice?: (deviceId: string | null) => void;
  onSelectAudioOutputDevice?: (deviceId: string | null) => void;
  // Local preferences for this remote participant
  localAudioMuted?: boolean;
  localScreenAudioMuted?: boolean;
  // Screen shares are opt-in. isWatchingScreen is whether THIS viewer has
  // subscribed; onWatchScreen starts it.
  isWatchingScreen?: boolean;
  onWatchScreen?: (userId: string) => void;
  /**
   * Roster display names, for the audience badge on a screen tile.
   *
   * Deliberately absent from the memo comparator below: the badge reads the
   * audience itself and re-renders on its own, and a rename is not worth
   * re-rendering a live video element for.
   */
  nameByUserId?: Record<string, string>;
  /**
   * The room this tile is in, for the newest frame of a share this viewer has
   * not opened. Absent in a call, where there are no previews.
   */
  streamPreviewLobbyId?: string | null;
}

function LobbyParticipantTileImpl({
  participant,
  avatarUrl,
  previewStream = null,
  kind = "avatar",
  isSelected = false,
  isFocusedLayout = false,
  isCompact = false,
  onActivate,
  onContextMenu,
  audioInputDevices = [],
  audioOutputDevices = [],
  selectedAudioInputDeviceId = null,
  selectedAudioOutputDeviceId = null,
  onSelectAudioInputDevice,
  onSelectAudioOutputDevice,
  localAudioMuted = false,
  localScreenAudioMuted = false,
  isWatchingScreen = false,
  onWatchScreen,
  nameByUserId,
  streamPreviewLobbyId = null,
}: LobbyParticipantTileProps) {
  const windowActive = useWindowActive();
  const windowVisible = useWindowVisible();
  // Settings > Yayın: keep the preview going while another window has focus.
  // Off by default, which is how it always behaved.
  const keepPreviewPlaying = useUiStore((state) => state.viewPreferences.keepPreviewPlaying);

  // A share on the own screen system plays from its watch, not from a stream
  // LiveKit hands over. Until its first picture the tile looks as it does while
  // a LiveKit share is still on its way.
  const ekranWatch = useEkranWatch(
    kind === "screen" && !participant.isLocalUser && participant.screenProvider === "ekran"
      ? participant.screenProducerId
      : null,
  );
  const ekranPicture = useEkranPicture(ekranWatch);
  const ekranShown = ekranWatch !== null && ekranPicture;
  // The own engine share shows the engine's preview (F7.5b). Like a LiveKit
  // own share, the tile shows its video area at once, before the first picture.
  const selfPreview = useSelfPreview(kind === "screen" && participant.isLocalUser);
  const selfPicture = useSelfPreviewPicture(selfPreview);
  const engineSurface = ekranWatch ?? selfPreview;
  const hasMedia = previewStream !== null || ekranShown || selfPreview !== null;

  // A remote screen tile with nothing playing means the stream exists but this
  // viewer has not asked for it. Offer the button instead of a black rectangle.
  const showWatchPrompt =
    kind === "screen" &&
    !participant.isLocalUser &&
    !participant.isPlaceholder &&
    !isWatchingScreen &&
    !hasMedia &&
    Boolean(onWatchScreen);
  const micOpen = !participant.muted && !participant.serverMuted;
  const connectionQuality = useConnectionQuality(participant.userId);
  const isStreamPaused = useTrackPaused(
    participant.isLocalUser ? null : participant.userId,
    kind === "screen" || kind === "camera" ? kind : null,
  );
  const headphoneOpen = !participant.deafened;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // PiP plays on a module-owned element, not on this one, so the flag has to
  // come from there: this tile is unmounted and rebuilt every time the stage
  // switches layouts, and state of its own would not survive that.
  const pipKey = pipKeyFor(participant.userId, kind);
  const isPictureInPicture = usePipKey() === pipKey;
  // videoWidth stays 0 until a frame's worth of metadata has decoded, and a PiP
  // window opened on a stream that never produces one is an empty grey box.
  const [hasVideoTrack, setHasVideoTrack] = useState(false);

  const canUsePictureInPicture =
    (ekranWatch ? ekranPicture : selfPreview ? selfPicture : hasVideoTrack) && document.pictureInPictureEnabled;

  // Your own preview, while you are working in another app, is a video nobody
  // is looking at. The capture and the encode still run — viewers need them —
  // but the local decode/composite does not have to. Fullscreen is exempt: it
  // keeps the preview on screen after the app window has stopped being the
  // focused one, so suspending it there is the same bug wearing a different
  // surface. PiP no longer needs the same exemption — it renders on its own
  // element, which this one never touches.
  const previewSuspended =
    participant.isLocalUser &&
    !(keepPreviewPlaying ? windowVisible : windowActive) &&
    !isFullscreen;

  // The engine's own preview follows the same rule (F7.5b ruling 8).
  useEffect(() => {
    selfPreview?.setSuspended(previewSuspended);
  }, [selfPreview, previewSuspended]);

  const handleVideoLoadedMetadata = () => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    setHasVideoTrack(videoElement.videoWidth > 0);
    videoElement.play().catch(() => {});
  };

  const handleToggleFullscreen = (event: MouseEvent) => {
    event.stopPropagation();
    const containerElement = containerRef.current;
    if (!containerElement) return;

    if (document.fullscreenElement === containerElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }

    // One surface at a time. Leaving the stream in a PiP window while it also
    // fills the screen is two decodes of one track and two sets of controls
    // arguing over it.
    closePip();

    containerElement.requestFullscreen().catch((err) => {
      console.error("Fullscreen request failed:", err);
    });
  };

  const handleTogglePictureInPicture = (event: MouseEvent) => {
    event.stopPropagation();
    if (!hasMedia) return;

    if (isPictureInPicture) {
      closePip();
      return;
    }

    // Deliberately not awaited: the fullscreen transition takes long enough
    // that awaiting it would spend the click's transient activation, and
    // requestPictureInPicture is refused without a live user gesture.
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    if (ekranWatch) {
      // The window gets a copy with the cursor drawn in; closing it stops the copy.
      const copy = ekranWatch.pipStream();
      void openPip(pipKey, copy.stream, copy.release);
    } else if (selfPreview) {
      const own = selfPreview.pipStream();
      void openPip(pipKey, own.stream, own.release);
    } else if (previewStream) {
      void openPip(pipKey, previewStream);
    }
  };

  const handleDoubleClick = (event: MouseEvent<HTMLElement>) => {
    if (!hasMedia) return;
    handleToggleFullscreen(event);
  };

  // Fullscreen is read back off the DOM, never assumed.
  //
  // The old fullscreenchange listener bailed out on `if (containerRef.current)`,
  // which is exactly the case that breaks it: when the container unmounts while
  // it still owns fullscreen — the local screen-share stream drops for a frame,
  // or focusing someone re-parents this tile — React nulls the ref before the
  // event lands, so isFullscreen stayed stuck at true. The tile then kept
  // rendering the exit button, whose click took the "not fullscreen" branch and
  // *re-entered* fullscreen instead of leaving, and previewSuspended never came
  // back on for the local user.
  useEffect(() => {
    const containerElement = containerRef.current;

    const syncPresentation = (): void => {
      setIsFullscreen(
        containerElement !== null &&
          document.fullscreenElement === containerElement,
      );
    };

    syncPresentation();

    document.addEventListener("fullscreenchange", syncPresentation);

    return () => {
      document.removeEventListener("fullscreenchange", syncPresentation);
      // This element is on its way out, so whatever it was presenting is
      // already gone. The next run re-derives from the replacement.
      setIsFullscreen(false);
    };
  }, [previewStream, ekranShown, selfPreview]);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    if (!previewStream) {
      if (videoElement.srcObject) {
        videoElement.srcObject = null;
      }
      return;
    }

    // Force attributes for better reliability in some Chromium/Electron environments
    videoElement.muted = true;
    videoElement.setAttribute("autoplay", "true");
    videoElement.setAttribute("playsinline", "true");

    const isLiveKitTrack = previewStream instanceof Track;

    if (isLiveKitTrack) {
      const track = previewStream as Track;
      track.attach(videoElement);
      // LiveKit attach sets srcObject, but we should ensure it plays
      videoElement.play().catch((err) => {
        if (err.name !== "NotAllowedError" && err.name !== "AbortError") {
          logLiveKitDebug?.("participant-tile", "play-failed", { err });
        }
      });

      return () => {
        track.detach(videoElement);
      };
    } else {
      const mediaStream = previewStream as MediaStream | null;
      if (videoElement.srcObject !== mediaStream) {
        videoElement.srcObject = mediaStream;
        if (mediaStream instanceof MediaStream) {
          mediaStream.getVideoTracks().forEach((t) => {
            t.enabled = true;
          });
        }
      }

      const tryPlay = () => {
        videoElement.play().catch((err) => {
          if (err.name !== "AbortError") {
            // Try again once after a short delay if it fails
            setTimeout(() => {
              if (videoRef.current) videoRef.current.play().catch(() => {});
            }, 200);
          }
        });
      };

      tryPlay();

      return () => {
        if (videoElement.srcObject === mediaStream) {
          videoElement.srcObject = null;
        }
      };
    }
  }, [previewStream]);

  // Suspend/resume the local preview with window focus. Kept in its own effect
  // so it does not re-attach the stream — pausing is enough to stop the decode,
  // and detaching would make coming back cost a fresh negotiation.
  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement || !previewStream) {
      return;
    }

    // The live DOM, not previewSuspended alone: Windows blurs the window during
    // the fullscreen transition, so the blur lands a render before
    // fullscreenchange does and we would pause the very video we are promoting
    // to the whole screen — fullscreen opening on a frozen frame.
    const presenting =
      containerRef.current !== null &&
      document.fullscreenElement === containerRef.current;

    if (previewSuspended && !presenting) {
      videoElement.pause();
      return;
    }

    videoElement.play().catch(() => {
      // Autoplay can be refused while the window is still coming forward; the
      // next focus event retries.
    });
  }, [previewSuspended, previewStream]);

  const emoteFlash = useLobbyEmoteFlash(participant.userId);

  // The face is the whole tile when there is no video, so it is sized for that
  // rather than for a list row. The container queries in features/lobby.css
  // step it back down as the tile narrows — antd writes the size inline, so
  // those have to win with !important.
  // In its owner's colour when there is no picture, like every face in the app.
  const face = (
    <Avatar
      size={isCompact ? 44 : 88}
      src={avatarUrl}
      className="ct-lobby-avatar-container"
      style={hueStyle(participant.userId)}
      icon={<BlankFace />}
    />
  );

  return (
    <article
      className={[
        "ct-lobby-participant-tile",
        "ct-stagger-entry",
        participant.speaking ? "speaking" : "",
        emoteFlash ? "emoting" : "",
        participant.isLocalUser ? "local-user" : "",
        isSelected ? "selected" : "",
        isFocusedLayout ? "focused" : "",
        isCompact ? "compact" : "",
        kind === "screen" ? "screen-share" : "",
        participant.isPlaceholder ? "ct-call-placeholder-pulsing" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={participant.username}
      aria-pressed={!participant.isLocalUser && isSelected ? true : undefined}
      onContextMenu={onContextMenu}
      onClick={!participant.isLocalUser && !participant.isPlaceholder ? onActivate : undefined}

      onDoubleClick={handleDoubleClick}
    >
      {emoteFlash && (
        <span className="ct-lobby-tile-emote-flash" aria-live="polite">
          <span aria-hidden="true">🔊</span>
          <span>{emoteFlash.label}</span>
        </span>
      )}

      {/* Both chips sit in one top-LEFT strip. The audience badge used to be
          parked top-right at the same 12px inset as the fullscreen button,
          which is drawn a layer above it — so hovering a screen tile covered
          "who is watching" with the control that expands it. */}
      {/* What this tile is broadcasting, said on the picture: a red "CANLI"
          on a screen share, a blue "Kamera" on a camera. */}
      {kind === "camera" && !participant.isPlaceholder && (
        <div className="ct-lobby-tile-topbar">
          <span className="ct-lobby-tile-kind-badge camera" title="Kamera açık">
            <VideoCameraOutlined />
            <span>Kamera</span>
          </span>
        </div>
      )}

      {kind === "screen" && (
        <div className="ct-lobby-tile-topbar">
          <span className="ct-lobby-tile-kind-badge live" title="Ekran paylaşımı">
            <span className="ct-live-dot" aria-hidden="true" />
            <span>CANLI</span>
          </span>

          {!participant.isPlaceholder && (
            <ScreenWatcherBadge
              ownerUserId={participant.userId}
              nameByUserId={nameByUserId ?? {}}
            />
          )}
        </div>
      )}

      {showWatchPrompt && (
        <div
          className={`ct-lobby-tile-watch-prompt${streamPreviewLobbyId ? " with-preview" : ""}`}
        >
          {/* Behind the prompt, mounted only while it shows: the frame is
              polled for exactly as long as somebody can see it. */}
          {streamPreviewLobbyId ? (
            <StreamPreviewImage
              lobbyId={streamPreviewLobbyId}
              userId={participant.userId}
              className="ct-lobby-tile-stream-preview"
            />
          ) : null}
          <DesktopOutlined  />
          <span className="ct-lobby-tile-watch-title">
            {participant.username} yayında
          </span>
          <button
            type="button"
            onClick={(event) => {
              // The tile itself handles click as "focus this participant".
              event.stopPropagation();
              onWatchScreen?.(participant.userId);
            }}
            className="ct-lobby-tile-watch-btn"
          >
            Yayını izle
          </button>
          <span className="ct-lobby-tile-watch-hint">
            Bırakmak için sağ tıklayın
          </span>
        </div>
      )}

      {hasMedia && (
        <div
          ref={containerRef}
          className={`ct-lobby-video-container ${isFullscreen ? "fullscreen" : ""}`}
          onDoubleClick={handleDoubleClick}
        >
          {engineSurface ? (
            <ScreenEngineViewer watch={engineSurface} videoClassName="ct-lobby-tile-video" />
          ) : (
            <video
              ref={videoRef}
              className="ct-lobby-tile-video"
              autoPlay
              playsInline
              muted
              onLoadedMetadata={handleVideoLoadedMetadata}
              onEmptied={() => setHasVideoTrack(false)}
            />
          )}
          {isStreamPaused && (
            <div className="ct-lobby-tile-stream-paused" role="status">
              İndirme hızın yetmedi, yayın duraklatıldı
            </div>
          )}
          {canUsePictureInPicture && (
            <Tooltip title={isPictureInPicture ? "Küçük ekranı kapat" : "Küçük ekranda aç"}>
              <button
                onClick={handleTogglePictureInPicture}
                aria-label={isPictureInPicture ? "Küçük ekranı kapat" : "Küçük ekranda aç"}
                className={`ct-lobby-tile-pip-btn ${isPictureInPicture ? "active" : ""}`}
              >
                <PicRightOutlined />
              </button>
            </Tooltip>
          )}
          {isFullscreen ? (
            <Tooltip title="Tam ekrandan çık">
              <button
                onClick={handleToggleFullscreen}
                aria-label="Tam ekrandan çık"
                className="ct-lobby-tile-fullscreen-exit-btn"
              >
                <FullscreenExitOutlined  />
              </button>
            </Tooltip>
          ) : (
            <Tooltip title="Tam ekran">
              <button
                onClick={handleToggleFullscreen}
                aria-label="Tam ekran"
                className="ct-lobby-tile-fullscreen-btn"
              >
                <FullscreenOutlined  />
              </button>
            </Tooltip>
          )}
        </div>
      )}

      <div
        className={`ct-lobby-tile-center-logo ${hasMedia ? "media-on" : ""}`}
        aria-hidden="true"
      >
        {/* Ringing while this is someone the call is waiting on. */}
        {participant.isPlaceholder ? (
          <span className="ct-ring-ripple">{face}</span>
        ) : (
          face
        )}
      </div>

      {/* A placeholder tile is someone the call is waiting on. The dimmed,
          dashed tile says "not here yet"; this says why. */}
      {participant.isPlaceholder && (
        <span className="ct-lobby-tile-ringing">
          Aranıyor
          <span className="ct-ring-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </span>
      )}

      <footer className="ct-lobby-tile-footer">
        <div className="ct-lobby-tile-userline" aria-label="Kullanıcı durum simgeleri">
          {participant.isLocalUser ? (
            <AudioDeviceDropdown
              kind="input"
              devices={audioInputDevices}
              selectedDeviceId={selectedAudioInputDeviceId}
              onSelectDevice={onSelectAudioInputDevice || (() => {})}
            >
              <span
                className={`ct-lobby-flag ${micOpen ? "active" : "inactive"}`}
                title="Sağ tık: giriş cihazı"
              >
                {micOpen ? <AudioOutlined /> : <AudioMutedOutlined />}
              </span>
            </AudioDeviceDropdown>
          ) : (
            <Tooltip title={localAudioMuted ? "Siz susturdunuz" : (micOpen ? "Mikrofon açık" : "Mikrofon kapalı")}>
              <span className={`ct-lobby-flag ${localAudioMuted ? "muted" : (micOpen ? "active" : "inactive")}`}>
                {localAudioMuted || !micOpen ? <AudioMutedOutlined /> : <AudioOutlined />}
              </span>
            </Tooltip>
          )}

          {!headphoneOpen &&
            (participant.isLocalUser ? (
              <AudioDeviceDropdown
                kind="output"
                devices={audioOutputDevices}
                selectedDeviceId={selectedAudioOutputDeviceId}
                onSelectDevice={onSelectAudioOutputDevice || (() => {})}
              >
                <span className="ct-lobby-flag inactive" title="Sağ tık: çıkış cihazı">
                  <CustomerServiceOutlined className="ct-icon-slashed" />
                </span>
              </AudioDeviceDropdown>
            ) : (
              <Tooltip title="Sesi kapalı">
                <span className="ct-lobby-flag inactive">
                  <CustomerServiceOutlined className="ct-icon-slashed" />
                </span>
              </Tooltip>
            ))}

          <p title={participant.username}>
            {kind === "screen" ? `${participant.username} · Ekran` : participant.username}
          </p>

          {participant.isLocalUser && kind !== "screen" && (
            <span className="ct-lobby-tile-you">SEN</span>
          )}

          {participant.cameraEnabled && kind !== "screen" && (
            <span className="ct-lobby-flag" title="Kamera açık">
              <VideoCameraOutlined />
            </span>
          )}

          {participant.screenSharing && (
            <Tooltip title={localScreenAudioMuted ? "Yayın sesini susturdunuz" : "Ekran paylaşımı açık"}>
              <span className={`ct-lobby-flag ${localScreenAudioMuted ? "muted" : "signal"}`}>
                {localScreenAudioMuted ? (
                  <MutedOutlined  />
                ) : (
                  <DesktopOutlined  />
                )}
              </span>
            </Tooltip>
          )}

          {connectionQuality !== "unknown" &&
            connectionQuality !== "excellent" && (
              <Tooltip title={CONNECTION_QUALITY_LABEL[connectionQuality]}>
                <span
                  className={`ct-lobby-flag ${CONNECTION_QUALITY_CLASS[connectionQuality]}`}
                >
                  <SignalFilled />
                </span>
              </Tooltip>
            )}
        </div>
      </footer>
    </article>
  );
}



// The stage re-renders on every active-speaker signal from LiveKit — several
// times a second while anyone is talking — and rebuilds the whole slot list, so
// every tile got a brand-new `participant` object and re-rendered its <video>
// subtree even when nothing about it had changed.
//
// The two callback props are deliberately NOT compared: LobbyStageView builds
// them as inline arrows, so they are new on every render and a default
// shallow-equal memo would never hit. They are safe to ignore because the only
// thing they close over is the participant, which IS compared, and the handlers
// themselves only call setState updaters.
export const LobbyParticipantTile = memo(
  LobbyParticipantTileImpl,
  (previous, next) => {
    const a = previous.participant;
    const b = next.participant;

    return (
      a.userId === b.userId &&
      a.username === b.username &&
      a.muted === b.muted &&
      a.serverMuted === b.serverMuted &&
      a.deafened === b.deafened &&
      a.speaking === b.speaking &&
      a.isLocalUser === b.isLocalUser &&
      a.isPlaceholder === b.isPlaceholder &&
      a.screenProvider === b.screenProvider &&
      a.screenProducerId === b.screenProducerId &&
      previous.avatarUrl === next.avatarUrl &&
      previous.previewStream === next.previewStream &&
      previous.kind === next.kind &&
      previous.isSelected === next.isSelected &&
      previous.isFocusedLayout === next.isFocusedLayout &&
      previous.isCompact === next.isCompact &&
      previous.localAudioMuted === next.localAudioMuted &&
      previous.localScreenAudioMuted === next.localScreenAudioMuted &&
      previous.isWatchingScreen === next.isWatchingScreen &&
      previous.streamPreviewLobbyId === next.streamPreviewLobbyId &&
      previous.audioInputDevices === next.audioInputDevices &&
      previous.audioOutputDevices === next.audioOutputDevices &&
      previous.selectedAudioInputDeviceId === next.selectedAudioInputDeviceId &&
      previous.selectedAudioOutputDeviceId === next.selectedAudioOutputDeviceId
    );
  },
);
