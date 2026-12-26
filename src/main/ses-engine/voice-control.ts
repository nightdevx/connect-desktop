import type {
  VoiceBridgeEvent,
  VoiceEngineSnapshot,
  VoicePageCommand,
  VoiceRoomLostReason,
  VoiceRoomRef,
} from "../../shared/voice-engine-bridge";
import { VOICE_ATTRIBUTE } from "../../shared/voice-engine-bridge";
import type {
  JoinCommand,
  SetAttributesCommand,
  SwitchRoomCommand,
  VoiceAttributes,
  VoiceEndedEvent,
  VoiceEngineCommand,
  VoiceEngineEvent,
} from "../../shared/voice-engine-protocol";
import { DesktopApiError } from "../clients/base-client";
import type { EngineOptions } from "../engine-process";
import { EchoMemory } from "./echo-memory";
import { VoiceEngine } from "./voice-engine";

// What main knows about the voice so that neither a crashed engine nor a
// reloaded page ends it: the ticket, every setting the page sent, and the last
// event of each kind. The process itself is voice-engine.ts's; the page's side
// is ipc/handlers/voice-engine-handlers.ts. Tickets and keys are never logged
// and never reach the page.

/** The backend's answer to POST /media/session, checked (request-session.ts). */
export interface VoiceTicket {
  voiceProvider: "ses";
  ticket: string;
  serverUrl: string;
  canSpeak: boolean;
  /** As the backend spells it, which is how the engine names it. */
  roomId: string;
}

/** Asks as a client with the voice engine. Null: LiveKit carries the room. */
export type RequestTicket = (room: VoiceRoomRef | { kind: "test" }) => Promise<VoiceTicket | null>;

export interface VoiceControlDeps {
  engine: EngineOptions;
  requestTicket: RequestTicket;
  emit: (event: VoiceBridgeEvent) => void;
  echoFile: string;
  /** For the check script. */
  timing?: Partial<typeof TIMING>;
}

const TIMING = {
  /** A ticket lasts 60 s; an older one could run out on the way. */
  ticketMaxAgeMs: 45_000,
  /** Without `joined` for this long, the voice server counts as unreachable. */
  joinTimeoutMs: 10_000,
  /** Between tries after the server refused a move; right after a kick or a move it does so for up to 5 s. */
  switchRetryMs: 1_000,
  /** How long a microphone may be open without a page to close it with. */
  pagelessMs: 10_000,
};

export const PROVIDER_CHANGED = "VOICE_PROVIDER_CHANGED";

export const voiceEngineUnavailable = (): DesktopApiError =>
  new DesktopApiError("VOICE_ENGINE_UNAVAILABLE", 503, "Ses motoru kullanılamıyor.");

const providerChanged = (): DesktopApiError =>
  new DesktopApiError(PROVIDER_CHANGED, 409, "Odanın ses sistemi değişti.");

const isProviderChange = (error: unknown): boolean =>
  error instanceof DesktopApiError && error.code === PROVIDER_CHANGED;

// No answer from the backend itself: none at all, or its proxy's.
const isUnreachable = (error: unknown): boolean =>
  error instanceof DesktopApiError && [502, 503, 504].includes(error.statusCode);

const sameRoom = (a: VoiceRoomRef | null, b: VoiceRoomRef): boolean => a?.kind === b.kind && a.id === b.id;

const NO_EVENTS = {
  connection: null,
  members: null,
  speakers: null,
  devices: null,
  input: null,
  output: null,
} satisfies Partial<VoiceEngineSnapshot>;

type LastEvents = Pick<VoiceEngineSnapshot, keyof typeof NO_EVENTS>;

export class VoiceControl {
  public readonly engine: VoiceEngine;
  private readonly timing: typeof TIMING;
  private readonly echo: EchoMemory;

  // The latest of each setting, by type; one person's volume by type and person.
  private readonly settings = new Map<string, VoiceEngineCommand>();
  private attributes: VoiceAttributes = {};
  private last: LastEvents = { ...NO_EVENTS };

  private kept: { room: VoiceRoomRef; ticket: VoiceTicket; at: number } | null = null;
  // Of the last entry; roomId is what the engine calls the room.
  private entered: { kind: VoiceRoomRef["kind"]; roomId: string; serverUrl: string } | null = null;
  // From a room the engine is still in to another one.
  private moving = false;

  private joinTimer: NodeJS.Timeout | null = null;
  // Waiting for `joined`, also while the backend is asked whether it answers.
  private awaitingJoin = false;
  // Moved whenever that wait ends.
  private wait = 0;
  private networkDown = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private pageTimer: NodeJS.Timeout | null = null;
  private micTesting = false;

  public constructor(private readonly deps: VoiceControlDeps) {
    this.timing = { ...TIMING, ...deps.timing };
    this.echo = new EchoMemory(deps.echoFile);
    this.engine = new VoiceEngine(
      { settings: () => this.allSettings(), entryCommand: (room) => this.entryCommand(room) },
      deps.engine,
    );
    this.engine.onEvent((event) => this.onEvent(event));
    this.engine.onAvailabilityChange(() =>
      deps.emit({ type: "available", available: this.engine.isAvailable() }),
    );
    this.engine.onRoomLost((room, error) => {
      this.onOutOfRoom();
      deps.emit({ type: "roomLost", room, reason: isProviderChange(error) ? "providerChanged" : "engine" });
    });
    this.engine.onHealth((health) => {
      if (health === "restarting" || health === "unhealthy") {
        this.last = { ...NO_EVENTS };
        this.micTesting = false;
        this.moving = false;
        this.stopWaiting();
      }
    });
  }

  public snapshot(): VoiceEngineSnapshot {
    const room = this.engine.getRoom();
    const { connection, members, speakers, ...devices } = this.last;
    return {
      available: this.engine.isAvailable(),
      room,
      muted: this.isOn("setMuted"),
      deafened: this.isOn("setDeafened"),
      connection: room && connection,
      members: room && members,
      speakers: room && speakers,
      ...devices,
    };
  }

  /** For the join that follows. Null: LiveKit carries the room. */
  public keepTicket(room: VoiceRoomRef, ticket: VoiceTicket | null): void {
    this.kept = ticket && { room, ticket, at: Date.now() };
  }

  public async join(room: VoiceRoomRef): Promise<void> {
    if (!this.engine.isAvailable()) {
      throw voiceEngineUnavailable();
    }
    this.moving = !sameRoom(this.engine.getRoom(), room) && (this.moving || this.isInRoom());
    this.stopWaiting();
    try {
      await this.engine.joinRoom(room);
    } catch (error) {
      this.onOutOfRoom();
      throw error;
    }
  }

  public leave(): void {
    this.engine.leaveRoom();
    this.onOutOfRoom();
  }

  public async command(command: VoicePageCommand): Promise<void> {
    if (!this.engine.isAvailable()) {
      throw voiceEngineUnavailable();
    }
    switch (command.type) {
      case "setAttributes":
        return this.setAttributes(command);
      case "setMuted":
        this.setMuted(command);
        return;
      // Not settings: they are over when the engine is.
      case "micTest":
        this.micTesting = command.on;
        return this.engine.send(command);
      case "roomMessage":
        return this.engine.send(command);
      case "setVolume":
        return this.set(`setVolume ${command.userId}`, command);
      default:
        return this.set(command.type, command);
    }
  }

  public async netTest(): Promise<void> {
    if (!this.engine.isAvailable()) {
      throw voiceEngineUnavailable();
    }
    const ticket = await this.deps.requestTicket({ kind: "test" });
    if (!ticket) {
      throw voiceEngineUnavailable();
    }
    await this.engine.send({ type: "netTest", url: ticket.serverUrl, ticket: ticket.ticket });
  }

  public pageAttached(): void {
    if (this.pageTimer) {
      clearTimeout(this.pageTimer);
      this.pageTimer = null;
    }
  }

  /**
   * The page reloads or crashed. The room goes on, but not with an open microphone nobody can close.
   * A call does not: the page's half of its key is gone, and the next page knows of no call.
   */
  public pageGone(): void {
    if (this.micTesting) {
      this.micTesting = false;
      this.sendNow({ type: "micTest", on: false });
    }
    if (this.engine.getRoom()?.kind === "call") {
      this.leave();
    }
    this.pageTimer ??= setTimeout(() => {
      this.pageTimer = null;
      if (this.engine.getRoom()) {
        this.setMuted({ type: "setMuted", on: true });
      }
    }, this.timing.pagelessMs);
  }

  /** The window was closed for good. */
  public windowClosed(): void {
    this.pageAttached(); // ends the wait for one
    this.leave();
  }

  public dispose(): Promise<void> {
    this.pageAttached();
    this.stopWaiting();
    return this.engine.dispose();
  }

  // --- settings --------------------------------------------------------------

  private set(key: string, command: VoiceEngineCommand): void {
    this.settings.set(key, command);
    this.sendNow(command);
  }

  // An engine that is starting gets everything at once when it is ready.
  private sendNow(command: VoiceEngineCommand): void {
    if (this.engine.getHealth() === "ready") {
      this.engine.send(command).catch(() => undefined); // it died: the same
    }
  }

  private setMuted(command: Extract<VoicePageCommand, { type: "setMuted" }>): void {
    this.set(command.type, command);
    this.setAttributes({ type: "setAttributes", set: { [VOICE_ATTRIBUTE.muted]: command.on ? "1" : "" } });
  }

  private setAttributes(command: SetAttributesCommand): void {
    this.attributes = Object.fromEntries(
      Object.entries({ ...this.attributes, ...command.set }).filter(([, value]) => value !== ""),
    );
    this.sendNow(command);
  }

  private attributeCommands(): SetAttributesCommand[] {
    return Object.keys(this.attributes).length > 0 ? [{ type: "setAttributes", set: this.attributes }] : [];
  }

  private allSettings(): VoiceEngineCommand[] {
    return [
      { type: "setEchoMemory", devices: this.echo.all() },
      ...this.settings.values(),
      ...this.attributeCommands(),
    ];
  }

  private isOn(type: "setMuted" | "setDeafened"): boolean {
    const command = this.settings.get(type);
    return command !== undefined && "on" in command && command.on;
  }

  // --- the room --------------------------------------------------------------

  private isInRoom(): boolean {
    return this.last.connection?.state === "joined" && this.last.members?.roomId === this.entered?.roomId;
  }

  private async entryCommand(room: VoiceRoomRef): Promise<JoinCommand | SwitchRoomCommand> {
    const { kept } = this;
    this.kept = null;
    const ticket =
      kept && sameRoom(kept.room, room) && Date.now() - kept.at < this.timing.ticketMaxAgeMs
        ? kept.ticket
        : await this.deps.requestTicket(room);
    if (!ticket) {
      throw providerChanged();
    }
    if (this.engine.getRoom() !== room) {
      throw new Error("overtaken"); // heard by nobody (VoiceEngine.enter)
    }
    // switchRoom stays on the connection it has, and has no word for a call's encryption.
    const canSwitch =
      this.last.connection?.state === "joined" &&
      this.moving &&
      room.kind === "room" &&
      this.entered?.kind === "room" &&
      this.entered.serverUrl === ticket.serverUrl;
    this.entered = { kind: room.kind, roomId: ticket.roomId, serverUrl: ticket.serverUrl };
    this.awaitJoin();
    return canSwitch
      ? { type: "switchRoom", ticket: ticket.ticket }
      : {
          type: "join",
          url: ticket.serverUrl,
          ticket: ticket.ticket,
          ...(room.kind === "call" ? { e2ee: true } : {}),
        };
  }

  // needTicket, or a move the server refused.
  private async renewTicket(): Promise<void> {
    if (!this.engine.getRoom() || this.engine.isEntering()) {
      return;
    }
    try {
      await this.engine.reenterRoom();
    } catch (error) {
      if (isProviderChange(error)) {
        this.lose("providerChanged");
      } else if (isUnreachable(error)) {
        this.networkDown = true;
      }
      // Else the next needTicket asks again, until the wait for `joined` is over.
    }
  }

  private lose(reason: VoiceRoomLostReason): void {
    const room = this.engine.getRoom();
    if (room) {
      this.leave();
      this.deps.emit({ type: "roomLost", room, reason });
    }
  }

  // After every way out of a room. The engine forgets the attributes with it,
  // but a microphone that stays muted is to be seen as muted in the next room.
  private onOutOfRoom(): void {
    this.stopWaiting();
    this.moving = false;
    this.networkDown = false;
    this.last = { ...this.last, connection: null, members: null, speakers: null };
    this.settings.delete("setE2eeKey");
    this.attributes = this.isOn("setMuted") ? { [VOICE_ATTRIBUTE.muted]: "1" } : {};
    this.attributeCommands().forEach((command) => this.sendNow(command));
  }

  // --- waiting for `joined` --------------------------------------------------

  private awaitJoin(): void {
    if (!this.awaitingJoin) {
      this.awaitingJoin = true;
      this.joinTimer = setTimeout(() => void this.onJoinTimeout(), this.timing.joinTimeoutMs);
    }
  }

  private stopWaiting(): void {
    this.awaitingJoin = false;
    this.wait += 1;
    for (const timer of [this.joinTimer, this.retryTimer]) {
      if (timer) {
        clearTimeout(timer);
      }
    }
    this.joinTimer = null;
    this.retryTimer = null;
  }

  // The voice server does not answer. Does the backend? If not either, it is the network.
  private async onJoinTimeout(): Promise<void> {
    const room = this.engine.getRoom();
    if (!room) {
      return;
    }
    const { wait } = this;
    let lost: VoiceRoomLostReason | null = "unreachable";
    try {
      if (!(await this.deps.requestTicket(room))) {
        lost = "providerChanged";
      }
    } catch (error) {
      if (isUnreachable(error)) {
        lost = null;
      }
    }
    if (wait !== this.wait) {
      return;
    }
    // The network is only just back: the engine gets its time from now.
    const recovered = this.networkDown && lost === "unreachable";
    this.networkDown = lost === null;
    if (lost && !recovered) {
      this.lose(lost);
      return;
    }
    this.awaitingJoin = false;
    this.awaitJoin();
  }

  private onConnectionChange(event: VoiceEngineEvent): void {
    // While a ticket is fetched the events are still about the room before.
    if (!this.engine.getRoom() || this.engine.isEntering()) {
      return;
    }
    if (this.isInRoom()) {
      this.moving = false;
      this.networkDown = false;
      this.stopWaiting();
    } else if (event.type === "connection") {
      this.awaitJoin();
      if (event.state === "joined") {
        // `room` follows at once, unless the server refused the move: then this is the old one.
        this.retryTimer ??= setTimeout(() => {
          this.retryTimer = null;
          if (this.last.connection?.state === "joined" && !this.isInRoom()) {
            void this.renewTicket();
          }
        }, this.timing.switchRetryMs);
      }
    }
  }

  // --- events ----------------------------------------------------------------

  private onEvent(event: VoiceEngineEvent): void {
    switch (event.type) {
      case "ready":
        return;
      case "error":
        console.warn(`[ses-engine] refused a command: ${event.code}`);
        return;
      case "needTicket":
        void this.renewTicket();
        return;
      case "echoDecision":
        this.echo.remember(event.device, event.path);
        return;
      case "ended":
        this.onEnded(event);
        return;
      case "connection":
        this.last.connection = event;
        this.onConnectionChange(event);
        break;
      case "room":
        this.last.members = event;
        this.onConnectionChange(event);
        break;
      case "speakers":
        this.last.speakers = event;
        break;
      case "devices":
        this.last.devices = event;
        break;
      case "deviceState":
        this.last[event.direction] = event;
        break;
      default:
    }
    this.deps.emit(event);
  }

  private onEnded(event: VoiceEndedEvent): void {
    if (this.moving) {
      // The end of the room it was leaving anyway, which took the move with it.
      this.attributeCommands().forEach((command) => this.sendNow(command));
      void this.renewTicket();
      return;
    }
    if (this.engine.getRoom()) {
      this.engine.forgetRoom();
      this.onOutOfRoom();
      this.deps.emit(event);
    }
  }
}
