import type { DesktopResult } from "@shared/desktop-api-types";
import type {
  ScreenEngineAttachAnswer,
  ScreenEngineHealth,
  ScreenEngineStartSharePayload,
  ScreenEngineStopSharePayload,
  ScreenEngineTicket,
  ScreenEngineTicketPayload,
} from "@shared/screen-engine-bridge";
import type { EngineEvent, SharePreset, ShareSource } from "@shared/screen-engine-protocol";

// Which way a share goes: the own screen system (ekran, the bundled engine) or
// LiveKit as before. Ekran only when the engine is not unhealthy, this client
// says ekran-share (F7.3's flag, which also holds the Windows check), the
// backend gave a ticket and, in a 1:1 call, the other side can watch it and
// the frame key is there. Anything else is LiveKit, silently.

/** The LiveKit participant attribute a client sets in a 1:1 call when it can watch an ekran share. */
export const EKRAN_CALL_ATTRIBUTE = "ct.ekran";

export type ShareRoute =
  // flag: this client has no ekran-share (or no engine at all).
  | { provider: "livekit"; reason: "flag" | "engine" | "peer" | "e2ee" }
  // code: what main or the backend refused the ticket with.
  | { provider: "livekit"; reason: "ticket"; code: string }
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
    return { provider: "livekit", reason: "ticket", code: ticket.error?.code ?? "no-source" };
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
 * timed-out share is stopped). onFailure hears why. Never rejects.
 */
export const startEkranShare = (
  engine: EkranShareEngine,
  payload: ScreenEngineStartSharePayload,
  timeoutMs = GO_LIVE_TIMEOUT_MS,
  onFailure?: (code: string) => void,
): Promise<boolean> =>
  new Promise((resolve) => {
    const id = payload.id ?? `startShare-${++startCount}`;
    let settled = false;
    /** failure: null once live. */
    const finish = (failure: string | null, stop = false): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      off();
      if (stop) {
        void engine.stopShare({ shareId: payload.shareId });
      }
      if (failure) {
        onFailure?.(failure);
      }
      resolve(!failure);
    };
    const off = engine.onEvent((event) => {
      if (event.type === "error" && event.id === id) {
        finish(event.code);
        return;
      }
      if (event.type !== "shareState" || event.shareId !== payload.shareId) {
        return;
      }
      if (event.state === "live") {
        finish(null);
      } else if (event.state === "ended") {
        finish(event.reason ?? "ended");
      }
    });
    const timer = setTimeout(() => finish("timeout", true), timeoutMs);
    void engine.startShare({ ...payload, id }).then((sent) => {
      if (!sent.ok) {
        finish(sent.error?.code ?? "not-sent");
      }
    });
  });

/** What an own engine share runs with; a restart or a settings change starts it again from this. */
export interface OwnEkranShareSpec {
  lobbyId: string;
  sourceId: string;
  displayId: string | null;
  preset: SharePreset;
  audio: boolean;
}

export interface OwnEkranShareDeps extends ShareRouteDeps, EkranShareEngine {
  onHealth: (listener: (health: ScreenEngineHealth) => void) => () => void;
}

export interface OwnEkranShareHooks {
  /** The route each go-live took; LiveKit routes carry why. */
  onRoute?: (route: { provider: "ekran" } | { provider: "livekit"; reason: string; code?: string }) => void;
  /** The share runs under a new id: back after an engine crash, or restarted with new settings. */
  onShareId: (shareId: string, roomKind: "room" | "call") => void;
  /** It ended for good: the engine ended it, or it could not come back after a crash. Not called after stop(). */
  onEnded: () => void;
}

export interface OwnEkranShare<S extends OwnEkranShareSpec> {
  shareId: () => string;
  roomKind: () => "room" | "call";
  spec: () => S;
  /**
   * Runs the share with new settings: the new share goes live first and the
   * old one stops after (the engine has no mid-share change). False when the
   * new one did not go live; the old one runs on.
   */
  change: (next: S) => Promise<boolean>;
  stop: () => void;
}

const goLiveOnEkran = async (
  spec: OwnEkranShareSpec,
  deps: OwnEkranShareDeps,
  hooks: OwnEkranShareHooks,
): Promise<{ shareId: string; roomKind: "room" | "call" } | null> => {
  const route = await chooseShareProvider(
    { lobbyId: spec.lobbyId, sourceId: spec.sourceId, displayId: spec.displayId },
    deps,
  );
  if (route.provider === "livekit") {
    hooks.onRoute?.(route);
    return null;
  }
  const { ticket } = route;
  let code: string | undefined;
  const live = await startEkranShare(
    deps,
    {
      shareId: ticket.shareId,
      ticket: ticket.ticket,
      controlUrl: ticket.controlUrl,
      source: ticket.source,
      preset: spec.preset,
      audio: spec.audio,
      roomKind: route.roomKind,
      e2eeKey: route.e2eeKey,
    },
    undefined,
    (failure) => {
      code = failure;
    },
  );
  hooks.onRoute?.(live ? { provider: "ekran" } : { provider: "livekit", reason: "not-live", code });
  return live ? { shareId: ticket.shareId, roomKind: route.roomKind } : null;
};

/**
 * The user's own share on the engine, live or null (LiveKit takes it). An
 * engine crash ends it (main says "restarting", then ends it with reason
 * internal): it is started again once with the same settings and a fresh
 * ticket, under the new share id viewers follow through the roster or the
 * call attribute (F7.1).
 */
export const startOwnEkranShare = async <S extends OwnEkranShareSpec>(
  first: S,
  deps: OwnEkranShareDeps,
  hooks: OwnEkranShareHooks,
): Promise<OwnEkranShare<S> | null> => {
  const live = await goLiveOnEkran(first, deps, hooks);
  if (!live) {
    return null;
  }
  let spec = first;
  let { shareId, roomKind } = live;
  let stopped = false;
  let crashed = false;

  const release = (): void => {
    stopped = true;
    offHealth();
    offEvent();
  };
  const adopt = (next: { shareId: string; roomKind: "room" | "call" }, nextSpec: S): void => {
    shareId = next.shareId;
    roomKind = next.roomKind;
    spec = nextSpec;
    hooks.onShareId(shareId, roomKind);
  };
  const offHealth = deps.onHealth((health) => {
    crashed = health === "restarting";
  });
  const offEvent = deps.onEvent((event) => {
    if (stopped || event.type !== "shareState" || event.state !== "ended" || event.shareId !== shareId) {
      return;
    }
    if (event.reason === "internal" && crashed) {
      crashed = false;
      // One try. One that goes live after stop() or after a change took over is stopped at once.
      const before = shareId;
      void goLiveOnEkran(spec, deps, hooks).then((next) => {
        if (stopped || shareId !== before) {
          if (next) void deps.stopShare({ shareId: next.shareId });
          return;
        }
        if (next) {
          adopt(next, spec);
        } else {
          release();
          hooks.onEnded();
        }
      });
      return;
    }
    release();
    hooks.onEnded();
  });

  return {
    shareId: () => shareId,
    roomKind: () => roomKind,
    spec: () => spec,
    change: async (nextSpec) => {
      const before = shareId;
      const next = await goLiveOnEkran(nextSpec, deps, hooks);
      if (stopped || shareId !== before) {
        if (next) void deps.stopShare({ shareId: next.shareId });
        return false;
      }
      if (!next) {
        return false;
      }
      adopt(next, nextSpec);
      void deps.stopShare({ shareId: before });
      return true;
    },
    stop: () => {
      if (!stopped) {
        release();
        void deps.stopShare({ shareId });
      }
    },
  };
};
