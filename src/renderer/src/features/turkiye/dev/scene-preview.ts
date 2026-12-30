// The scene alone, for headless screenshots:
//   /turkiye-scene.html?view=overview|top|city|seat|pawns|menu|map&tile=35&seats=6&play=roll
//   &quality=high|low|auto&reduced=1&seat=2&figures=1|fail&late=1500
//   &sold=none|half|all&level=4&mortgaged=1&crowd=4&cover=400,130&pawns=6,0,1
// play=double|second|triple: that many doubles in a row, and where they lead.
// "sold" deals the places out by region instead of using the sample; "crowd"
// puts everybody on that square; "cover" is what the panel and the dock take.
// "figures" puts simple stand-ins on the board in place of the real players;
// they write down which clip runs.
// "city" and "tile" both go to a tile; view=pawns lines all eight up on Yola Çık;
// view=menu is the picture behind the start screen;
// view=map goes close to the landscape: &x=0&z=0&dist=18&el=0.75&az=0.
// window.sahne has the scene, the events and check(), which returns what is wrong.
import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { TURKIYE_PAWNS, type TurkiyeEvent, type TurkiyeEventKind } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import type { SceneFocus, SceneQuality } from "../contract";
import { PAWN_BASE } from "../scene/characters";
import type { Figure, FigureClip, LoadFigures } from "../scene/figures/types";
import { TILE_COUNT, pawnSlot, tileRect } from "../scene/layout";
import { TurkiyeStage } from "../scene/stage";
import { sampleBoard } from "./sample";

const params = new URLSearchParams(window.location.search);
/** Who plays, where the seats alone do not say it: pawns=6,0,1 seats the courier first. */
const cast = params.get("pawns")?.split(",").map(Number) ?? null;
const seats = cast?.length ?? Number(params.get("seats") ?? 4);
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
  left: { seat: 1 },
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

/** What a stand-in shows, how long it lasts, and whether it goes on for good. */
const CLIPS: Record<FigureClip, { color: string; seconds: number; loop: boolean }> = {
  idle: { color: "#9aa4ad", seconds: 2, loop: true },
  walk: { color: "#2f7fc4", seconds: 0.8, loop: true },
  cheer: { color: "#2f8a5b", seconds: 1.4, loop: false },
  sad: { color: "#5b4b8a", seconds: 1.6, loop: false },
  stuck: { color: "#cf9420", seconds: 2, loop: true },
  wave: { color: "#ef4f6f", seconds: 1.2, loop: false },
  throw: { color: "#8d5524", seconds: 1.1, loop: false },
  fly: { color: "#35b3c4", seconds: 0.8, loop: true },
  win: { color: "#ffc933", seconds: 1, loop: true },
  lose: { color: "#22303a", seconds: 1.9, loop: false },
  takeoff: { color: "#35b3c4", seconds: 1.3, loop: false },
  land: { color: "#35b3c4", seconds: 1.2, loop: false },
};
const clips: string[] = [];
let alive = 0;

function standIn(seat: number): Figure {
  const object = new Group();
  const cloth = new MeshStandardMaterial();
  const body = new Mesh(new BoxGeometry(0.34, 0.8, 0.22).translate(0, 0.5, 0), cloth);
  const nose = new Mesh(new BoxGeometry(0.12, 0.12, 0.2).translate(0, 0.72, 0.16), new MeshStandardMaterial({ color: "#f2c9a5" }));
  const base = new Mesh(new CylinderGeometry(PAWN_BASE, PAWN_BASE, 0.06), new MeshStandardMaterial({ color: TURKIYE_PAWNS[seat].color }));
  body.add(nose);
  object.add(body, base);
  alive += 1;
  let now: FigureClip = "idle";
  let loop = true;
  let time = 0;
  let done: (() => void) | null = null;
  const change = (clip: FigureClip): void => {
    clips.push(`${seat}:${clip}`);
    const ended = done;
    done = null;
    now = clip;
    time = 0;
    cloth.color.set(CLIPS[clip].color);
    ended?.();
  };
  return {
    object,
    play(clip, options) {
      change(clip);
      loop = options?.loop ?? CLIPS[clip].loop;
      return new Promise((resolve) => {
        done = resolve;
      });
    },
    update(seconds) {
      time += seconds;
      const { seconds: length } = CLIPS[now];
      const beat = Math.sin((time / length) * Math.PI * 2);
      body.rotation.set(now === "sad" ? 0.35 : 0, 0, now === "walk" ? beat * 0.2 : 0);
      body.position.y = now === "cheer" || now === "win" ? Math.abs(beat) * 0.2 : 0;
      if (!loop && time > length && done !== null) {
        const ended = done;
        done = null;
        ended();
      }
    },
    still: change,
    dispose() {
      alive -= 1;
      for (const mesh of [body, nose, base]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}

const loadStandIns: LoadFigures = async () => {
  await new Promise((done) => {
    window.setTimeout(done, Number(params.get("late") ?? 0));
  });
  if (params.get("figures") === "fail") {
    throw new Error("no figures today");
  }
  return TURKIYE_PAWNS.map((_, seat) => standIn(seat));
};

const open = (): TurkiyeStage => {
  const stage = new TurkiyeStage({
    canvas,
    quality: (params.get("quality") ?? "high") as SceneQuality,
    reducedMotion: params.has("reduced"),
    onTile: (id) => clicks.push(`tile:${id}`),
    onDeck: (deck) => clicks.push(`deck:${deck}`),
    onCue: () => undefined,
    onLost: (lost) => clicks.push(`lost:${lost}`),
  }, params.has("figures") ? loadStandIns : undefined);
  if (params.get("view") === "menu") {
    // As the start screen does it: no board yet, and its panel on the left.
    stage.seat([...TURKIYE_PAWNS.keys()]);
    stage.cover(-0.42 * window.innerWidth, 0);
    return stage;
  }
  const board = sampleBoard("roll", seats);
  if (params.get("view") === "pawns") {
    board.seats = board.seats.map((seat) => ({ ...seat, pos: 0, bankrupt: false }));
  }
  if (params.has("crowd")) {
    board.seats = board.seats.map((seat) => ({ ...seat, pos: Number(params.get("crowd")), bankrupt: false }));
  }
  if (params.has("sold")) {
    const share = { none: 0, half: 0.5, all: 1 }[params.get("sold") ?? ""] ?? 0;
    const groups = TURKIYE_RULES.regions.map(({ id }) => id);
    let sold = 0;
    board.tiles = TURKIYE_RULES.tiles.map((rule, id) => {
      const nobody = { owner: -1, level: 0, mortgaged: false };
      if (rule.price === 0) {
        return nobody;
      }
      sold += 1;
      const region = rule.region === "" ? id : groups.indexOf(rule.region);
      // Owners whose colour is close to the region's own come first.
      const owner = [5, 2, 4, 2, 0, 1, 3][region % 7] % seats;
      const taken = (sold * share) % 1 === 0 && share > 0;
      return !taken ? nobody : {
        owner,
        level: rule.kind === "city" && !params.has("mortgaged") ? Number(params.get("level") ?? 0) : 0,
        mortgaged: params.has("mortgaged") && sold % 3 === 0,
      };
    });
  }
  stage.seat(cast ?? [...Array(seats).keys()]);
  stage.setBoard({ ...board, events: [event("turn", { seat: 0 })] });
  return stage;
};
const stage = open();

const VIEWS: Record<string, SceneFocus> = {
  overview: { kind: "overview" },
  top: { kind: "top" },
  menu: { kind: "menu" },
  city: { kind: "tile", tile },
  tile: { kind: "tile", tile },
  pawns: { kind: "tile", tile: 0 },
  seat: { kind: "seat", seat: Number(params.get("seat") ?? 0) },
};
if (params.get("view") === "map") {
  const at = (name: string, usual: number): number => Number(params.get(name) ?? usual);
  stage.rig.look(new Vector3(at("x", 0), 0, at("z", 0)), at("dist", 18), at("el", 0.75), at("az", 0));
} else {
  stage.focus(VIEWS[params.get("view") ?? "overview"]);
}
if (params.has("cover")) {
  const [right, bottom] = (params.get("cover") ?? "").split(",").map(Number);
  stage.cover(right, bottom);
}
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

/** The last of so many doubles in a row, with the walk that follows it. */
async function double(row: number): Promise<void> {
  stage.setBoard({ ...sampleBoard("roll", seats), doubles: row - 1, events: [event("turn", { seat: 0 })] });
  await stage.play(event("roll", { dice: [row + 2, row + 2] }));
  await stage.play(row === 3 ? event("jump", { from: 14, tile: 29 }) : event("move", { from: 14, tile: 18 + row * 2 }));
}

Object.assign(window, { sahne: { stage, open, event, clicks, clips, alive: () => alive, check, double } });

// F: the figure of the first seat takes off or comes home; in the air it follows the pressed pointer.
// B: that seat goes bankrupt first, to try the flight of one who is out of the game.
// M: it moves on to a far tile, N: to a near one.
let place = tile;
const move = (steps: number): void => {
  const from = place;
  place = (place + steps) % TILE_COUNT;
  void stage.play(event("move", { seat: 0, from, tile: place }));
};
window.addEventListener("keydown", (key) => {
  if (key.code === "KeyF" && !key.repeat) {
    stage.soar(0);
  }
  if ((key.code === "KeyM" || key.code === "KeyN") && !key.repeat) {
    move(key.code === "KeyM" ? 11 : 2);
  }
  if (key.code === "KeyB" && !key.repeat) {
    void stage.play(event("bankrupt", { seat: 0, other: 1 }));
  }
});

const play = params.get("play");
const ROWS: Record<string, number> = { double: 1, second: 2, triple: 3 };
if (play !== null) {
  void (play in ROWS ? double(ROWS[play]) : stage.play(event(play as TurkiyeEventKind)));
}
