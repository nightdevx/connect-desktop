import { useEffect, useRef } from "react";
import type { EkranWatch } from "../ekran-watch";

interface ScreenEngineViewerProps {
  /** A watched share, or the sharer's own preview (self-preview.ts). */
  watch: Pick<EkranWatch, "mount">;
  /** The tile's own video class, so the picture looks like any other share's. */
  videoClassName: string;
}

// Where a tile shows an engine share. The picture and the cursor canvas belong
// to the watch (ekran-watch.ts) and only stay here while this is mounted; this
// wrapper fills the tile's video container, so fullscreen of that container
// keeps the cursor over the picture.
export function ScreenEngineViewer({ watch, videoClassName }: ScreenEngineViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    return host ? watch.mount(host, videoClassName) : undefined;
  }, [watch, videoClassName]);

  return <div ref={hostRef} style={{ position: "absolute", inset: 0 }} />;
}
