// The seams between the parts of Türkiye Turu: the shell (which owns the table,
// the playback and the socket), the 3D scene, and the screens over it. Each part
// imports this file and never another part's internals.

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeDeck, TurkiyeEvent } from "@shared/turkiye";

export type SceneQuality = "auto" | "high" | "low";

export type SceneFocus =
  | { kind: "overview" }
  /** Straight down: the plainest view of the map and every tile name. */
  | { kind: "top" }
  /** Low over the first corner, where everybody lines up before the start. */
  | { kind: "start" }
  | { kind: "seat"; seat: number }
  | { kind: "tile"; tile: number };

export interface TurkiyeSceneOptions {
  canvas: HTMLCanvasElement;
  quality: SceneQuality;
  /** No camera flights and no hops: pieces fade or cut to where they belong. */
  reducedMotion: boolean;
  onTile: (tile: number) => void;
  onDeck: (deck: TurkiyeDeck) => void;
  /** True when the graphics card has not given the picture back for a while. */
  onLost: (lost: boolean) => void;
}

/** The scene knows nothing of React, the socket or the rules. */
export interface TurkiyeScene {
  /** Puts the figures of the first `count` seats on the board (TURKIYE_PAWNS);
   *  a figure of the viewer's own stands in at `mine`, -1 for the audience. */
  seat(count: number, mine: number): void;
  /** Puts every piece where `board` says, at once. */
  setBoard(board: TurkiyeBoard): void;
  /** Animates one event and resolves when the next may start. Kinds with
   *  nothing to show resolve immediately. Never rejects. */
  play(event: TurkiyeEvent): Promise<void>;
  /** Finishes whatever is playing at once; the caller then calls setBoard. */
  skip(): void;
  focus(target: SceneFocus): void;
  /** CSS pixels covered by a side panel on the right (less than 0: on the left)
   *  and by the dock at the bottom: the board moves into the room that is left. */
  cover(right: number, bottom: number): void;
  /** The deck that waits for a click glows and lifts a little; null for none. */
  invite(deck: TurkiyeDeck | null): void;
  /** The winner dances until this says -1. */
  crown(seat: number): void;
  /** Outlines tiles, for the trade table and the property list. */
  highlight(tiles: number[]): void;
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

export interface TurkiyeTradeProps extends TurkiyePanelProps {
  highlight: (tiles: number[]) => void;
}

export interface TurkiyeResultProps extends TurkiyePanelProps {
  onRestart: () => void;
  onLeave: () => void;
}

export interface TurkiyeLobbyProps {
  table: MinigameTable;
  mySeat: number;
  busy: boolean;
  isHost: boolean;
  onConfigure: (settings: { mode?: "hizli" | "klasik"; maxSeats?: number }) => void;
  onStart: () => void;
}
