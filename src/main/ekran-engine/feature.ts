import type { EkranBackendCaps, EkranBackendReason, EkranCaps, EkranProbeReason } from "../../shared/media-diagnostics";
import type { BackendProbe, ProbeResultEvent } from "../../shared/screen-engine-protocol";
import type { ScreenEngineHealth, ScreenEngineLogger, ScreenEngineManager } from "./manager";

// Decides whether this client says `ekran-share` to the backend. The token is
// added only when the capability probe came back clean on this machine, the
// engine is not unhealthy and Windows is new enough. No electron import, so the
// check script runs it under plain node with a fake engine; instance.ts wires
// the real engine and registers the one ScreenFeature the request code reads.

export const EKRAN_FEATURE = "ekran-share";
/** Windows 10 2004, the first build the capture API the engine needs runs on. */
export const MIN_WINDOWS_BUILD = 19041;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const PROBE_TIMEOUT_MS = 10_000;
const LOG_PREFIX = "[ekran-feature]";

/** "10.0.19045" (os.release()) to 19045; 0 when it does not parse. */
export const parseWindowsBuild = (release: string): number => {
  const build = Number(release.split(".")[2]);
  return Number.isInteger(build) ? build : 0;
};

// The engine's free-text reasons the diagnostics may carry, as fixed codes;
// anything else is "unavailable" and its text stays out.
const BACKEND_REASONS: [RegExp, EkranBackendReason][] = [
  [/not implemented/i, "not-implemented"],
  [/software adapter/i, "software-adapter"],
  [/no hardware encoder/i, "no-hardware-encoder"],
];

export const toBackendCaps = ({ reason, ...backend }: BackendProbe): EkranBackendCaps => ({
  ...backend,
  reason: reason === null ? null : (BACKEND_REASONS.find(([pattern]) => pattern.test(reason))?.[1] ?? "unavailable"),
});

type ProbeEngine = Pick<ScreenEngineManager, "ensureStarted" | "send" | "onEvent" | "onHealth" | "getHealth" | "commandsSent">;

// A probe that did not work, with the fixed code that goes into the diagnostics.
// The message stays in the local log: a spawn error holds the engine's path.
class ProbeFailure extends Error {
  public constructor(
    public readonly reason: EkranProbeReason,
    detail: string,
  ) {
    super(detail);
  }
}

export interface ScreenFeatureDeps {
  getEngine: () => ProbeEngine | null;
  /** Closes the engine; the next getEngine() makes a fresh one. */
  disposeEngine: () => Promise<void>;
  windowsBuild: () => number;
  /** Whether the engine's exe is there; a build without it says engine-missing. */
  engineInstalled?: () => boolean;
  /** Defaults to process.platform. */
  platform?: () => string;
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
   * result and closes the engine again, unless someone else had it running or
   * used it while the probe ran (a share or a watch started meanwhile).
   * Never rejects: a failure is a log line and no token.
   */
  public probe(): Promise<void> {
    this.probing ??= this.runProbe();
    return this.probing;
  }

  private async runProbe(): Promise<void> {
    const log = this.deps.logger ?? console;
    const windowsBuild = this.deps.windowsBuild();
    const fail = (reason: EkranProbeReason, detail: string): void => {
      log.warn(LOG_PREFIX, `no ${EKRAN_FEATURE}: ${reason} (${detail})`);
      this.caps = { enabled: false, windowsBuild, error: reason, adapters: [], software: null };
    };
    if ((this.deps.platform ?? (() => process.platform))() !== "win32") {
      fail("unsupported-os", "not Windows");
      return;
    }
    if (windowsBuild < MIN_WINDOWS_BUILD) {
      fail("unsupported-os", `windows build ${windowsBuild} is older than ${MIN_WINDOWS_BUILD}`);
      return;
    }
    const engine = this.deps.getEngine();
    if (!engine) {
      fail("unsupported-os", "no engine on this system");
      return;
    }
    if (this.deps.engineInstalled && !this.deps.engineInstalled()) {
      fail("engine-missing", "the engine is not installed with this build");
      return;
    }
    this.watch(engine);
    const wasRunning = engine.getHealth() !== "stopped";
    const commandsBefore = engine.commandsSent;
    try {
      try {
        await engine.ensureStarted();
      } catch (error) {
        throw new ProbeFailure(engine.getHealth() === "unhealthy" ? "unhealthy" : "start-failed", messageOf(error));
      }
      const result = await this.askProbe(engine);
      if (result.caps.error) {
        throw new ProbeFailure("engine-error", result.caps.error);
      }
      // The adapter's LUID and name stay out: not needed to read a probe.
      this.caps = {
        enabled: false,
        windowsBuild,
        error: null,
        adapters: result.caps.adapters.map(({ luid: _luid, name: _name, backends, ...adapter }) => ({
          ...adapter,
          backends: backends.map(toBackendCaps),
        })),
        software: toBackendCaps(result.caps.software),
      };
      this.probeOk = true;
      log.info(LOG_PREFIX, `${EKRAN_FEATURE} available`);
    } catch (error) {
      fail(error instanceof ProbeFailure ? error.reason : "engine-error", messageOf(error));
    } finally {
      // Another command since the probe began: that engine is in use now.
      if (!wasRunning && engine.commandsSent === commandsBefore) {
        await this.deps.disposeEngine().catch(() => undefined);
      }
      this.notifyIfChanged();
    }
  }

  private askProbe(engine: ProbeEngine): Promise<ProbeResultEvent> {
    const id = "feature-probe";
    return new Promise<ProbeResultEvent>((resolve, reject) => {
      const timer = setTimeout(() => done(() => reject(new ProbeFailure("timeout", "probe timed out"))), this.deps.probeTimeoutMs ?? PROBE_TIMEOUT_MS);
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
      // Not counted: commandsSent must only move for somebody else's use.
      engine.send({ type: "probe", id }, { counted: false }).catch((error: unknown) => done(() => reject(new ProbeFailure("send-failed", messageOf(error)))));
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
