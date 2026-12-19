import type { DesktopResult } from "@shared/desktop-api-types";
import type {
  ScreenEngineHealth,
  ScreenEngineProbePayload,
  ScreenEngineStartSharePayload,
  ScreenEngineStopSharePayload,
  ScreenEngineUnwatchPayload,
  ScreenEngineViewerReportPayload,
  ScreenEngineWatchPayload,
} from "@shared/screen-engine-bridge";
import type { EngineEvent, ProbeResultEvent } from "@shared/screen-engine-protocol";

// The renderer's side of the screen engine bridge (main/ipc/handlers/
// screen-engine-handlers.ts). Calls resolve a result, never throw; an
// older preload without the bridge answers DESKTOP_BRIDGE_OUTDATED.

const bridgeOutdated = {
  ok: false,
  error: {
    code: "DESKTOP_BRIDGE_OUTDATED",
    message: "Masaüstü API güncel değil. Uygulamayı tamamen kapatıp yeniden başlatın.",
    statusCode: 409,
  },
} satisfies DesktopResult<never>;

type Sent = DesktopResult<{ sent: true }>;

const PROBE_TIMEOUT_MS = 15_000;

const call = <P>(
  name: "screenEngineStartShare" | "screenEngineStopShare" | "screenEngineWatch" | "screenEngineUnwatch" | "screenEngineViewerReport",
  payload: P,
): Promise<Sent> => {
  const fn = window.desktopApi[name] as ((payload: P) => Promise<Sent>) | undefined;
  return typeof fn === "function" ? fn(payload) : Promise.resolve(bridgeOutdated as Sent);
};

export const screenEngineService = {
  /** Subscribes this page to engine events and health; resolves the current health. */
  attach: (): Promise<DesktopResult<{ health: ScreenEngineHealth }>> =>
    typeof window.desktopApi.screenEngineAttach === "function"
      ? window.desktopApi.screenEngineAttach()
      : Promise.resolve(bridgeOutdated as DesktopResult<{ health: ScreenEngineHealth }>),

  startShare: (payload: ScreenEngineStartSharePayload) => call("screenEngineStartShare", payload),
  stopShare: (payload: ScreenEngineStopSharePayload) => call("screenEngineStopShare", payload),
  watch: (payload: ScreenEngineWatchPayload) => call("screenEngineWatch", payload),
  unwatch: (payload: ScreenEngineUnwatchPayload) => call("screenEngineUnwatch", payload),
  viewerReport: (payload: ScreenEngineViewerReportPayload) => call("screenEngineViewerReport", payload),

  /** Asks the engine what this machine can encode; the answer is the matching probeResult. */
  probe: async (): Promise<DesktopResult<ProbeResultEvent["caps"]>> => {
    const { screenEngineProbe, onScreenEngineEvent } = window.desktopApi;
    if (typeof screenEngineProbe !== "function" || typeof onScreenEngineEvent !== "function") {
      return bridgeOutdated as DesktopResult<ProbeResultEvent["caps"]>;
    }
    const id = `probe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let finish: (result: DesktopResult<ProbeResultEvent["caps"]>) => void = () => undefined;
    const answer = new Promise<DesktopResult<ProbeResultEvent["caps"]>>((resolve) => {
      finish = resolve;
    });
    const off = onScreenEngineEvent((event) => {
      if (event.type === "probeResult" && event.id === id) {
        finish({ ok: true, data: event.caps });
      } else if (event.type === "error" && event.id === id) {
        finish({ ok: false, error: { code: event.code, message: event.message, statusCode: 500 } });
      }
    });
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: { code: "SCREEN_ENGINE_TIMEOUT", message: "Ekran motoru yanıt vermedi.", statusCode: 504 },
        }),
      PROBE_TIMEOUT_MS,
    );
    try {
      const sent = await screenEngineProbe({ id } satisfies ScreenEngineProbePayload);
      if (!sent.ok) {
        finish({ ok: false, error: sent.error });
      }
      return await answer;
    } finally {
      clearTimeout(timer);
      off();
    }
  },

  onEvent: (listener: (event: EngineEvent) => void): (() => void) =>
    typeof window.desktopApi.onScreenEngineEvent === "function"
      ? window.desktopApi.onScreenEngineEvent(listener)
      : () => undefined,

  onHealth: (listener: (health: ScreenEngineHealth) => void): (() => void) =>
    typeof window.desktopApi.onScreenEngineHealth === "function"
      ? window.desktopApi.onScreenEngineHealth(listener)
      : () => undefined,
};
