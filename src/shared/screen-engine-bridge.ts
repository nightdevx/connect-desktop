import type {
  DecodeCapsCommand,
  DecodeFailedCommand,
  EngineEvent,
  FrameChannelInfo,
  ProbeResultEvent,
  SelfPreviewCommand,
  ShareSource,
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
export type ScreenEngineDecodeFailedPayload = Omit<DecodeFailedCommand, "type">;
export type ScreenEngineDecodeCapsPayload = Omit<DecodeCapsCommand, "type">;
export type ScreenEngineSelfPreviewPayload = Omit<SelfPreviewCommand, "type">;

/** attach(): the engine's health and whether this client says `ekran-share`. */
export interface ScreenEngineAttachAnswer {
  health: ScreenEngineHealth;
  ekranShare: boolean;
}

/** The backend's POST /ekran/ticket body. */
export interface EkranTicketRequest {
  kind: "publish" | "watch";
  room: { kind: "lobby" | "call"; id: string };
  /** watch only; for a publish the backend mints it. */
  shareId?: string;
  osBuild: number;
}

/** Its answer. A share always uses this shareId, never one of its own. */
export interface EkranTicket {
  ticket: string;
  controlUrl: string;
  expiresAt: string;
  shareId: string;
}

/**
 * A ticket asked through main, which adds osBuild and, for a publish, turns
 * the picker's source into the engine's (it knows the monitors' bounds).
 */
export interface ScreenEngineTicketPayload {
  kind: EkranTicketRequest["kind"];
  room: EkranTicketRequest["room"];
  /** watch only. */
  shareId?: string;
  /** publish only: the picker's source id and its display_id. */
  source?: { id: string; displayId: string | null };
}

export interface ScreenEngineTicket extends EkranTicket {
  /** The engine's source for a publish; null for a watch. */
  source: ShareSource | null;
}

export type ScreenEngineBridgeEvent = EngineEvent;
export type { FrameChannelInfo, ProbeResultEvent };
