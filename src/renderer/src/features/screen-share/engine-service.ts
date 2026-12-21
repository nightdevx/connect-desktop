import type { DesktopResult } from "@shared/desktop-api-types";
import type {
  FrameChannelInfo,
  ScreenEngineAttachAnswer,
  ScreenEngineDecodeCapsPayload,
  ScreenEngineDecodeFailedPayload,
  ScreenEngineHealth,
  ScreenEngineProbePayload,
  ScreenEngineSelfPreviewPayload,
  ScreenEngineStartSharePayload,
  ScreenEngineStopSharePayload,
  ScreenEngineTicket,
  ScreenEngineTicketPayload,
  ScreenEngineUnwatchPayload,
  ScreenEngineViewerReportPayload,
  ScreenEngineWatchPayload,
} from "@shared/screen-engine-bridge";
import type { EngineEvent, ProbeResultEvent } from "@shared/screen-engine-protocol";

// The renderer's side of the screen engine bridge (main/ipc/handlers/
// screen-engine-handlers.ts). Calls resolve a result, never throw: an
// older preload without the bridge answers DESKTOP_BRIDGE_OUTDATED, and an
// invoke that rejects (a channel main does not have) SCREEN_ENGINE_IPC_FAILED.

const bridgeOutdated = {
  ok: false,
  error: {
    code: "DESKTOP_BRIDGE_OUTDATED",
    message: "Masaüstü API güncel değil. Uygulamayı tamamen kapatıp yeniden başlatın.",
    statusCode: 409,
  },
} satisfies DesktopResult<never>;

const PROBE_TIMEOUT_MS = 15_000;

const guarded = async <T>(invoke: () => Promise<DesktopResult<T>>): Promise<DesktopResult<T>> => {
  try {
    return await invoke();
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "SCREEN_ENGINE_IPC_FAILED",
        message: error instanceof Error ? error.message : String(error),
        statusCode: 500,
      },
    };
  }
};

const call = <P, T = { sent: true }>(
  name:
    | "screenEngineAttach"
    | "screenEngineTicket"
    | "screenEngineStartShare"
    | "screenEngineStopShare"
    | "screenEngineWatch"
    | "screenEngineUnwatch"
    | "screenEngineViewerReport"
    | "screenEngineFrameChannel"
    | "screenEngineDecodeFailed"
    | "screenEngineDecodeCaps"
    | "screenEngineSelfPreview",
  payload?: P,
): Promise<DesktopResult<T>> => {
  const fn = window.desktopApi[name] as ((payload?: P) => Promise<DesktopResult<T>>) | undefined;
  return typeof fn === "function" ? guarded(() => fn(payload)) : Promise.resolve(bridgeOutdated as DesktopResult<T>);
};

export const screenEngineService = {
  /** Subscribes this page to engine events and health; resolves the health and whether this client says ekran-share. */
  attach: () => call<never, ScreenEngineAttachAnswer>("screenEngineAttach"),

  /** A share or watch ticket from the backend; any failure means LiveKit. */
  ticket: (payload: ScreenEngineTicketPayload) => call<ScreenEngineTicketPayload, ScreenEngineTicket>("screenEngineTicket", payload),

  startShare: (payload: ScreenEngineStartSharePayload) => call("screenEngineStartShare", payload),
  stopShare: (payload: ScreenEngineStopSharePayload) => call("screenEngineStopShare", payload),
  watch: (payload: ScreenEngineWatchPayload) => call("screenEngineWatch", payload),
  unwatch: (payload: ScreenEngineUnwatchPayload) => call("screenEngineUnwatch", payload),
  viewerReport: (payload: ScreenEngineViewerReportPayload) => call("screenEngineViewerReport", payload),
  decodeFailed: (payload: ScreenEngineDecodeFailedPayload) => call("screenEngineDecodeFailed", payload),
  decodeCaps: (payload: ScreenEngineDecodeCapsPayload) => call("screenEngineDecodeCaps", payload),
  /** The sharer's own preview on the frame channel (F7.5b). */
  selfPreview: (payload: ScreenEngineSelfPreviewPayload) => call("screenEngineSelfPreview", payload),

  /** The engine's frame channel (port and token); starts the engine. */
  frameChannel: () => call<never, FrameChannelInfo>("screenEngineFrameChannel"),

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
      const sent = await guarded(() => screenEngineProbe({ id } satisfies ScreenEngineProbePayload));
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
