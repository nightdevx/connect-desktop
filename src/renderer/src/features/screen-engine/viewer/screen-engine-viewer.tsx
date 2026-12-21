import { useEffect, useRef } from "react";
import { screenEngineService } from "@/features/screen-share";
import { subscribe } from "../frame-source";
import { decodeCaps } from "./codecs";
import { startViewerSession } from "./viewer-session";

// The picture of one engine share. Plumbing only: tiles place and style it (F7.5).
export function ScreenEngineViewer({ shareId, className }: { shareId: string; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);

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
    });
  }, [shareId]);

  return <video ref={videoRef} className={className} autoPlay muted playsInline />;
}
