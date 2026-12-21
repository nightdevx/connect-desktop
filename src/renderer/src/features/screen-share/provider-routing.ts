import type { DesktopResult } from "@shared/desktop-api-types";
import type {
  ScreenEngineAttachAnswer,
  ScreenEngineStartSharePayload,
  ScreenEngineStopSharePayload,
  ScreenEngineTicket,
  ScreenEngineTicketPayload,
} from "@shared/screen-engine-bridge";
import type { EngineEvent, ShareSource } from "@shared/screen-engine-protocol";

// Which way a share goes: the own screen system (ekran, the bundled engine) or
// LiveKit as before. Ekran only when the engine is not unhealthy, this client
// says ekran-share (F7.3's flag, which also holds the Windows check), the
// backend gave a ticket and, in a 1:1 call, the other side can watch it and
// the frame key is there. Anything else is LiveKit, silently.

/** The LiveKit participant attribute a client sets in a 1:1 call when it can watch an ekran share. */
export const EKRAN_CALL_ATTRIBUTE = "ct.ekran";

export type ShareRoute =
  // flag: this client has no ekran-share (or no engine at all).
  | { provider: "livekit"; reason: "flag" | "engine" | "peer" | "e2ee" | "ticket" }
  | {
      provider: "ekran";
      ticket: ScreenEngineTicket & { source: ShareSource };
      roomKind: "room" | "call";
      e2eeKey: string | null;
    };

export interface ShareRouteDeps {
  attach: () => Promise<DesktopResult<ScreenEngineAttachAnswer>>;
  ticket: (payload: ScreenEngineTicketPayload) => Promise<DesktopResult<ScreenEngineTicket>>;
  /** 1:1 call: whether the other side advertises EKRAN_CALL_ATTRIBUTE. */
  peerSupportsEkran: () => boolean;
  /** 1:1 call: the call's frame key for the engine, base64; null keeps the share on LiveKit. */
  callFrameKey: () => Promise<string | null>;
}

const CALL_PREFIX = "call_";

export const chooseShareProvider = async (
  share: { lobbyId: string; sourceId: string; displayId: string | null },
  deps: ShareRouteDeps,
): Promise<ShareRoute> => {
  const engine = (await deps.attach()).data;
  if (!engine?.ekranShare) {
    return { provider: "livekit", reason: "flag" };
  }
  if (engine.health === "unhealthy") {
    return { provider: "livekit", reason: "engine" };
  }
  const isCall = share.lobbyId.startsWith(CALL_PREFIX);
  if (isCall && !deps.peerSupportsEkran()) {
    return { provider: "livekit", reason: "peer" };
  }
  // A 1:1 share is end-to-end encrypted on LiveKit; without the key it stays there.
  const e2eeKey = isCall ? await deps.callFrameKey() : null;
  if (isCall && !e2eeKey) {
    return { provider: "livekit", reason: "e2ee" };
  }
  const ticket = await deps.ticket({
    kind: "publish",
    room: isCall
      ? { kind: "call", id: share.lobbyId.slice(CALL_PREFIX.length) }
      : { kind: "lobby", id: share.lobbyId },
    source: { id: share.sourceId, displayId: share.displayId },
  });
  const answer = ticket.ok ? ticket.data : undefined;
  if (!answer?.source) {
    return { provider: "livekit", reason: "ticket" };
  }
  return { provider: "ekran", ticket: { ...answer, source: answer.source }, roomKind: isCall ? "call" : "room", e2eeKey };
};

export interface EkranShareEngine {
  startShare: (payload: ScreenEngineStartSharePayload) => Promise<DesktopResult<{ sent: true }>>;
  stopShare: (payload: ScreenEngineStopSharePayload) => Promise<DesktopResult<{ sent: true }>>;
  onEvent: (listener: (event: EngineEvent) => void) => () => void;
}

/** Connecting, capturing and the first frame on the server; past this the share falls back. */
const GO_LIVE_TIMEOUT_MS = 10_000;

let startCount = 0;

/**
 * Starts the share on the engine and resolves true once it is live; false
 * when it ends, main or the engine refuses the command (the engine answers
 * with an `error` carrying the command's id) or it times out first (a
 * timed-out share is stopped). Never rejects.
 */
export const startEkranShare = (
  engine: EkranShareEngine,
  payload: ScreenEngineStartSharePayload,
  timeoutMs = GO_LIVE_TIMEOUT_MS,
): Promise<boolean> =>
  new Promise((resolve) => {
    const id = payload.id ?? `startShare-${++startCount}`;
    let settled = false;
    const finish = (live: boolean, stop = false): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      off();
      if (stop) {
        void engine.stopShare({ shareId: payload.shareId });
      }
      resolve(live);
    };
    const off = engine.onEvent((event) => {
      if (event.type === "error" && event.id === id) {
        finish(false);
        return;
      }
      if (event.type !== "shareState" || event.shareId !== payload.shareId) {
        return;
      }
      if (event.state === "live") {
        finish(true);
      } else if (event.state === "ended") {
        finish(false);
      }
    });
    const timer = setTimeout(() => finish(false, true), timeoutMs);
    void engine.startShare({ ...payload, id }).then((sent) => {
      if (!sent.ok) {
        finish(false);
      }
    });
  });
