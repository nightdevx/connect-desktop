import { EngineProcessManager, type EngineOptions } from "../engine-process";
import {
  VOICE_ENGINE_KIND,
  type VoiceEngineCommand,
  type VoiceEngineEvent,
  type VoiceEngineLink,
  type VoiceEngineReady,
} from "./link";

// The voice engine and the room it is in: keeps it running, puts it back into
// its room after a crash, and stops offering it when it keeps crashing. No
// electron import, so the check script runs it under plain node with a fake
// engine; instance.ts decides whether there is one and adds the app hooks.

/** What a client says to the backend when its voice engine works. */
export const VOICE_FEATURE = "ses-1";

/** How long entering a room waits for an engine that is still starting. */
export const JOIN_WAIT_MS = 2_000;

const DEFAULTS = {
  restartDelayMs: 100,
  // The third crash within ten minutes is the last.
  maxRestarts: 2,
  restartWindowMs: 10 * 60_000,
};

export class VoiceEngine {
  private readonly manager: EngineProcessManager<VoiceEngineCommand, VoiceEngineEvent, VoiceEngineReady>;
  private roomId: string | null = null;
  // Moved by everything that makes an entry in progress out of date.
  private entry = 0;
  private available = false;
  private closed = false;
  // For the rest of this app run: a machine it crashes on stays on LiveKit
  // instead of trying again every ten minutes, in the middle of a call.
  private gaveUp = false;
  private readonly availabilityListeners = new Set<() => void>();
  private readonly roomLostListeners = new Set<(roomId: string) => void>();

  public constructor(
    private readonly link: VoiceEngineLink,
    options: EngineOptions,
  ) {
    this.manager = new EngineProcessManager(VOICE_ENGINE_KIND, { ...DEFAULTS, ...options });
    this.manager.onHealth((health) => {
      if (health === "restarting") {
        // The entry went to an engine that is gone; onRestore makes a new one.
        this.entry += 1;
      } else if (health === "unhealthy") {
        this.gaveUp = true;
        // First, so that a listener who rejoins already says so without `ses-1`.
        this.setAvailable(false);
        this.loseRoom();
      }
    });
    this.manager.onRestore(async () => {
      if (this.roomId === null) {
        return;
      }
      const entry = this.entry + 1;
      try {
        await this.enter(this.roomId);
      } catch (error) {
        if (entry === this.entry) {
          this.loseRoom();
          throw error; // the manager logs it
        }
      }
    });
  }

  /** Starts the engine, which then idles until there is a room. */
  public start(): void {
    if (this.closed || this.gaveUp) {
      return;
    }
    this.setAvailable(true);
    // A failure shows in the health.
    this.manager.ensureStarted().catch(() => undefined);
  }

  /** Whether to say `ses-1`: also while starting, not once the engine has failed for good. */
  public isAvailable(): boolean {
    return this.available;
  }

  /** Resolves when the engine is ready, has failed for good, or JOIN_WAIT_MS is over. Never rejects. */
  public async waitUntilSettled(timeoutMs = JOIN_WAIT_MS): Promise<void> {
    if (!this.available || this.manager.getHealth() === "ready") {
      return;
    }
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        off();
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      const off = this.manager.onHealth((health) => {
        if (health === "ready" || health === "unhealthy" || health === "stopped") {
          done();
        }
      });
    });
  }

  /**
   * Enters a room and keeps the engine in it across crashes. Rejects when it
   * could not be entered; resolves without entering when a later join, a leave
   * or a restart took over.
   */
  public async joinRoom(roomId: string): Promise<void> {
    if (!this.available) {
      throw new Error("voice engine not available");
    }
    this.roomId = roomId;
    const entry = this.entry + 1;
    try {
      await this.enter(roomId);
    } catch (error) {
      // Overtaken: a crash on the way in, for one, leaves the entry to the
      // restart, and onRoomLost speaks if that fails too.
      if (entry === this.entry) {
        this.roomId = null;
        throw error;
      }
    }
  }

  public async leaveRoom(): Promise<void> {
    const roomId = this.roomId;
    this.roomId = null;
    this.entry += 1;
    // An engine that is not running is in no room, and must not start for this.
    if (roomId !== null && this.manager.getHealth() === "ready") {
      await this.manager.send(this.link.leaveCommand(roomId));
    }
  }

  /** Runs when `ses-1` is to be said, or no longer. */
  public onAvailabilityChange(listener: () => void): () => void {
    this.availabilityListeners.add(listener);
    return () => this.availabilityListeners.delete(listener);
  }

  /**
   * Runs when the engine cannot get back into its room. The app then rejoins
   * the ordinary way; if the engine was given up, `ses-1` is already withdrawn
   * and the backend moves the room to LiveKit.
   */
  public onRoomLost(listener: (roomId: string) => void): () => void {
    this.roomLostListeners.add(listener);
    return () => this.roomLostListeners.delete(listener);
  }

  /** On quit or update: closes the engine for good. */
  public dispose(): Promise<void> {
    this.closed = true;
    this.available = false;
    this.roomId = null;
    this.entry += 1;
    return this.manager.dispose();
  }

  private async enter(roomId: string): Promise<void> {
    const entry = ++this.entry;
    // Ready first: a ticket is short-lived and must not age while it starts.
    await this.manager.ensureStarted();
    if (entry !== this.entry) {
      return;
    }
    const command = await this.link.joinCommand(roomId);
    if (entry === this.entry) {
      await this.manager.send(command);
    }
  }

  private loseRoom(): void {
    const roomId = this.roomId;
    this.roomId = null;
    this.entry += 1;
    if (roomId !== null) {
      this.roomLostListeners.forEach((listener) => listener(roomId));
    }
  }

  private setAvailable(available: boolean): void {
    if (this.available !== available) {
      this.available = available;
      this.availabilityListeners.forEach((listener) => listener());
    }
  }
}

// The one the request code reads; instance.ts registers it when there is one.
let active: VoiceEngine | null = null;

export const setVoiceEngine = (engine: VoiceEngine | null): void => {
  active = engine;
};

/** `base` plus `ses-1` while the voice engine can be used. */
export const withVoiceFeature = (base: string): string =>
  active?.isAvailable() ? `${base},${VOICE_FEATURE}` : base;

/** Before a room is entered. Returns at once when there is no voice engine. */
export const waitForVoiceEngine = (): Promise<void> => active?.waitUntilSettled() ?? Promise.resolve();
