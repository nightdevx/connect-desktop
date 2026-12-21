import { useEffect, useRef } from "react";
import { screenEngineService } from "@/features/screen-share";
import { subscribe } from "../frame-source";
import { openAudioLoop } from "./audio-loop";
import { decodeCaps } from "./codecs";
import { startCursorOverlay } from "./cursor-overlay";
import { ScreenAudio } from "./screen-audio";
import { startViewerSession } from "./viewer-session";

interface ScreenEngineViewerProps {
  shareId: string;
  className?: string;
  /** The publisher's screen audio preference, today's per-share control (0–200). */
  audioVolumePercent?: number;
  audioMuted?: boolean;
}

// The picture and sound of one engine share. Plumbing only: tiles place and style it (F7.5).
// The wrapper only anchors the cursor canvas over the video.
export function ScreenEngineViewer({
  shareId,
  className,
  audioVolumePercent = 100,
  audioMuted = false,
}: ScreenEngineViewerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cursorRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<ScreenAudio | null>(null);
  const volumeRef = useRef({ percent: audioVolumePercent, muted: audioMuted });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    const loop = openAudioLoop();
    const audio = new ScreenAudio({ play: loop.write, loopLatencyMs: loop.latencyMs });
    audio.setVolume(volumeRef.current.percent, volumeRef.current.muted);
    audioRef.current = audio;
    const stop = startViewerSession(shareId, video, {
      subscribe,
      decodeCaps,
      sendDecodeFailed: screenEngineService.decodeFailed,
      sendDecodeCaps: screenEngineService.decodeCaps,
      sendViewerReport: screenEngineService.viewerReport,
      audio,
    });
    return () => {
      stop();
      audio.close();
      loop.close();
      audioRef.current = null;
    };
  }, [shareId]);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = cursorRef.current;
    return video && canvas ? startCursorOverlay(shareId, video, canvas, subscribe) : undefined;
  }, [shareId]);

  useEffect(() => {
    volumeRef.current = { percent: audioVolumePercent, muted: audioMuted };
    audioRef.current?.setVolume(audioVolumePercent, audioMuted);
  }, [audioVolumePercent, audioMuted]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <video ref={videoRef} className={className} autoPlay muted playsInline />
      <canvas
        ref={cursorRef}
        aria-hidden
        style={{ position: "absolute", pointerEvents: "none" }}
      />
    </div>
  );
}
