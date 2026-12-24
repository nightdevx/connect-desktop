import type { VoiceRoomRef } from "../../shared/voice-engine-bridge";
import type {
  VoiceEngineCommand,
  VoiceEngineEvent,
  VoiceEngineReadyEvent,
} from "../../shared/voice-engine-protocol";
import { EngineProcessManager, type EngineHealth, type EngineOptions } from "../engine-process";
import { VOICE_ENGINE_KIND, type VoiceEngineLink } from "./link";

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
  private readonly manager: EngineProcessManager<VoiceEngineCommand, VoiceEngineEvent, VoiceEngineReadyEvent>;
  private room: VoiceRoomRef | null = null;
  // Moved by everything that makes an entry in progress out of date.
  private entry = 0;
  // The entry whose ticket is being fetched; 0: none.
  private entering = 0;
  // Settles once a new engine process has been given the settings.
  private configured: Promise<unknown> = Promise.resolve();
  private available = false;
  private closed = false;
  // For the rest of this app run: a machine it crashes on stays on LiveKit
  // instead of trying again every ten minutes, in the middle of a call.
  private gaveUp = false;
  private readonly availabilityListeners = new Set<() => void>();
  private readonly roomLostListeners = new Set<(room: VoiceRoomRef, error?: unknown) => void>();

  public constructor(
    private readonly link: VoiceEngineLink,
    options: EngineOptions,
  ) {
    this.manager = new EngineProcessManager(VOICE_ENGINE_KIND, { ...DEFAULTS, ...options });
    this.manager.onHealth((health) => {
      if (health === "ready") {
        this.configured = Promise.all(link.settings().map((command) => this.manager.send(command))).catch(
          () => undefined, // it died again; the next one is configured anew
        );
      } else if (health === "restarting") {
        // The entry went to an engine that is gone; onRestore makes a new one.
        this.entry += 1;
        this.entering = 0;
      } else if (health === "unhealthy") {
        this.gaveUp = true;
        // First, so that a listener who rejoins already says so without `ses-1`.
        this.setAvailable(false);
        this.loseRoom();
      }
    });
    this.manager.onRestore(async () => {
      if (this.room) {
        try {
          await this.enter(this.room);
        } catch (error) {
          this.loseRoom(error);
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

  /** The room the engine is kept in, also while it is entered or restored. */
  public getRoom(): VoiceRoomRef | null {
    return this.room;
  }

  /** Whether a ticket for the room is on its way to the engine. */
  public isEntering(): boolean {
    return this.entering !== 0;
  }

  public getHealth(): EngineHealth {
    return this.manager.getHealth();
  }

  public onHealth(listener: (health: EngineHealth) => void): () => void {
    return this.manager.onHealth(listener);
  }

  /** Where the running engine takes the app's own sounds, null while there is none. */
  public onSoundPipe(listener: (path: string | null) => void): void {
    this.manager.onHealth((health) => {
      if (health !== "ready") {
        listener(null);
        return;
      }
      this.manager.ensureStarted().then(
        (ready) => listener(ready.soundPipe ?? null),
        () => undefined, // it died again, which was said already
      );
    });
  }

  public onEvent(listener: (event: VoiceEngineEvent) => void): () => void {
    return this.manager.onEvent(listener);
  }

  /** Waits for an engine that is starting; never brings back one that was given up. */
  public async send(command: VoiceEngineCommand): Promise<void> {
    if (!this.available) {
      throw new Error("voice engine not available");
    }
    await this.manager.send(command);
  }

  /**
   * Enters a room and keeps the engine in it across crashes. Rejects when it
   * could not be entered, and is then in no room; resolves without entering
   * when a later join, a leave or a restart took over.
   */
  public async joinRoom(room: VoiceRoomRef): Promise<void> {
    if (!this.available) {
      throw new Error("voice engine not available");
    }
    this.room = room;
    try {
      await this.enter(room);
    } catch (error) {
      this.leaveRoom();
      throw error;
    }
  }

  /** Enters the current room again, with a new ticket. */
  public async reenterRoom(): Promise<void> {
    if (this.room) {
      await this.enter(this.room);
    }
  }

  public leaveRoom(): void {
    const wasInRoom = this.room !== null;
    this.forgetRoom();
    // An engine that is not running is in no room, and must not start for this.
    if (wasInRoom && this.manager.getHealth() === "ready") {
      this.manager.send({ type: "leave" }).catch(() => undefined); // it died: out as well
    }
  }

  /** The engine is out of its room already. */
  public forgetRoom(): void {
    this.room = null;
    this.entry += 1;
    this.entering = 0;
  }

  /** Runs when `ses-1` is to be said, or no longer. */
  public onAvailabilityChange(listener: () => void): () => void {
    this.availabilityListeners.add(listener);
    return () => this.availabilityListeners.delete(listener);
  }

  /**
   * Runs when the engine cannot get (back) into its room, with what stopped it
   * if anything but the engine did. The app then rejoins
   * the ordinary way; if the engine was given up, `ses-1` is already withdrawn
   * and the backend moves the room to LiveKit.
   */
  public onRoomLost(listener: (room: VoiceRoomRef, error?: unknown) => void): () => void {
    this.roomLostListeners.add(listener);
    return () => this.roomLostListeners.delete(listener);
  }

  /** On quit or update: closes the engine for good. */
  public dispose(): Promise<void> {
    this.closed = true;
    this.available = false;
    this.forgetRoom();
    return this.manager.dispose();
  }

  private loseRoom(error?: unknown): void {
    const room = this.room;
    this.leaveRoom();
    if (room) {
      this.roomLostListeners.forEach((listener) => listener(room, error));
    }
  }

  // Rejects only while nothing else took over: a crash on the way in, for one,
  // leaves the entry to the restart, and onRoomLost speaks if that fails too.
  private async enter(room: VoiceRoomRef): Promise<void> {
    const entry = ++this.entry;
    this.entering = entry;
    try {
      // Ready first: a ticket is short-lived and must not age while it starts.
      await this.manager.ensureStarted();
      await this.configured;
      if (entry !== this.entry) {
        return;
      }
      const command = await this.link.entryCommand(room);
      if (entry === this.entry) {
        await this.manager.send(command);
      }
    } catch (error) {
      if (entry === this.entry) {
        throw error;
      }
    } finally {
      if (this.entering === entry) {
        this.entering = 0;
      }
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
