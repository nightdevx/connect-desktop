import type { EkranCaps } from "@shared/media-diagnostics";
import type { ScreenCaptureSourceDescriptor } from "@shared/desktop-api-types";
import { useEffect, useMemo, useState } from "react";
import { getVisibleScreenShareQualityOptions } from "./constants";
import { screenEngineService } from "./engine-service";
import type { ScreenShareQualityOption, ScreenShareQualityPreset } from "./types";

/**
 * The share dialog's presets. The route is only settled when the share starts
 * (provider-routing.ts); here the first two of its checks stand in: this client
 * says ekran-share and the engine is not unhealthy. A share that then falls back
 * to LiveKit runs "Ultra 60" as 2160p30 (toLiveKitScreenShareQuality).
 */
export const useScreenShareQualityOptions = (
  isOpen: boolean,
  source: ScreenCaptureSourceDescriptor | null,
  selected: ScreenShareQualityPreset,
  select: (preset: ScreenShareQualityPreset) => void,
): ScreenShareQualityOption[] => {
  const [engine, setEngine] = useState<{ onEkran: boolean; caps: EkranCaps | null }>({ onEkran: false, caps: null });

  // Asked once per opening, like the running-game lookup beside it.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const attached = await screenEngineService.attach();
      const onEkran = attached.ok && attached.data?.ekranShare === true && attached.data.health !== "unhealthy";
      const context = onEkran ? await window.desktopApi.getMediaDiagnosticsContext?.() : null;
      if (!cancelled) {
        setEngine({ onEkran, caps: context?.ok ? (context.data?.ekranCaps ?? null) : null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const displaySizePx = source?.kind === "screen" ? (source.sizePx ?? null) : null;
  const options = useMemo(
    () =>
      getVisibleScreenShareQualityOptions({
        path: engine.onEkran ? "ekran" : "livekit",
        displaySizePx,
        engineCaps: engine.caps,
      }),
    [engine, displaySizePx],
  );

  // Another monitor, or an engine that went away, can take the picked preset off the list.
  const hidden = !options.some((option) => option.id === selected);
  useEffect(() => {
    if (hidden) {
      select("ultra");
    }
  }, [hidden, select]);

  return options;
};
