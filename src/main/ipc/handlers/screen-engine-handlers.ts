import { app, screen, type IpcMainInvokeEvent, type WebContents } from "electron";
import { release } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { DesktopApiError } from "../../backend-client";
import { MIN_WINDOWS_BUILD, parseWindowsBuild } from "../../ekran-engine/feature";
import { getScreenEngine, screenFeature } from "../../ekran-engine/instance";
import type { ScreenEngineManager } from "../../ekran-engine/manager";
import type { EkranTicket, EkranTicketRequest, ScreenEngineHealth } from "../../../shared/screen-engine-bridge";
import type { EngineCommand, EngineEvent, ShareSource } from "../../../shared/screen-engine-protocol";
import { toShareSource, type EngineDisplay } from "../../../shared/screen-engine-source";
import { handle } from "../handle";
import { backendClient, fail, ok, withAccessToken } from "../context";
import {
  ekranTicketAnswerSchema,
  screenEngineDecodeCapsSchema,
  screenEngineSelfPreviewSchema,
  screenEngineDecodeFailedSchema,
  screenEngineProbeSchema,
  screenEngineStartShareSchema,
  screenEngineStopShareSchema,
  screenEngineTicketSchema,
  screenEngineUnwatchSchema,
  screenEngineViewerReportSchema,
  screenEngineWatchSchema,
} from "../validators";

// The renderer's way to the screen engine (ekran-engine/manager.ts): a few
// typed commands in, the engine's events and its health out. Share and watch
// flows (presets, which provider) are the renderer's; this checks and forwards,
// and fetches tickets, which need the account, the OS build and the monitors.

export const SCREEN_ENGINE_EVENT_CHANNEL = "desktop:screen-engine-event";
export const SCREEN_ENGINE_HEALTH_CHANNEL = "desktop:screen-engine-health";

export interface ScreenEngineHandlerDeps {
  /** The engine's supervisor; null where there is no engine. */
  getEngine: () => ScreenEngineManager | null;
  /** Whether this client says `ekran-share` (ekran-engine/feature.ts). */
  isFeatureEnabled?: () => boolean;
  windowsBuild?: () => number;
  /** The monitors, bounds in physical pixels. */
  displays?: () => EngineDisplay[];
  requestTicket?: (body: EkranTicketRequest) => Promise<EkranTicket>;
  /** Runs the listener when `ekran-share` joins or leaves the client's features. */
  onFeatureChange?: (listener: () => void) => () => void;
}

const liveDisplays = (): EngineDisplay[] =>
  screen.getAllDisplays().map((display) => {
    const rect = screen.dipToScreenRect(null, display.bounds);
    return {
      id: String(display.id),
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
    };
  });

// Module state, not per registration: registerIpcHandlers runs again after a
// reload, and a second set of listeners on the same manager delivered every
// event twice.
//
// The page that owns the session: the one that last attached or started a
// share or a watch. Events go to it alone, never to every window.
let owner: WebContents | null = null;
const wired = new WeakSet<ScreenEngineManager>();
// Shares and watches started through here and not yet ended: a crashed engine
// took them with it, and their owner is told so.
const liveShares = new Set<string>();
// shareId to the watch command's id: a late end of an earlier watch of the
// same share (another id) leaves the running one here.
const liveWatches = new Map<string, string | undefined>();

// The tickets main fetched, by kind and shareId (the newest ISSUED_MAX). A
// start or a watch must carry one unchanged: the control address and the
// source come from the backend's answer and main's monitor map, never from the
// page alone, so a script in the page cannot send the screen anywhere else.
const issued = new Map<string, { ticket: string; controlUrl: string; source: ShareSource | null }>();
const ISSUED_MAX = 32;
const remember = (key: string, entry: { ticket: string; controlUrl: string; source: ShareSource | null }): void => {
  issued.delete(key);
  issued.set(key, entry);
  if (issued.size > ISSUED_MAX) {
    issued.delete(issued.keys().next().value as string);
  }
};
const requireIssued = (
  kind: "publish" | "watch",
  fields: { shareId: string; ticket: string; controlUrl: string; source?: ShareSource },
): void => {
  const entry = issued.get(`${kind}:${fields.shareId}`);
  if (
    !entry ||
    entry.ticket !== fields.ticket ||
    entry.controlUrl !== fields.controlUrl ||
    (kind === "publish" && !isDeepStrictEqual(entry.source, fields.source))
  ) {
    throw new DesktopApiError("SCREEN_ENGINE_TICKET_UNKNOWN", 403, "no ticket main issued matches this command");
  }
};

// The manager commands last went to; live shares and watches run on it.
let currentEngine: ScreenEngineManager | null = null;
// Unhooks the current owner's page listeners.
let releaseOwner: (() => void) | null = null;
// The feature-change subscription of the last registration.
let releaseFeatureChange: (() => void) | null = null;

// The owner's page crashed, navigated (a reload after a crash or a freeze
// kill) or closed: its shares and watches go with it. The new page knows
// nothing of them and has no stop button, so an engine left running would
// keep broadcasting the screen.
const endOwnerSessions = (): void => {
  releaseOwner?.();
  releaseOwner = null;
  owner = null;
  // The engine of the moment, not the one at attach: the probe can have closed
  // that one and a share started on a new one since. Nothing live: no engine
  // is touched (or started).
  const engine = currentEngine;
  if (!engine || (liveShares.size === 0 && liveWatches.size === 0)) {
    return;
  }
  for (const shareId of liveShares) {
    void engine.send({ type: "stopShare", shareId }).catch(() => undefined);
  }
  for (const shareId of liveWatches.keys()) {
    void engine.send({ type: "unwatch", shareId }).catch(() => undefined);
  }
  liveShares.clear();
  liveWatches.clear();
};

const setOwner = (page: WebContents): void => {
  if (page === owner) {
    return;
  }
  releaseOwner?.();
  owner = page;
  const onGone = (): void => endOwnerSessions();
  const onNavigation = (details: { isMainFrame: boolean; isSameDocument: boolean }): void => {
    if (details.isMainFrame && !details.isSameDocument) {
      endOwnerSessions();
    }
  };
  page.on("render-process-gone", onGone);
  page.on("did-start-navigation", onNavigation);
  page.on("destroyed", onGone);
  releaseOwner = () => {
    page.off("render-process-gone", onGone);
    page.off("did-start-navigation", onNavigation);
    page.off("destroyed", onGone);
  };
};

const deliver = (channel: string, payload: unknown): void => {
  if (owner?.isDestroyed()) {
    owner = null;
  }
  owner?.send(channel, payload);
};

const onEngineEvent = (event: EngineEvent): void => {
  if (event.type === "shareState" && event.state === "ended") {
    liveShares.delete(event.shareId);
  } else if (
    event.type === "watchState" &&
    event.state === "ended" &&
    (event.id === undefined || liveWatches.get(event.shareId) === event.id)
  ) {
    liveWatches.delete(event.shareId);
  }
  deliver(SCREEN_ENGINE_EVENT_CHANNEL, event);
};

// A crash ends what the engine was running. The manager restarts it; the
// owner, told "restarting" first and then that they ended (reason internal),
// starts them again on the new engine with fresh tickets.
const onEngineHealth = (health: ScreenEngineHealth): void => {
  deliver(SCREEN_ENGINE_HEALTH_CHANNEL, health);
  if (health !== "restarting" && health !== "unhealthy") {
    return;
  }
  for (const shareId of liveShares) {
    deliver(SCREEN_ENGINE_EVENT_CHANNEL, { type: "shareState", shareId, state: "ended", reason: "internal" });
  }
  for (const shareId of liveWatches.keys()) {
    deliver(SCREEN_ENGINE_EVENT_CHANNEL, { type: "watchState", shareId, state: "ended", reason: "internal" });
  }
  liveShares.clear();
  liveWatches.clear();
};

const unavailable = (): DesktopApiError =>
  new DesktopApiError("SCREEN_ENGINE_UNAVAILABLE", 503, "Ekran motoru bu sistemde yok.");

// An engine that gave up is not started again by a command: that is a retry
// loop nobody asked for. It comes back with the next app start.
const unhealthy = (): DesktopApiError =>
  new DesktopApiError("SCREEN_ENGINE_UNHEALTHY", 503, "screen engine is unhealthy");

// A plain ws: control connection only in development, against a local server.
const requireSecureControlUrl = (controlUrl: string): void => {
  if (app.isPackaged && new URL(controlUrl).protocol !== "wss:") {
    throw new DesktopApiError("VALIDATION_ERROR", 400, "controlUrl must be a wss URL");
  }
};

export function registerScreenEngineHandlers(
  deps: ScreenEngineHandlerDeps = { getEngine: getScreenEngine },
): void {
  const isFeatureEnabled = deps.isFeatureEnabled ?? (() => screenFeature.isEnabled());
  const windowsBuild = deps.windowsBuild ?? (() => parseWindowsBuild(release()));
  const displays = deps.displays ?? liveDisplays;
  const requestTicket =
    deps.requestTicket ??
    ((body: EkranTicketRequest) => withAccessToken((token) => backendClient.media.createEkranTicket(token, body)));
  const onFeatureChange = deps.onFeatureChange ?? ((listener: () => void) => screenFeature.onChange(listener));

  // A flag flip with no health change: the owner re-reads attach on a health
  // event, so it gets one with the current health.
  releaseFeatureChange?.();
  releaseFeatureChange = onFeatureChange(() => deliver(SCREEN_ENGINE_HEALTH_CHANNEL, deps.getEngine()?.getHealth() ?? "stopped"));

  // A manager made after a dispose is a new object: wire each one once.
  const requireEngine = (): ScreenEngineManager => {
    const engine = deps.getEngine();
    if (!engine) {
      throw unavailable();
    }
    currentEngine = engine;
    if (!wired.has(engine)) {
      wired.add(engine);
      engine.onEvent(onEngineEvent);
      engine.onHealth(onEngineHealth);
    }
    return engine;
  };

  // No payload is logged: commands carry tickets and keys.
  const forward =
    <T extends object>(
      parse: (payload: unknown) => T,
      type: EngineCommand["type"],
      track?: (fields: T) => void,
      verify?: (fields: T) => void,
    ) =>
    async (event: IpcMainInvokeEvent, payload: unknown) => {
      try {
        const fields = parse(payload);
        const engine = requireEngine();
        if (engine.getHealth() === "unhealthy") {
          throw unhealthy();
        }
        if ("controlUrl" in fields && typeof fields.controlUrl === "string") {
          requireSecureControlUrl(fields.controlUrl);
          verify?.(fields);
          // A share or a watch: its events go to this page from now on.
          setOwner(event.sender);
        }
        await engine.send({ ...fields, type } as EngineCommand);
        track?.(fields);
        return ok({ sent: true });
      } catch (error) {
        return fail(error);
      }
    };

  // Subscribes the calling page and answers with the engine's health and the
  // client feature; starts nothing.
  handle("desktop:screen-engine-attach", async (event) => {
    try {
      const engine = requireEngine();
      const health = engine.getHealth();
      setOwner(event.sender);
      return ok({ health, ekranShare: isFeatureEnabled() });
    } catch (error) {
      return fail(error);
    }
  });

  // Where the page reads frames (F5.2): starts the engine and answers with its
  // frame channel. Not logged: the token is a credential. A new engine run
  // (restart) has a new port and token; the page asks again on health "ready".
  handle("desktop:screen-engine-frame-channel", async () => {
    try {
      const engine = requireEngine();
      if (engine.getHealth() === "unhealthy") {
        throw unhealthy();
      }
      const ready = await engine.ensureStarted();
      if (!ready.frameChannel) {
        throw new DesktopApiError("SCREEN_ENGINE_NO_FRAME_CHANNEL", 503, "the screen engine has no frame channel");
      }
      return ok({ port: ready.frameChannel.port, token: ready.frameChannel.token });
    } catch (error) {
      return fail(error);
    }
  });

  // Not logged either: the answer is a credential.
  handle("desktop:screen-engine-ticket", async (_event, payload: unknown) => {
    try {
      const request = screenEngineTicketSchema.parse(payload);
      if (!isFeatureEnabled()) {
        throw new DesktopApiError("EKRAN_DISABLED", 403, "ekran-share is off on this client");
      }
      // The flag holds this check too; here it keeps a build the engine cannot run on away from the backend.
      const osBuild = windowsBuild();
      if (osBuild < MIN_WINDOWS_BUILD) {
        throw new DesktopApiError("EKRAN_DISABLED", 403, `windows build ${osBuild} is older than ${MIN_WINDOWS_BUILD}`);
      }
      const engine = deps.getEngine();
      if (!engine) {
        throw unavailable();
      }
      if (engine.getHealth() === "unhealthy") {
        throw unhealthy();
      }
      // Mapped before the ticket: a monitor that is gone needs none.
      const source = request.source ? toShareSource(request.source.id, request.source.displayId, displays()) : null;
      if (request.source && !source) {
        throw new DesktopApiError("SCREEN_SOURCE_UNKNOWN", 404, "the picked source is no monitor or window the engine can capture");
      }
      const answer = ekranTicketAnswerSchema.parse(
        await requestTicket({
          kind: request.kind,
          room: request.room,
          ...(request.shareId ? { shareId: request.shareId } : {}),
          osBuild,
        }),
      );
      requireSecureControlUrl(answer.controlUrl);
      remember(`${request.kind}:${answer.shareId}`, { ticket: answer.ticket, controlUrl: answer.controlUrl, source });
      return ok({ ...answer, source });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:screen-engine-probe", forward((p) => screenEngineProbeSchema.parse(p ?? {}), "probe"));
  handle(
    "desktop:screen-engine-start-share",
    forward(
      (p) => screenEngineStartShareSchema.parse(p),
      "startShare",
      ({ shareId }) => liveShares.add(shareId),
      (fields) => requireIssued("publish", fields),
    ),
  );
  handle(
    "desktop:screen-engine-stop-share",
    forward((p) => screenEngineStopShareSchema.parse(p), "stopShare", ({ shareId }) => liveShares.delete(shareId)),
  );
  handle(
    "desktop:screen-engine-watch",
    forward(
      (p) => screenEngineWatchSchema.parse(p),
      "watch",
      ({ shareId, id }) => liveWatches.set(shareId, id),
      (fields) => requireIssued("watch", fields),
    ),
  );
  handle(
    "desktop:screen-engine-unwatch",
    forward((p) => screenEngineUnwatchSchema.parse(p), "unwatch", ({ shareId }) => liveWatches.delete(shareId)),
  );
  handle(
    "desktop:screen-engine-viewer-report",
    forward((p) => screenEngineViewerReportSchema.parse(p), "viewerReport"),
  );
  handle("desktop:screen-engine-decode-failed", forward((p) => screenEngineDecodeFailedSchema.parse(p), "decodeFailed"));
  handle("desktop:screen-engine-decode-caps", forward((p) => screenEngineDecodeCapsSchema.parse(p), "decodeCaps"));
  handle("desktop:screen-engine-self-preview", forward((p) => screenEngineSelfPreviewSchema.parse(p), "selfPreview"));
}
