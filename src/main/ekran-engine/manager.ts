import { EngineProcessManager, type EngineLogger, type EngineOptions } from "../engine-process";
import {
  ENGINE_PROTOCOL_VERSION,
  type EngineCommand,
  type EngineEvent,
  type ReadyEvent,
} from "../../shared/screen-engine-protocol";
import type { ScreenEngineHealth } from "../../shared/screen-engine-bridge";

export type { ScreenEngineHealth };
export type ScreenEngineLogger = EngineLogger;

/** The supervisor of the screen engine (ekran-engine.exe); instance.ts adds the path and the app hooks. */
export class ScreenEngineManager extends EngineProcessManager<EngineCommand, EngineEvent, ReadyEvent> {
  public constructor(options: EngineOptions) {
    super(
      {
        name: "screen engine",
        logPrefix: "[ekran-engine]",
        isReady: (event): event is ReadyEvent => event.type === "ready" && event.protocol === ENGINE_PROTOCOL_VERSION,
        // An argument the engine does not know (engine-ipc.md).
        fatalExitCodes: [2],
      },
      options,
    );
  }
}
