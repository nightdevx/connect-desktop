import type { IpcMainInvokeEvent, WebContents } from "electron";
import { DesktopApiError } from "../../backend-client";
import { getScreenEngine } from "../../ekran-engine/instance";
import type { ScreenEngineManager } from "../../ekran-engine/manager";
import type { EngineCommand } from "../../../shared/screen-engine-protocol";
import { handle } from "../handle";
import { fail, ok } from "../context";
import {
  screenEngineProbeSchema,
  screenEngineStartShareSchema,
  screenEngineStopShareSchema,
  screenEngineUnwatchSchema,
  screenEngineViewerReportSchema,
  screenEngineWatchSchema,
} from "../validators";

// The renderer's way to the screen engine (ekran-engine/manager.ts): a few
// typed commands in, the engine's events and its health out. Share and watch
// flows (tickets, presets) are the renderer's; this only checks and forwards.

export const SCREEN_ENGINE_EVENT_CHANNEL = "desktop:screen-engine-event";
export const SCREEN_ENGINE_HEALTH_CHANNEL = "desktop:screen-engine-health";

export interface ScreenEngineHandlerDeps {
  /** The engine's supervisor; null where there is no engine. */
  getEngine: () => ScreenEngineManager | null;
}

export function registerScreenEngineHandlers(
  deps: ScreenEngineHandlerDeps = { getEngine: getScreenEngine },
): void {
  // The page that owns the session: the one that last attached or sent a
  // command. Events go to it alone, never to every window.
  let owner: WebContents | null = null;
  const wired = new WeakSet<ScreenEngineManager>();

  const deliver = (channel: string, payload: unknown): void => {
    if (owner && !owner.isDestroyed()) {
      owner.send(channel, payload);
    }
  };

  // A manager made after a dispose is a new object: wire each one once.
  const requireEngine = (sender: WebContents): ScreenEngineManager => {
    const engine = deps.getEngine();
    if (!engine) {
      throw new DesktopApiError("SCREEN_ENGINE_UNAVAILABLE", 503, "Ekran motoru bu sistemde yok.");
    }
    owner = sender;
    if (!wired.has(engine)) {
      wired.add(engine);
      engine.onEvent((event) => deliver(SCREEN_ENGINE_EVENT_CHANNEL, event));
      engine.onHealth((health) => deliver(SCREEN_ENGINE_HEALTH_CHANNEL, health));
    }
    return engine;
  };

  // No payload is logged: commands carry tickets and keys.
  const forward =
    (parse: (payload: unknown) => object, type: EngineCommand["type"]) =>
    async (event: IpcMainInvokeEvent, payload: unknown) => {
      try {
        const fields = parse(payload);
        const engine = requireEngine(event.sender);
        await engine.send({ ...fields, type } as EngineCommand);
        return ok({ sent: true });
      } catch (error) {
        return fail(error);
      }
    };

  // Subscribes the calling page and answers with the engine's health; starts nothing.
  handle("desktop:screen-engine-attach", async (event) => {
    try {
      return ok({ health: requireEngine(event.sender).getHealth() });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:screen-engine-probe", forward((p) => screenEngineProbeSchema.parse(p ?? {}), "probe"));
  handle("desktop:screen-engine-start-share", forward((p) => screenEngineStartShareSchema.parse(p), "startShare"));
  handle("desktop:screen-engine-stop-share", forward((p) => screenEngineStopShareSchema.parse(p), "stopShare"));
  handle("desktop:screen-engine-watch", forward((p) => screenEngineWatchSchema.parse(p), "watch"));
  handle("desktop:screen-engine-unwatch", forward((p) => screenEngineUnwatchSchema.parse(p), "unwatch"));
  handle(
    "desktop:screen-engine-viewer-report",
    forward((p) => screenEngineViewerReportSchema.parse(p), "viewerReport"),
  );
}
