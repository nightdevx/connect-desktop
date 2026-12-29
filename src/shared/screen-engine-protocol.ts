// What main and the screen engine (ekran-engine.exe) say to each other: one
// JSON object per line, commands on the engine's stdin, events on its stdout.
//
// A mirror of the engine's IPC schema, protocol 1. screen-engine-ipc.schema.json
// next to this file is a copy of the engine's own; scripts/check-screen-engine.cjs
// compares every type here with it, and scripts/copy-engine.mjs refuses an
// engine build whose schema differs from the copy.

export const ENGINE_PROTOCOL_VERSION = 1;

export type CodecName = "h264" | "hevc" | "av1";

/** One codec this machine decodes; passed through to the server unchanged. */
export interface CodecCap {
  codec: CodecName;
  hw: boolean;
  maxW: number;
  maxH: number;
  maxFps: number;
}

/** The video element: CSS pixels, devicePixelRatio, display mode, refresh rate. */
export interface Viewport {
  w: number;
  h: number;
  dpr: number;
  fullscreen: boolean;
  pip: boolean;
  refreshHz: number;
}

export type EngineEndReason =
  | "stopped"
  | "sourceClosed"
  | "ticketRejected"
  | "serverEnded"
  | "network"
  | "deviceLost"
  | "unsupported"
  | "internal";

export type ShareSource =
  // rect: the monitor's bounds in physical pixels (screen.dipToScreenRect).
  | { kind: "display"; displayId: string; rect: { x: number; y: number; w: number; h: number } }
  // index: the n of Electron's screen:<n>:0, for a monitor without a usable display_id.
  | { kind: "screen"; index: number }
  // hwnd in decimal, from Electron's window:<hwnd>:0 source id.
  | { kind: "window"; hwnd: string };

export interface SharePreset {
  width: number;
  height: number;
  fps: number;
  maxBitrateKbps: number;
}

// --- commands (stdin) --------------------------------------------------------

export interface ProbeCommand {
  type: "probe";
  id?: string;
}

export interface StartShareCommand {
  type: "startShare";
  id?: string;
  shareId: string;
  ticket: string;
  controlUrl: string;
  source: ShareSource;
  preset: SharePreset;
  audio: boolean;
  roomKind: "room" | "call";
  /** Call frame key (deriveCallKey), base64; required when roomKind is call. Stays in the engine. */
  e2eeKey?: string | null;
}

export interface StopShareCommand {
  type: "stopShare";
  id?: string;
  shareId: string;
}

export interface WatchCommand {
  type: "watch";
  id?: string;
  shareId: string;
  ticket: string;
  controlUrl: string;
  e2eeKey?: string | null;
  decode: CodecCap[];
  viewport: Viewport;
}

export interface UnwatchCommand {
  type: "unwatch";
  id?: string;
  shareId: string;
}

/** Figures since the previous report, not cumulative. */
export interface ViewerReportCommand {
  type: "viewerReport";
  id?: string;
  shareId: string;
  viewport: Viewport;
  decodeMsP95: number;
  droppedFrames: number;
  freezes: number;
}

/** The viewer could not decode `frameNo` of `stream`; the engine asks for recovery. */
export interface DecodeFailedCommand {
  type: "decodeFailed";
  id?: string;
  shareId: string;
  /** The u8 stream id (codec epoch). */
  stream: number;
  frameNo: number;
  /**
   * true: the decoder was reset or rebuilt and holds no reference frame, so the
   * engine forgets the stream's LTRs. false: frames were dropped (decode queue
   * full) with the references intact, so LTR recovery still works.
   */
  reset: boolean;
}

/** What this machine decodes now, for a running watch; replaces the watch's `decode`. */
export interface DecodeCapsCommand {
  type: "decodeCaps";
  id?: string;
  shareId: string;
  decode: CodecCap[];
}

/** The sharer's own preview (F7.5b): raw NV12 pictures on the frame channel while on. */
export interface SelfPreviewCommand {
  type: "selfPreview";
  id?: string;
  shareId: string;
  on: boolean;
  /** The engine clamps the box to 16–1280 × 16–720. */
  maxWidth: number;
  maxHeight: number;
}

export type EngineCommand =
  | ProbeCommand
  | StartShareCommand
  | StopShareCommand
  | WatchCommand
  | UnwatchCommand
  | ViewerReportCommand
  | DecodeFailedCommand
  | DecodeCapsCommand
  | SelfPreviewCommand;

// --- events (stdout) ---------------------------------------------------------

export interface ReadyEvent {
  type: "ready";
  version: string;
  protocol: typeof ENGINE_PROTOCOL_VERSION;
  pid: number;
  /** The loopback WebSocket the renderer reads frames from; absent when it could not bind. */
  frameChannel?: FrameChannelInfo;
}

/** Port on 127.0.0.1 and this engine run's token (64 hex digits). */
export interface FrameChannelInfo {
  port: number;
  token: string;
}

export interface BackendProbe {
  backend: "nvenc" | "vpl" | "mf" | "software";
  available: boolean;
  caps: Record<string, unknown> | null;
  reason: string | null;
}

export interface AdapterProbe {
  /** 16 hex digits. */
  luid: string;
  vendor: "nvidia" | "intel" | "amd" | "microsoft" | "other";
  vendorId: number;
  deviceId: number;
  name: string;
  driverVersion: string | null;
  isSoftware: boolean;
  backends: BackendProbe[];
}

export interface ProbeResultEvent {
  type: "probeResult";
  id?: string;
  caps: {
    adapters: AdapterProbe[];
    software: BackendProbe;
    error: string | null;
  };
}

// reason is always set when state is "ended".
export interface ShareStateEvent {
  type: "shareState";
  id?: string;
  shareId: string;
  state: "starting" | "live" | "reconnecting" | "ended";
  reason?: EngineEndReason;
  message?: string;
}

export interface WatchStateEvent {
  type: "watchState";
  id?: string;
  shareId: string;
  state: "connecting" | "watching" | "reconnecting" | "ended";
  reason?: EngineEndReason;
  message?: string;
}

/**
 * One share's figures in `stats` (the F7.7 telemetry contract; meanings in the
 * engine's docs/engine-ipc.md). Rates over about the last second, counters
 * since the share started. A type, not an interface: it is read as a record.
 */
export type EngineShareStats = {
  shareId: string;
  encodeMs: number;
  fps: number;
  bitrateBps: number;
  estimateBps: number;
  lossPct: number;
  fecPct: number;
  nacks: number;
  ltrRecoveries: number;
  keyFrames: number;
  skippedFrames: number;
  encoder?: string | null;
  codec?: string | null;
};

export interface StatsEvent {
  type: "stats";
  shares: EngineShareStats[];
  watches: Record<string, unknown>[];
}

export interface PreviewEvent {
  type: "preview";
  shareId: string;
  /** JPEG, base64. */
  jpeg: string;
}

export interface WatchersEvent {
  type: "watchers";
  shareId: string;
  userIds: string[];
}

export interface EngineErrorEvent {
  type: "error";
  id?: string;
  code: "bad_json" | "line_too_long" | "unknown_command" | "invalid_command" | "not_implemented" | "internal";
  message: string;
}

export type EngineEvent =
  | ReadyEvent
  | ProbeResultEvent
  | ShareStateEvent
  | WatchStateEvent
  | StatsEvent
  | PreviewEvent
  | WatchersEvent
  | EngineErrorEvent;
