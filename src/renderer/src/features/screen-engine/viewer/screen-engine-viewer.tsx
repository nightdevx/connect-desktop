import { useEffect, useRef } from "react";
import { screenEngineService } from "@/features/screen-share";
import { subscribe } from "../frame-source";
import { decodeCaps } from "./codecs";
import { startCursorOverlay } from "./cursor-overlay";
import { startViewerSession } from "./viewer-session";

// The picture of one engine share. Plumbing only: tiles place and style it (F7.5).
// The wrapper only anchors the cursor canvas over the video.
export function ScreenEngineViewer({ shareId, className }: { shareId: string; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cursorRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    return startViewerSession(shareId, video, {
      subscribe,
      decodeCaps,
      sendDecodeFailed: screenEngineService.decodeFailed,
      sendDecodeCaps: screenEngineService.decodeCaps,
      sendViewerReport: screenEngineService.viewerReport,
    });
  }, [shareId]);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = cursorRef.current;
    return video && canvas ? startCursorOverlay(shareId, video, canvas, subscribe) : undefined;
  }, [shareId]);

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
