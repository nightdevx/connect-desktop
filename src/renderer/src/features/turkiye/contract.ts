// The seams between the parts of Türkiye Turu: the shell (which owns the table,
// the playback and the socket), the 3D scene, and the screens over it. Each part
// imports this file and never another part's internals.

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeDeck, TurkiyeEvent, TurkiyeMode } from "@shared/turkiye";

export type SceneQuality = "auto" | "high" | "low";

export type SceneFocus =
  /** `glance`: only for as long as a trade lasts. */
  | { kind: "overview"; glance?: boolean }
  /** The picture behind the start screen: the board from low down, the players
   *  on the first corner, the camera drifting slowly. The menu lies on the left. */
  | { kind: "menu" }
  /** Straight down: the plainest view of the map and every tile name. */
  | { kind: "top" }
  /** Low over the first corner, where everybody lines up before the start. */
  | { kind: "start" }
  /** The same corner, close to the one figure that is being chosen. */
  | { kind: "pick" }
  /** The same corner once more, with nobody there but whoever won. */
  | { kind: "win"; seats: readonly number[] }
  /** A player's figure; `glance` as for a tile. */
  | { kind: "seat"; seat: number; glance?: boolean }
  /** Locked to this player: in the middle wherever the figure goes, until the next focus. */
  | { kind: "follow"; seat: number }
  /** A glance: only for as long as its card is open. */
  | { kind: "tile"; tile: number }
  /** The glance is over: to the view from before it, however that came about. */
  | { kind: "back" };

/** What is heard of the game: a file each in assets/turkiye/sounds. The steps are
 *  the notes of a scale. */
export type TurkiyeCue =
  | "auction" | "bankrupt" | "bid" | "build" | "buy" | "card" | "debt" | "dice" | "die" | "double" | "free" | "gain"
  | "lock" | "pay" | "pot" | "sell" | "sold" | "start" | "stuck" | "trade" | "trade-open" | "turn" | "win"
  | `step-${number}`;

export interface TurkiyeSceneOptions {
  canvas: HTMLCanvasElement;
  quality: SceneQuality;
  /** No camera flights and no hops: pieces fade or cut to where they belong. */
  reducedMotion: boolean;
  onTile: (tile: number) => void;
  onDeck: (deck: TurkiyeDeck) => void;
  /** Something is to be heard now that has to do with that seat. */
  onCue: (cue: TurkiyeCue, seat: number) => void;
  /** True when the graphics card has not given the picture back for a while. */
  onLost: (lost: boolean) => void;
  /** What the figure this screen flies with `soar` does, for the other screens:
   *  up or down, and the point it heads for (none: it hangs where it is). Called
   *  on every change, many times a second while the pointer moves. */
  onSoar?: (flight: { on: boolean; x?: number; z?: number }) => void;
}

/** The scene knows nothing of React, the socket or the rules. */
export interface TurkiyeScene {
  /** Puts the pawn of every seat on the board (indexes into TURKIYE_PAWNS) and
   *  gives what that seat owns its colour. */
  seat(pawns: readonly number[]): void;
  /** Puts every piece where `board` says, at once. */
  setBoard(board: TurkiyeBoard): void;
  /** Animates one event and resolves when the next may start. Kinds with
   *  nothing to show resolve immediately. Never rejects. */
  play(event: TurkiyeEvent): Promise<void>;
  /** Finishes whatever is playing at once; the caller then calls setBoard. */
  skip(): void;
  focus(target: SceneFocus): void;
  /** CSS pixels covered by a side panel on the right (less than 0: on the left)
   *  by the dock at the bottom and by the player bar at the top: the board moves
   *  into the room that is left. */
  cover(right: number, bottom: number, top?: number): void;
  /** The deck that waits for a click glows and lifts a little; null for none. */
  invite(deck: TurkiyeDeck | null): void;
  /** These have won: they dance until this says nobody. */
  crown(seats: readonly number[]): void;
  /** Outlines tiles, for the trade table and the property list. */
  highlight(tiles: number[]): void;
  /** The figure at `seat`, if it has wings, takes off and from then on follows the
   *  pointer while that is pressed on the board, its stand keeping its tile, or
   *  comes home and lands: the other of what it does now, unless `on` says which.
   *  The other screens hear of it through `onSoar`. */
  soar(seat: number, on?: boolean): void;
  /** Shows what another screen's `onSoar` said of the figure at `seat`. That
   *  figure is not steered from here, and stays down while it is its turn. */
  lead(seat: number, on: boolean, x?: number, z?: number): void;
  setQuality(quality: SceneQuality): void;
  /** Stops drawing while false (window hidden, another section on screen). */
  setActive(active: boolean): void;
  dispose(): void;
}

export type CreateTurkiyeScene = (options: TurkiyeSceneOptions) => TurkiyeScene;

/** What every screen over the scene is given. */
export interface TurkiyePanelProps {
  table: MinigameTable;
  /** The board as far as the animations have got, not the newest one. */
  board: TurkiyeBoard;
  /** True once the animations have caught up: only then offer an action. */
  settled: boolean;
  /** The viewer's seat, -1 for the audience. */
  mySeat: number;
  /** performance.now() at which the current decision runs out; 0 for no clock. */
  deadline: number;
  /** A request is on its way: disable the buttons. */
  busy: boolean;
  /** Sends a move spelled by turkiyeMove. */
  act: (move: string) => void;
  /** The tile whose card is open, or null. */
  selectedTile: number | null;
  selectTile: (tile: number | null) => void;
}

export interface TurkiyeHudProps extends TurkiyePanelProps {
  /** The card being shown, from a "card" event; null when none is up. */
  reveal: { card: string; seat: number } | null;
  /** The reader is done with it (a click, or its own timer). */
  onRevealDone: () => void;
  focus: (target: SceneFocus) => void;
}

export interface TurkiyeResultProps extends TurkiyePanelProps {
  onRestart: () => void;
  onLeave: () => void;
}

export interface TurkiyePickProps {
  table: MinigameTable;
  mySeat: number;
  /** The pawn every seat holds. */
  pawns: readonly number[];
  /** Which one stands there: an index into TURKIYE_PAWNS. */
  shown: number;
  busy: boolean;
  onShow: (pawn: number) => void;
  /** Asks the server for it. */
  onPick: (pawn: number) => void;
  onDone: () => void;
}

export interface TurkiyeLobbyProps {
  table: MinigameTable;
  mySeat: number;
  busy: boolean;
  isHost: boolean;
  onConfigure: (settings: { mode?: TurkiyeMode; teams?: boolean; maxSeats?: number }) => void;
  /** Changes the viewer's own side, at a table with teams. */
  onTeam: (team: number) => void;
  onStart: () => void;
  /** Back to the character screen. */
  onChange: () => void;
  /** The rules are open beside the panel. */
  rules: boolean;
  onRules: (open: boolean) => void;
}
