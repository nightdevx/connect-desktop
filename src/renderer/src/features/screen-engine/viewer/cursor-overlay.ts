import type { EngineFrame } from "../frame-source";
import { contentRect, placeCursor, type ObjectFit } from "./cursor-map";
import { decodeCursorMessage, type CursorPosition, type CursorShape } from "./cursor-wire";

// Bound on the receiver's shape cache (the sender keeps 64 too).
const MAX_SHAPES = 64;

/** Messages the page could not use and shapes pushed out of the cache, for the viewer stats. */
export const cursorStats = { badMessages: 0, evictedShapes: 0 };

const toCanvas = (shape: CursorShape): HTMLCanvasElement => {
  const rgba = new Uint8ClampedArray(shape.bgra.length);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = shape.bgra[i + 2];
    rgba[i + 1] = shape.bgra[i + 1];
    rgba[i + 2] = shape.bgra[i];
    rgba[i + 3] = shape.bgra[i + 3];
  }
  const canvas = document.createElement("canvas");
  canvas.width = shape.width;
  canvas.height = shape.height;
  canvas.getContext("2d")?.putImageData(new ImageData(rgba, shape.width, shape.height), 0, 0);
  return canvas;
};

/** The cursor as last drawn: where it is and the image of its shape. */
export interface CurrentCursor {
  position: CursorPosition;
  shape: CursorShape;
  image: HTMLCanvasElement;
}

export interface CursorOverlay {
  stop: () => void;
  /** Null while there is no position or its shape is not known yet. */
  current: () => CurrentCursor | null;
}

/**
 * Draws the engine's cursor stream on `canvas`, which lies over `video`. The
 * cursor is not in the picture, so it follows the video's size, object-fit and
 * the display's pixel ratio. `onCursor` hears every cursor message (the PiP copy
 * draws it too).
 */
export function startCursorOverlay(
  shareId: string,
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  subscribe: (shareId: string, onFrame: (frame: EngineFrame) => void) => () => void,
  onCursor?: () => void,
): CursorOverlay {
  const shapes = new Map<number, { shape: CursorShape; image: HTMLCanvasElement }>();
  let position: CursorPosition | null = null;

  const draw = (): void => {
    const ctx = canvas.getContext("2d");
    const box = { width: video.clientWidth, height: video.clientHeight };
    if (!ctx || box.width === 0) {
      return;
    }
    // The canvas sits exactly on the video's box, wherever the wrapper puts it.
    Object.assign(canvas.style, {
      left: `${video.offsetLeft}px`,
      top: `${video.offsetTop}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    const dpr = window.devicePixelRatio || 1;
    const pixels = { width: Math.round(box.width * dpr), height: Math.round(box.height * dpr) };
    if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, box.width, box.height);
    const entry = position && shapes.get(position.shapeId);
    const frame = { width: video.videoWidth, height: video.videoHeight };
    if (!position || !entry || frame.width === 0) {
      return;
    }
    const fit = (getComputedStyle(video).objectFit === "cover" ? "cover" : "contain") as ObjectFit;
    const content = contentRect(frame, box, fit);
    const at = placeCursor(position, entry.shape, frame, content, dpr);
    if (at) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(content.x, content.y, content.width, content.height);
      ctx.clip();
      ctx.drawImage(entry.image, at.x, at.y, at.width, at.height);
      // The clip must not outlive this draw: the next one may have another picture box.
      ctx.restore();
    }
  };

  const unsubscribe = subscribe(shareId, (frame) => {
    if (frame.codec !== "cursor") {
      return;
    }
    const message = decodeCursorMessage(frame.data);
    if (!message) {
      cursorStats.badMessages += 1;
    } else if (message.type === "shape") {
      shapes.delete(message.id);
      shapes.set(message.id, { shape: message, image: toCanvas(message) });
      if (shapes.size > MAX_SHAPES) {
        shapes.delete(shapes.keys().next().value as number);
        cursorStats.evictedShapes += 1;
      }
    } else {
      position = message;
    }
    draw();
    onCursor?.();
  });
  const resizeObserver = new ResizeObserver(draw);
  resizeObserver.observe(video);
  video.addEventListener("resize", draw);
  video.addEventListener("loadedmetadata", draw);

  return {
    stop: () => {
      unsubscribe();
      resizeObserver.disconnect();
      video.removeEventListener("resize", draw);
      video.removeEventListener("loadedmetadata", draw);
    },
    current: () => {
      const entry = position && shapes.get(position.shapeId);
      return position && entry ? { position, shape: entry.shape, image: entry.image } : null;
    },
  };
}
