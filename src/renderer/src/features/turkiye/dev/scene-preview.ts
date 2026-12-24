// The scene alone, for headless screenshots:
//   /turkiye-scene.html?view=overview|top|city|seat|pawns&tile=35&seats=6&play=roll
//   &quality=high|low|auto&reduced=1&seat=2
// "city" and "tile" both go to a tile; view=pawns lines all six up on Yola Çık.
// window.sahne has the scene, the events and check(), which returns what is wrong.
import type { TurkiyeEvent, TurkiyeEventKind } from "@shared/turkiye";
import type { SceneFocus, SceneQuality } from "../contract";
import { PAWN_BASE } from "../scene/characters";
import { TILE_COUNT, pawnSlot, tileRect } from "../scene/layout";
import { TurkiyeStage } from "../scene/stage";
import { sampleBoard } from "./sample";

const params = new URLSearchParams(window.location.search);
const seats = Number(params.get("seats") ?? 4);
const tile = Number(params.get("tile") ?? 35);
const clicks: string[] = [];

const EVENTS: Partial<Record<TurkiyeEventKind, Partial<TurkiyeEvent>>> = {
  turn: { seat: 1 },
  roll: { seat: 0, dice: [6, 1] },
  move: { seat: 0, from: 14, tile: 21 },
  jump: { seat: 0, from: 14, tile: 29 },
  die: { seat: 0, dice: [3], tile: 10 },
  buy: { seat: 0, tile: 25, amount: 290 },
  auctionEnd: { seat: 2, tile: 24, amount: 180 },
  build: { seat: 0, tile: 4, amount: 50 },
  sell: { seat: 0, tile: 1, amount: 25 },
  mortgage: { seat: 3, tile: 20, amount: 120 },
  redeem: { seat: 1, tile: 9, amount: 83 },
  card: { seat: 0, tile: 14, card: "s4" },
  rent: { seat: 0, other: 2, tile: 13, amount: 60 },
  pay: { seat: 0, amount: 80 },
  gain: { seat: 0, amount: 150 },
  collect: { seat: 0, other: 1, amount: 25 },
  pot: { seat: 0, amount: 210 },
  start: { seat: 0, amount: 200 },
  trade: {
    seat: 1, other: 0,
    offer: { id: 1, from: 1, to: 0, give: [5, 6], giveMoney: 120, want: [10], wantMoney: 0 },
  },
  bankrupt: { seat: 3, other: 0 },
  over: { seat: 2 },
};

let lastId = 100;
const event = (kind: TurkiyeEventKind, more: Partial<TurkiyeEvent> = {}): TurkiyeEvent => {
  lastId += 1;
  return { id: lastId, kind, seat: -1, other: -1, tile: -1, from: -1, amount: 0, ...EVENTS[kind], ...more };
};

const canvas = document.querySelector("canvas");
if (canvas === null) {
  throw new Error("no canvas");
}
const open = (): TurkiyeStage => {
  const stage = new TurkiyeStage({
    canvas,
    seats,
    quality: (params.get("quality") ?? "high") as SceneQuality,
    reducedMotion: params.has("reduced"),
    onTile: (id) => clicks.push(`tile:${id}`),
    onDeck: (deck) => clicks.push(`deck:${deck}`),
  });
  const board = sampleBoard("roll", seats);
  if (params.get("view") === "pawns") {
    board.seats = board.seats.map((seat) => ({ ...seat, pos: 0, bankrupt: false }));
  }
  stage.setBoard({ ...board, events: [event("turn", { seat: 0 })] });
  return stage;
};
const stage = open();

const VIEWS: Record<string, SceneFocus> = {
  overview: { kind: "overview" },
  top: { kind: "top" },
  city: { kind: "tile", tile },
  tile: { kind: "tile", tile },
  pawns: { kind: "tile", tile: 0 },
  seat: { kind: "seat", seat: Number(params.get("seat") ?? 0) },
};
stage.focus(VIEWS[params.get("view") ?? "overview"]);
stage.rig.cut();

/** Pawns that would touch each other or stand off their tile, for every crowd. */
function check(): string[] {
  const wrong: string[] = [];
  for (let id = 0; id < TILE_COUNT; id += 1) {
    const rect = tileRect(id);
    for (let count = 1; count <= 6; count += 1) {
      const slots = Array.from({ length: count }, (_, index) => pawnSlot(id, count, index));
      slots.forEach((a, i) => {
        const reach = PAWN_BASE * a.scale;
        if (Math.abs(a.x - rect.x) > rect.w / 2 - reach * 0.75 || Math.abs(a.z - rect.z) > rect.d / 2 - reach * 0.75) {
          wrong.push(`tile ${id}: pawn ${i + 1} of ${count} stands off the tile`);
        }
        for (const b of slots.slice(i + 1)) {
          if (Math.hypot(a.x - b.x, a.z - b.z) < reach * 2 - 0.01) {
            wrong.push(`tile ${id}: ${count} pawns touch`);
          }
        }
      });
    }
  }
  return wrong;
}

Object.assign(window, { sahne: { stage, open, event, clicks, check } });

const play = params.get("play");
if (play !== null) {
  void stage.play(event(play as TurkiyeEventKind));
}
