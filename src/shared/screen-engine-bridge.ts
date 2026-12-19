import type {
  EngineEvent,
  ProbeResultEvent,
  StartShareCommand,
  StopShareCommand,
  UnwatchCommand,
  ViewerReportCommand,
  WatchCommand,
} from "./screen-engine-protocol";

// What the renderer and main pass over the screen engine bridge
// (main/ipc/handlers/screen-engine-handlers.ts). The payloads are the engine's
// own commands without `type`: main adds it, so a renderer cannot ask for a
// command the bridge does not offer.

export type ScreenEngineHealth = "stopped" | "starting" | "ready" | "restarting" | "unhealthy";

export type ScreenEngineProbePayload = { id?: string };
export type ScreenEngineStartSharePayload = Omit<StartShareCommand, "type">;
export type ScreenEngineStopSharePayload = Omit<StopShareCommand, "type">;
export type ScreenEngineWatchPayload = Omit<WatchCommand, "type">;
export type ScreenEngineUnwatchPayload = Omit<UnwatchCommand, "type">;
export type ScreenEngineViewerReportPayload = Omit<ViewerReportCommand, "type">;

export type ScreenEngineBridgeEvent = EngineEvent;
export type { ProbeResultEvent };
