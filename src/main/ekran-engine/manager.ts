import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import {
  ENGINE_PROTOCOL_VERSION,
  type EngineCommand,
  type EngineEvent,
  type ReadyEvent,
} from "../../shared/screen-engine-protocol";
import type { ScreenEngineHealth } from "../../shared/screen-engine-bridge";

// Supervises the screen engine (ekran-engine.exe): spawns it, checks its
// `ready` handshake, passes commands and events, restarts it when it dies and
// closes it on quit. No electron import, so the check script runs it under
// plain node with a fake engine; instance.ts adds the path and the app hooks.
//
// Shaped like ipc/stream-host-client.ts: a crash fails nothing silently, a new
// process comes after a short delay, and a crash loop is not respawned forever.

export type { ScreenEngineHealth };

/** Runs after a restarted engine's handshake: re-issue the commands it lost. */
export type RestoreHook = () => void | Promise<void>;

export interface ScreenEngineOptions {
  command: string;
  args?: string[];
  /** Pause before a respawn. A crash is back within 3 s with the default. */
  restartDelayMs?: number;
  /** An engine that has not said `ready` by then is killed and counts as a crash. */
  readyTimeoutMs?: number;
  /** Respawns allowed within restartWindowMs; one crash more and it gives up. */
  maxRestarts?: number;
  restartWindowMs?: number;
  /** On quit: how long an engine gets to leave after stdin closes before it is killed. */
  quitGraceMs?: number;
  /** Where the manager's own lines and the engine's stderr go. */
  logger?: ScreenEngineLogger;
}

export type ScreenEngineLogger = Pick<Console, "info" | "warn" | "error">;

// Exit code for an argument the engine does not know (engine-ipc.md): a
// restart would fail the same way.
const EXIT_BAD_ARGUMENTS = 2;

const LOG_PREFIX = "[ekran-engine]";

export class ScreenEngineManager {
  private child: ChildProcessWithoutNullStreams | null = null;
  // The start in progress or done; null while stopped, given up or disposed.
  private starting: Promise<ReadyEvent> | null = null;
  private health: ScreenEngineHealth = "stopped";
  private crashes: number[] = [];
  private restartTimer: NodeJS.Timeout | null = null;
  // Rejects the pending restart, so dispose() during the gap settles its waiters.
  private cancelRestart: ((error: Error) => void) | null = null;
  private disposed = false;
  // When the manager last gave up; a call within restartWindowMs of it fails.
  private gaveUpAt: number | null = null;
  private commands = 0;
  private readonly restoreHooks = new Set<RestoreHook>();
  private readonly eventListeners = new Set<(event: EngineEvent) => void>();
  private readonly healthListeners = new Set<(health: ScreenEngineHealth) => void>();
  private readonly options: Required<ScreenEngineOptions>;

  public constructor(options: ScreenEngineOptions) {
    this.options = {
      args: [],
      restartDelayMs: 500,
      readyTimeoutMs: 5_000,
      maxRestarts: 5,
      restartWindowMs: 60_000,
      quitGraceMs: 1_000,
      logger: console,
      ...options,
    };
  }

  public getHealth(): ScreenEngineHealth {
    return this.health;
  }

  /**
   * Starts the engine on first use and resolves with its `ready`. During a
   * restart it waits for the new process. After giving up, a call fails until
   * restartWindowMs has passed, then it is a fresh attempt with a fresh budget:
   * a crashing engine is not relaunched by every watch or frame-channel request.
   */
  public ensureStarted(): Promise<ReadyEvent> {
    if (this.disposed) {
      return Promise.reject(new Error("screen engine disposed"));
    }
    if (this.gaveUpAt !== null && Date.now() - this.gaveUpAt < this.options.restartWindowMs) {
      return Promise.reject(new Error("screen engine gave up; cooling down"));
    }
    if (!this.starting) {
      this.gaveUpAt = null;
      this.crashes = [];
      this.starting = this.track(this.launch());
    }
    return this.starting;
  }

  /**
   * Commands sent so far, other than those sent with `counted: false` (the
   * capability probe's own): someone is using the engine when this moves, a
   * share, a watch or a probe the renderer asked for. The capability probe
   * reads it to know whether it may close the engine it started.
   */
  public get commandsSent(): number {
    return this.commands;
  }

  public async send(command: EngineCommand, options: { counted?: boolean } = {}): Promise<void> {
    // Counted before the first await: a caller that has the engine and calls
    // send in the same tick is seen by anyone who checks in a later one.
    if (options.counted !== false) {
      this.commands += 1;
    }
    await this.ensureStarted();
    const child = this.child;
    if (!child) {
      throw new Error("screen engine exited");
    }
    child.stdin.write(`${JSON.stringify(command)}\n`);
  }

  public onEvent(listener: (event: EngineEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  public onHealth(listener: (health: ScreenEngineHealth) => void): () => void {
    this.healthListeners.add(listener);
    return () => this.healthListeners.delete(listener);
  }

  public onRestore(hook: RestoreHook): () => void {
    this.restoreHooks.add(hook);
    return () => this.restoreHooks.delete(hook);
  }

  /**
   * On quit: closes stdin, which the engine takes as the app being gone, and
   * kills it if it is still there after the grace period. Never restarted.
   */
  public dispose(): Promise<void> {
    this.disposed = true;
    this.starting = null;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.cancelRestart?.(new Error("screen engine disposed"));
    this.cancelRestart = null;
    this.setHealth("stopped");
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const killTimer = setTimeout(() => child.kill(), this.options.quitGraceMs);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
      child.stdin.end();
    });
  }

  // Keeps `starting` pointing at the live attempt: a failed one is dropped
  // unless a restart has already replaced it.
  private track(attempt: Promise<ReadyEvent>): Promise<ReadyEvent> {
    attempt.catch(() => {
      if (this.starting === attempt) {
        this.starting = null;
      }
    });
    return attempt;
  }

  private launch(): Promise<ReadyEvent> {
    this.setHealth(this.health === "restarting" ? "restarting" : "starting");
    return new Promise<ReadyEvent>((resolve, reject) => {
      const child = spawn(this.options.command, this.options.args, {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
      this.child = child;
      let ready = false;
      const fail = (reason: string): void => {
        if (!ready) {
          ready = true; // settled
          clearTimeout(readyTimer);
          reject(new Error(`screen engine ${reason}`));
        }
      };
      const readyTimer = setTimeout(() => {
        fail("did not say ready in time");
        child.kill();
      }, this.options.readyTimeoutMs);

      // A write to an engine that just died: its exit handles it.
      child.stdin.on("error", () => undefined);
      createInterface({ input: child.stderr }).on("line", (line) => this.log.info(LOG_PREFIX, line));
      createInterface({ input: child.stdout }).on("line", (line) => {
        // Closing down: a late ready or event changes nothing.
        if (this.disposed) {
          return;
        }
        let event: EngineEvent;
        try {
          event = JSON.parse(line) as EngineEvent;
        } catch {
          event = null as unknown as EngineEvent;
        }
        if (typeof event !== "object" || event === null || Array.isArray(event)) {
          this.log.warn(LOG_PREFIX, "dropped a line that is not a JSON object");
          return;
        }
        if (!ready) {
          if (event.type !== "ready" || event.protocol !== ENGINE_PROTOCOL_VERSION) {
            fail(`spoke an unexpected protocol (first line: ${event.type})`);
            child.kill();
            return;
          }
          ready = true;
          clearTimeout(readyTimer);
          this.setHealth("ready");
          resolve(event);
          return;
        }
        this.notify(this.eventListeners, event);
      });

      let gone = false;
      const onGone = (detail: string, fatal: boolean): void => {
        if (gone) {
          return;
        }
        gone = true;
        fail(`exited before ready (${detail})`);
        this.onExit(child, detail, fatal);
      };
      // A spawn error (no binary, no permission) or a refused argument fails
      // the same way every time: no restart loop.
      child.once("error", (error) => onGone(error.message, true));
      child.once("exit", (code, signal) => onGone(`code ${code ?? signal}`, code === EXIT_BAD_ARGUMENTS));
    });
  }

  private onExit(child: ChildProcessWithoutNullStreams, detail: string, fatal: boolean): void {
    if (this.child !== child) {
      return;
    }
    this.child = null;
    if (this.disposed) {
      return;
    }
    this.log.warn(LOG_PREFIX, `exited: ${detail}`);

    const now = Date.now();
    this.crashes = this.crashes.filter((at) => now - at < this.options.restartWindowMs);
    this.crashes.push(now);
    if (fatal || this.crashes.length > this.options.maxRestarts) {
      this.log.error(LOG_PREFIX, fatal ? "cannot run, not restarting" : `gave up after ${this.crashes.length} crashes`);
      this.starting = null;
      this.gaveUpAt = now;
      this.setHealth("unhealthy");
      return;
    }

    this.setHealth("restarting");
    const restart = new Promise<void>((resolve, reject) => {
      this.cancelRestart = reject;
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        this.cancelRestart = null;
        resolve();
      }, this.options.restartDelayMs);
    }).then(() => this.launch());
    this.starting = this.track(restart);
    // After `starting` resolves, not inside it: a hook's own send() waits on it.
    void restart.then(() => this.runRestoreHooks(), () => undefined);
  }

  private async runRestoreHooks(): Promise<void> {
    for (const hook of [...this.restoreHooks]) {
      try {
        await hook();
      } catch (error) {
        this.log.warn(LOG_PREFIX, "a restore hook failed", error);
      }
    }
  }

  private setHealth(health: ScreenEngineHealth): void {
    if (this.health === health) {
      return;
    }
    this.health = health;
    this.notify(this.healthListeners, health);
  }

  // A listener that throws is logged and skipped; the others still hear it.
  private notify<T>(listeners: Set<(value: T) => void>, value: T): void {
    for (const listener of [...listeners]) {
      try {
        listener(value);
      } catch (error) {
        this.log.warn(LOG_PREFIX, "a listener failed", error);
      }
    }
  }

  private get log(): ScreenEngineLogger {
    return this.options.logger;
  }
}
