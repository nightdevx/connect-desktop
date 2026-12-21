import type { Viewport } from "@shared/screen-engine-protocol";

const SAMPLES = 20;

// The browser has no refresh-rate property: animation frames arrive once per refresh.
function measureRefreshHz(): Promise<number> {
  return new Promise((resolve) => {
    const times: number[] = [];
    const tick = (now: number): void => {
      times.push(now);
      if (times.length <= SAMPLES) {
        requestAnimationFrame(tick);
        return;
      }
      const gaps = times
        .slice(1)
        .map((t, i) => t - times[i])
        .sort((a, b) => a - b);
      resolve(Math.min(360, Math.max(24, Math.round(1000 / gaps[gaps.length >> 1]))));
    };
    requestAnimationFrame(tick);
  });
}

/**
 * The video's size in CSS pixels, pixel ratio, display mode and refresh rate, read
 * live, and `onChange` whenever one of them may have changed. A hidden page measures
 * its refresh rate when it is next shown; until then 60 is reported.
 */
export function watchViewport(video: HTMLVideoElement, onChange: () => void): { read: () => Viewport; stop: () => void } {
  let refreshHz = 60;
  let pipSize: { width: number; height: number } | null = null;
  let stopped = false;
  const remeasure = (): void => {
    void measureRefreshHz().then((hz) => {
      if (!stopped && hz !== refreshHz) {
        refreshHz = hz;
        onChange();
      }
    });
  };
  const modeChanged = (): void => {
    remeasure();
    onChange();
  };
  const observer = new ResizeObserver(onChange);
  observer.observe(video);
  const onEnterPip = (event: Event): void => {
    pipSize = (event as Event & { pictureInPictureWindow: { width: number; height: number } }).pictureInPictureWindow;
    modeChanged();
  };
  const onLeavePip = (): void => {
    pipSize = null;
    modeChanged();
  };
  // A new pixel ratio (another monitor, zoom) also means another refresh rate.
  let dprQuery: MediaQueryList | null = null;
  const watchDpr = (): void => {
    dprQuery?.removeEventListener("change", onDpr);
    dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprQuery.addEventListener("change", onDpr);
  };
  const onDpr = (): void => {
    watchDpr();
    modeChanged();
  };
  watchDpr();
  document.addEventListener("fullscreenchange", modeChanged);
  video.addEventListener("enterpictureinpicture", onEnterPip);
  video.addEventListener("leavepictureinpicture", onLeavePip);
  remeasure();

  return {
    read: () => {
      const pip = document.pictureInPictureElement === video;
      return {
        w: Math.round(pip && pipSize ? pipSize.width : video.clientWidth),
        h: Math.round(pip && pipSize ? pipSize.height : video.clientHeight),
        dpr: window.devicePixelRatio,
        fullscreen: document.fullscreenElement?.contains(video) ?? false,
        pip,
        refreshHz,
      };
    },
    stop: () => {
      stopped = true;
      observer.disconnect();
      dprQuery?.removeEventListener("change", onDpr);
      document.removeEventListener("fullscreenchange", modeChanged);
      video.removeEventListener("enterpictureinpicture", onEnterPip);
      video.removeEventListener("leavepictureinpicture", onLeavePip);
    },
  };
}
