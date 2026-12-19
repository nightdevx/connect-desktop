import type { EkranCaps } from "../../shared/media-diagnostics";
import type { ProbeResultEvent } from "../../shared/screen-engine-protocol";
import type { ScreenEngineHealth, ScreenEngineLogger, ScreenEngineManager } from "./manager";

// Decides whether this client says `ekran-share` to the backend. The token is
// added only when the capability probe came back clean on this machine, the
// engine is not unhealthy and Windows is new enough. No electron import, so the
// check script runs it under plain node with a fake engine; instance.ts wires
// the real engine and registers the one ScreenFeature the request code reads.

export const EKRAN_FEATURE = "ekran-share";
/** Windows 10 2004, the first build the capture API the engine needs runs on. */
export const MIN_WINDOWS_BUILD = 19041;

const PROBE_TIMEOUT_MS = 10_000;
const LOG_PREFIX = "[ekran-feature]";

/** "10.0.19045" (os.release()) to 19045; 0 when it does not parse. */
export const parseWindowsBuild = (release: string): number => {
  const build = Number(release.split(".")[2]);
  return Number.isInteger(build) ? build : 0;
};

type ProbeEngine = Pick<ScreenEngineManager, "ensureStarted" | "send" | "onEvent" | "onHealth" | "getHealth">;

export interface ScreenFeatureDeps {
  getEngine: () => ProbeEngine | null;
  /** Closes the engine; the next getEngine() makes a fresh one. */
  disposeEngine: () => Promise<void>;
  windowsBuild: () => number;
  logger?: ScreenEngineLogger;
  probeTimeoutMs?: number;
}

export class ScreenFeature {
  private caps: EkranCaps | null = null;
  private probeOk = false;
  private unhealthy = false;
  private probing: Promise<void> | null = null;
  private watched = new WeakSet<object>();
  private lastEnabled = false;
  private readonly listeners = new Set<() => void>();

  public constructor(private readonly deps: ScreenFeatureDeps) {}

  /** Drops the token while this engine is unhealthy; a recovery brings it back. */
  public watch(engine: Pick<ScreenEngineManager, "onHealth">): void {
    if (this.watched.has(engine)) {
      return;
    }
    this.watched.add(engine);
    engine.onHealth((health: ScreenEngineHealth) => {
      if (health === "unhealthy") {
        this.unhealthy = true;
      } else if (health === "ready") {
        this.unhealthy = false;
      }
      this.notifyIfChanged();
    });
  }

  /** Runs when `ekran-share` joins or leaves the list a client sends. */
  public onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyIfChanged(): void {
    const enabled = this.isEnabled();
    if (enabled === this.lastEnabled) {
      return;
    }
    this.lastEnabled = enabled;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        (this.deps.logger ?? console).warn(LOG_PREFIX, "a listener failed", error);
      }
    }
  }

  public isEnabled(): boolean {
    return this.probeOk && !this.unhealthy && this.deps.windowsBuild() >= MIN_WINDOWS_BUILD;
  }

  /** `base` plus `ekran-share` when this machine can do it. */
  public features(base: string): string {
    return this.isEnabled() ? `${base},${EKRAN_FEATURE}` : base;
  }

  /** What the media diagnostics carry; null until the probe has finished. */
  public diagnosticsCaps(): EkranCaps | null {
    return this.caps && { ...this.caps, enabled: this.isEnabled() };
  }

  /**
   * Runs the engine's probe once (a second call returns the first), keeps the
   * result and closes the engine again unless someone else had it running.
   * Never rejects: a failure is a log line and no token.
   */
  public probe(): Promise<void> {
    this.probing ??= this.runProbe();
    return this.probing;
  }

  private async runProbe(): Promise<void> {
    const log = this.deps.logger ?? console;
    const windowsBuild = this.deps.windowsBuild();
    const fail = (error: string): void => {
      log.warn(LOG_PREFIX, `no ${EKRAN_FEATURE}: ${error}`);
      this.caps = { enabled: false, windowsBuild, error, adapters: [], software: null };
    };
    if (windowsBuild < MIN_WINDOWS_BUILD) {
      fail(`windows build ${windowsBuild} is older than ${MIN_WINDOWS_BUILD}`);
      return;
    }
    const engine = this.deps.getEngine();
    if (!engine) {
      fail("no engine on this system");
      return;
    }
    this.watch(engine);
    const wasRunning = engine.getHealth() !== "stopped";
    try {
      await engine.ensureStarted();
      const result = await this.askProbe(engine);
      if (result.caps.error) {
        fail(`engine probe reported: ${result.caps.error}`);
      } else {
        // The adapter's LUID and name stay out: not needed to read a probe.
        this.caps = {
          enabled: false,
          windowsBuild,
          error: null,
          adapters: result.caps.adapters.map(({ luid: _luid, name: _name, ...adapter }) => adapter),
          software: result.caps.software,
        };
        this.probeOk = true;
        log.info(LOG_PREFIX, `${EKRAN_FEATURE} available`);
      }
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    } finally {
      if (!wasRunning) {
        await this.deps.disposeEngine().catch(() => undefined);
      }
      this.notifyIfChanged();
    }
  }

  private askProbe(engine: ProbeEngine): Promise<ProbeResultEvent> {
    const id = "feature-probe";
    return new Promise<ProbeResultEvent>((resolve, reject) => {
      const timer = setTimeout(() => done(() => reject(new Error("probe timed out"))), this.deps.probeTimeoutMs ?? PROBE_TIMEOUT_MS);
      const off = engine.onEvent((event) => {
        if (event.type === "probeResult" && event.id === id) {
          done(() => resolve(event));
        }
      });
      const done = (settle: () => void): void => {
        clearTimeout(timer);
        off();
        settle();
      };
      engine.send({ type: "probe", id }).catch((error: unknown) => done(() => reject(error)));
    });
  }
}

// The one the request code reads; instance.ts registers it at startup. Until
// then (and in tools) a client says nothing extra.
let active: ScreenFeature | null = null;

export const setScreenFeature = (feature: ScreenFeature | null): void => {
  active = feature;
};

/** `base` with the runtime-decided tokens added. */
export const withScreenFeature = (base: string): string => active?.features(base) ?? base;

export const screenDiagnosticsCaps = (): EkranCaps | null => active?.diagnosticsCaps() ?? null;
