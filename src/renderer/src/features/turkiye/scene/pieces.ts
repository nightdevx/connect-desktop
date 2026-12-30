// Pawns, dice and card decks: what moves on the board.
import {
  type BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  type Ray,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { TURKIYE_PAWNS, type TurkiyeDeck } from "@shared/turkiye";
import { type Shared, canvasTexture } from "./board";
import { PAWN_BASE, character } from "./characters";
import type { Figure, FigureClip } from "./figures/types";
import { Kit } from "./kit";
import { CELL, INNER_D, INNER_W, TILE_COUNT, TILE_TOP, WALKING, lineSlot, passing, pawnSlot, route } from "./layout";
import { DIE_SIZE, coin, die, dieUp } from "./models";
import { clamp, easeInOut, easeOut, lerp, pop, steady } from "./motion";
import { PALETTE } from "./palette";
import { drawDeck } from "./tile-face";

interface PawnView {
  group: Group;
  /** Turns and sways inside the group, which only stands somewhere. */
  body: Group;
  /** Index into TURKIYE_PAWNS; -1: nobody sits here. */
  pawn: number;
  /** Null until the animated figures have loaded, or for good if they cannot. */
  figure: Figure | null;
  clip: FigureClip;
  /** Counts the clips, so that the end of an old one is not taken for the new one's. */
  shown: number;
  /** How much faster than drawn the clip runs. */
  rate: number;
  tile: number;
  out: boolean;
  stuck: boolean;
}

/** One figure flies freely, steered by its player, while its stand keeps its tile. */
interface Glide {
  seat: number;
  view: PawnView;
  wings: Wings;
  /** up: it takes off. air: it flies. down: it lands. */
  stage: "up" | "air" | "down";
  /** Seconds into the stage. */
  clock: number;
  /** Wing beats since it is in the air. */
  beats: number;
  /** It goes home to land, not where it is sent. */
  back: boolean;
  /** This screen steers it. Not: another player's screen says where it goes. */
  own: boolean;
  to: Vector3 | null;
  heading: number;
  speed: number;
  lean: number;
  /** From 0 on its stand to 1 at its height. */
  air: number;
}

/** Short legs cannot keep up with the pace along the board: the clip runs this
    much faster than drawn, more would be a blur, and the base slides the rest. */
const WALK_RATE = 2.3;

type Wings = NonNullable<Figure["wings"]>;
/** A figure with wings walks to a tile this near and flies to any further one. */
const ON_FOOT = 3;
/** How much faster than drawn it takes off, lands and at most beats its wings.
 *  The takeoff ends in a slow levelling out: faster, and it snaps flat. */
const [UP_RATE, DOWN_RATE, BEAT_RATE] = [1.6, 2, 1.6];
/** The part of the takeoff after which the feet are off the ground, and of the
 *  landing after which they are down again: it only gets on in between. */
const [LEAVES, LANDS] = [36 / 50, 23 / 48];
/** By air a corner is cut round over this much of the way before and after it. */
const ROUND = 1.2;
/** Radians it leans into a turn for each radian per second it turns, and at
 *  most: any further and a wing tip meets the board. */
const [BANK, LEAN] = [0.085, 0.25];
/** A free flight: board units a second at most, how high over its tile, how fast
 *  it comes about, and how it leans: up there no wing tip meets the board. */
const [SOAR_SPEED, SOAR_HEIGHT, SOAR_TURN] = [7, 1.1, 5];
/** This near to where it is sent it begins to hang in the air. */
const SOAR_NEAR = 1.4;
const [SOAR_BANK, SOAR_LEAN] = [0.15, 0.55];
/** The pointer leads it by its back, this high over the tiles. */
const SOAR_EYE = SOAR_HEIGHT + 1.1;
/** It stays over the board and a little way around it. */
const [SOAR_X, SOAR_Z] = [INNER_W / 2 + 2.5 * CELL, INNER_D / 2 + 2.5 * CELL];
/** A flight: the takeoff, the landing and a stretch between that grows with the way. */
const flyTime = (steps: number, wings: Wings): number =>
  (wings.takeoff / UP_RATE + wings.land / DOWN_RATE) * 1000 + 60 + steps * 110;

function shadowed(part: Object3D): void {
  part.castShadow = true;
  part.receiveShadow = true;
}

/** The shortest way round from one heading to another. */
const turned = (from: number, to: number, t: number): number =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

export class PawnsView {
  public readonly group = new Group();
  private readonly pawns: PawnView[] = [];
  private readonly ring: Mesh;
  private mover = -1;
  /** Turn of the camera the players line up for; null: they stand on their tiles. */
  private line: number | null = null;
  private lined = lineSlot;
  /** The only ones in that line; null: everybody. */
  private only: readonly number[] | null = null;
  private winners: readonly number[] = [];
  /** Both in the order of TURKIYE_PAWNS; the simple ones until the figures are here. */
  private readonly simple: Mesh[];
  private figures: Figure[] = [];
  private glide: Glide | null = null;
  /** Hears what the flier this screen steers does, for the other screens:
   *  up or down, and where it heads (null: it hangs where it is). */
  public tell: ((on: boolean, to: Vector3 | null) => void) | null = null;

  /** `still`: figures change pose, but do not move (reduced motion). `ground`: how
   *  much higher than the bare tile they stand on one. */
  public constructor(
    shared: Shared,
    private readonly still: boolean,
    private readonly ground: (tile: number) => number,
  ) {
    this.simple = TURKIYE_PAWNS.map((_, pawn) => new Mesh(character(pawn), shared.paint));
    this.simple.forEach(shadowed);
    for (let seat = 0; seat < TURKIYE_PAWNS.length; seat += 1) {
      const body = new Group();
      const group = new Group();
      group.add(body);
      this.pawns.push({
        group, body, pawn: -1, figure: null, clip: "idle", shown: 0, rate: 1, tile: 0, out: true, stuck: false,
      });
      this.group.add(group);
    }
    this.ring = new Mesh(
      new Kit().ring(PAWN_BASE + 0.045, 0.036, PALETTE.gold, { y: 0.02, rx: Math.PI / 2 }).build(),
      new MeshBasicMaterial({ color: PALETTE.gold, toneMapped: false }),
    );
    this.ring.visible = false;
    this.group.add(this.ring);
  }

  /** Who sits where, with which pawn. Whoever is new says hello; returns their seats. */
  public fill(pawns: readonly number[]): number[] {
    const before = new Set(this.pawns.flatMap(({ out, body }) => (out ? [] : body.children)));
    this.pawns.forEach((view, seat) => {
      view.pawn = pawns[seat] ?? -1;
      view.out = view.pawn < 0;
    });
    this.dress();
    const fresh = this.pawns.flatMap(({ out, body }, seat) => (out || before.has(body.children[0]) ? [] : [seat]));
    fresh.forEach((seat) => this.show(this.pawns[seat], this.still ? "idle" : "wave"));
    this.arrange();
    return fresh;
  }

  public position(seat: number): Vector3 | null {
    return this.pawns[seat]?.group.position ?? null;
  }

  /** The animated figures take the places of the simple pawns. */
  public adopt(figures: Figure[]): void {
    this.figures = figures;
    for (const { object } of figures) {
      object.traverse(shadowed);
    }
    this.dress();
    this.simple.forEach(({ geometry }) => geometry.dispose());
  }

  private dress(): void {
    this.pawns.forEach((view) => {
      const { body, pawn } = view;
      if (pawn < 0) {
        body.clear();
        view.figure = null;
        return;
      }
      const figure = this.figures.at(pawn) ?? null;
      figure?.paint?.(TURKIYE_PAWNS[pawn].color);
      const look = figure?.object ?? this.simple[pawn];
      if (body.children[0] !== look) {
        body.clear();
        // Takes it off the seat it stood at before, too.
        body.add(look);
        view.figure = figure;
        this.show(view, this.rest(view));
      }
    });
  }

  public get animated(): boolean {
    return this.pawns.some(({ figure }) => figure !== null);
  }

  /** Somebody does something short: worth every frame. What goes on for minutes,
   *  such as standing in traffic or the winner's dance, is not. */
  public get lively(): boolean {
    return this.playing(["walk", "wave", "throw", "cheer", "sad", "fly", "lose", "takeoff", "land"]);
  }

  /** Somebody moves enough for the shadow to show it. */
  public get casting(): boolean {
    return this.lively || this.playing(["win"]);
  }

  /** On the board to be seen: in the game, or out of it and flying about. */
  private seen(view: PawnView): boolean {
    return !view.out || this.glide?.view === view;
  }

  private playing(clips: FigureClip[]): boolean {
    return !this.still && this.pawns.some((view) => view.figure !== null && this.seen(view) && clips.includes(view.clip));
  }

  public update(seconds: number): void {
    this.glideOn(seconds);
    for (const view of this.pawns) {
      if (this.seen(view)) {
        view.figure?.update(seconds * view.rate);
      }
    }
  }

  /** Plays a clip once and goes back to standing; a dance goes on for good. */
  public act(seat: number, clip: FigureClip): void {
    const view = this.pawns[seat];
    // Whoever flies freely has no hands free.
    if (view !== undefined && !view.out && this.glide?.view !== view) {
      this.show(view, clip);
    }
  }

  /** These have won: they dance until this says nobody. */
  public crown(seats: readonly number[]): void {
    this.winners = seats;
    this.pawns.forEach((view, seat) => {
      if (seats.includes(seat) !== (view.clip === "win")) {
        this.settle(view, true);
        this.show(view, this.rest(view));
      }
    });
  }

  /** The next of the winners jumps for joy and dances on. */
  public rejoice(turn: number): void {
    if (this.winners.length > 0) {
      this.act(this.winners[turn % this.winners.length], "cheer");
    }
  }

  public hold(seat: number, stuck: boolean): void {
    const view = this.pawns[seat];
    if (view !== undefined && view.stuck !== stuck) {
      view.stuck = stuck;
      this.settle(view, true);
      this.show(view, this.rest(view));
    }
  }

  private rest(view: PawnView): FigureClip {
    if (this.winners.includes(this.pawns.indexOf(view))) {
      return "win";
    }
    return view.stuck ? "stuck" : "idle";
  }

  private show(view: PawnView, clip: FigureClip): void {
    const { figure } = view;
    view.clip = clip;
    view.shown += 1;
    view.rate = 1;
    if (figure === null) {
      return;
    }
    if (this.still) {
      figure.still(clip);
      return;
    }
    const mine = view.shown;
    const over = figure.play(clip);
    if (clip === "cheer" || clip === "sad" || clip === "wave" || clip === "throw") {
      void over.then(() => {
        // Another clip may have taken over: then it is not ours to end.
        if (view.shown === mine) {
          this.show(view, this.rest(view));
        }
      });
    }
  }

  public dispose(): void {
    for (const view of this.pawns) {
      if (view.figure !== null) {
        view.body.clear();
        view.figure = null;
        view.shown += 1;
      }
    }
    this.simple.forEach(({ geometry }) => geometry.dispose());
    this.figures.forEach((figure) => figure.dispose());
    this.figures = [];
    this.glide = null;
  }

  public setMover(seat: number): void {
    if (this.still && this.mover !== seat) {
      // Still poses do not end by themselves; the next turn is the end of them.
      this.pawns.forEach((view) => this.show(view, this.rest(view)));
    }
    this.mover = seat;
    // Its turn: the one another screen flies comes home, whatever that screen said last.
    if (this.glide?.seat === seat && !this.glide.own) {
      this.glide.back = true;
      this.glide.to = null;
    }
    this.arrange();
  }

  public set(seat: number, tile: number, out: boolean, stuck: boolean): void {
    const view = this.pawns[seat];
    if (view !== undefined && view.pawn >= 0) {
      view.tile = tile;
      if (view.out && !out) {
        this.show(view, this.rest(view));
      }
      view.out = out;
      this.hold(seat, stuck);
    }
  }

  private slot(seat: number): { at: Vector3; scale: number } {
    const { tile } = this.pawns[seat];
    const waiting = this.line !== null;
    const here = this.pawns.flatMap((view, index) =>
      !view.out && (waiting ? this.only?.includes(index) !== false : view.tile === tile) ? [index] : []);
    const [count, index] = [Math.max(1, here.length), Math.max(0, here.indexOf(seat))];
    const slot = this.line === null ? pawnSlot(tile, count, index) : this.lined(count, index, this.line);
    return { at: new Vector3(slot.x, TILE_TOP, slot.z), scale: slot.scale };
  }

  /** Before the start everybody stands in a line, facing a camera turned this
   *  far; null: on their tiles again. `only`: the others are out of the picture. */
  public lineUp(turn: number | null, lined = lineSlot, only: readonly number[] | null = null): void {
    if (this.line !== turn || this.lined !== lined || this.only !== only) {
      this.line = turn;
      this.lined = lined;
      this.only = only;
      this.arrange();
    }
  }

  /** The figure at `seat` springs up and turns to the front. */
  public enter(seat: number): (t: number) => void {
    const { body } = this.pawns[seat];
    const [look] = body.children;
    return (t) => {
      // The next one may stand there by now.
      if (body.children[0] === look) {
        body.scale.setScalar(lerp(0.7, 1, pop(t)));
        body.rotation.y = (this.line ?? 0) - (1 - easeOut(t)) * 1.3;
      }
    };
  }

  /** Everybody to their own place on their tile, at once, facing the players. */
  public arrange(): void {
    this.pawns.forEach((view, seat) => {
      // Whoever went bankrupt may still fly about, and is seen for as long as it does.
      view.group.visible = this.seen(view) && this.only?.includes(seat) !== false;
      if (this.glide?.view === view) {
        // It comes home by itself.
        return;
      }
      const { at, scale } = this.slot(seat);
      view.group.position.copy(at);
      view.group.scale.setScalar(scale);
      view.body.position.y = this.ground(view.tile);
      view.body.rotation.set(0, this.line ?? 0, 0);
      view.body.scale.set(1, 1, 1);
    });
    this.placeRing();
  }

  private placeRing(): void {
    const view = this.pawns[this.mover];
    // Nobody has the turn before the start.
    this.ring.visible = view !== undefined && !view.out && this.line === null;
    if (view !== undefined) {
      // The turn of a free flier begins on its tile, wherever it is on its way home.
      const flies = this.glide?.view === view;
      const at = flies ? this.slot(this.mover).at : view.group.position;
      this.ring.position.set(at.x, TILE_TOP + (flies ? this.ground(view.tile) : view.body.position.y), at.z);
      this.ring.scale.setScalar(view.group.scale.x);
    }
  }

  /** Walks over every tile between, or flies over them where the figure has wings
   *  and the way is long; `step(t)` drives the whole of it, in `time` milliseconds. */
  public walk(seat: number, from: number, tile: number): { steps: number; time: number; flies: boolean; step: (t: number) => void } {
    const view = this.pawns[seat];
    const steps = (tile - from + TILE_COUNT) % TILE_COUNT;
    if (view === undefined || steps === 0) {
      return { steps: 0, time: 0, flies: false, step: () => undefined };
    }
    // Still figures only change pose: a flight would be three of them in a row.
    const wings = this.still || steps <= ON_FOOT ? undefined : view.figure?.wings;
    const time = wings === undefined ? walkTime(steps) : flyTime(steps, wings);
    this.settle(view);
    view.tile = tile;
    const last = this.slot(seat);
    const start = view.group.position.clone();
    const between = Array.from({ length: steps - 1 }, (_, i) => (from + 1 + i) % TILE_COUNT);
    const at = ({ x, z }: { x: number; z: number }): Vector3 => new Vector3(x, TILE_TOP, z);
    const go = view.figure !== null
      ? this.stroll(view, route(from, tile, start, last.at).map(at), [from, from, ...between, tile, tile].map(this.ground), last.scale, time, wings)
      // Short hops on a long way: they hurry instead of bouncing wildly.
      : this.hops(view, [start, ...between.map((id) => at(passing(id))), last.at], clamp(2.4 / steps, 0.1, 0.34), last.scale);
    return { steps, time, flies: wings !== undefined, step: this.together(go, seat) };
  }

  /** Those who stay close ranks or make room while `go` moves somebody. */
  private together(go: (t: number) => void, seat: number): (t: number) => void {
    const others = this.pawns.flatMap((view, index) => {
      const to = this.slot(index);
      const { position, scale } = view.group;
      return index === seat || view.out || this.glide?.view === view || position.distanceTo(to.at) < 0.01
        ? []
        : [{ view, to, from: position.clone(), size: scale.x }];
    });
    return (t) => {
      const part = easeInOut(clamp(t * 2, 0, 1));
      for (const { view, to, from, size } of others) {
        view.group.position.lerpVectors(from, to.at, part);
        view.group.scale.setScalar(lerp(size, to.scale, part));
      }
      go(t);
    };
  }

  /** The clips of a flight, one after the other: says how far along the way it is
   *  at `t`, and how much in the air, both from 0 to 1. */
  private aloft(view: PawnView, wings: Wings, time: number): (t: number) => { along: number; air: number } {
    const seconds = time / 1000;
    const [up, down] = [wings.takeoff / UP_RATE / seconds, wings.land / DOWN_RATE / seconds];
    const between = (1 - up - down) * seconds;
    // Whole beats: the landing takes over where the wings are as a beat begins.
    const beats = Math.max(1, Math.round((between * BEAT_RATE) / wings.beat));
    const [off, on] = [up * LEAVES, 1 - down * (1 - LANDS)];
    this.show(view, "takeoff");
    view.rate = UP_RATE;
    return (t) => {
      if (view.clip === "takeoff" && t >= up) {
        this.show(view, "fly");
        view.rate = (beats * wings.beat) / between;
      } else if (view.clip === "fly" && t >= 1 - down) {
        this.show(view, "land");
        view.rate = DOWN_RATE;
      }
      const part = clamp((t - off) / (on - off), 0, 1);
      return { along: easeInOut(part), air: easeInOut(clamp(part * 4, 0, 1)) * easeInOut(clamp((1 - part) * 4, 0, 1)) };
    };
  }

  /** On foot, at an even pace, turning into every corner, or with `wings` by air
   *  along the same way, round the corners and leaning into them; `grounds` is
   *  how high the way lies at each stop, `time` how long it takes in milliseconds. */
  private stroll(view: PawnView, stops: Vector3[], grounds: number[], scale: number, time: number, wings?: Wings): (t: number) => void {
    const ends = [0];
    for (let i = 1; i < stops.length; i += 1) {
      ends.push(ends[i - 1] + stops[i].distanceTo(stops[i - 1]));
    }
    const length = ends[ends.length - 1];
    const headings = stops.slice(1).map((to, i) => Math.atan2(to.x - stops[i].x, to.z - stops[i].z));
    const air = wings === undefined ? null : this.aloft(view, wings, time);
    if (air === null) {
      this.show(view, "walk");
      view.rate = WALK_RATE;
    }
    let heading = view.body.rotation.y;
    const size = view.group.scale.x;
    let before = 0;
    let lean = 0;
    /** The place this far along the way, corners and all. */
    const place = (far: number): Vector3 => {
      let leg = 0;
      while (leg < headings.length - 1 && far > ends[leg + 1]) {
        leg += 1;
      }
      return new Vector3().lerpVectors(stops[leg], stops[leg + 1], clamp((far - ends[leg]) / Math.max(0.001, ends[leg + 1] - ends[leg]), 0, 1));
    };
    return (t) => {
      if (t === 1) {
        view.figure?.lean?.(0);
        this.show(view, this.rest(view));
        this.arrange();
        return;
      }
      const flown = air?.(t);
      // Sets off and stops softly, even in between.
      const along = length * (flown?.along ?? (t < 0.1 ? t * t * 5 : t > 0.9 ? 0.9 - (1 - t) ** 2 * 5 + 0.05 : t - 0.05) / 0.9);
      let leg = 0;
      while (leg < headings.length - 1 && along > ends[leg + 1]) {
        leg += 1;
      }
      const part = clamp((along - ends[leg]) / Math.max(0.001, ends[leg + 1] - ends[leg]), 0, 1);
      view.group.position.lerpVectors(stops[leg], stops[leg + 1], part);
      view.body.position.y = lerp(grounds[leg], grounds[leg + 1], part);
      const underway = clamp(Math.min(along, length - along) * 2.5, 0, 1);
      view.group.scale.setScalar(lerp(t < 0.5 ? size : scale, WALKING, underway));
      let aim = headings[leg];
      if (flown !== undefined) {
        // The middle of the stretch around it: that cuts a corner round. It faces the way that stretch runs.
        const reach = Math.min(ROUND, along, length - along);
        view.group.position.set(0, 0, 0);
        for (let i = -4; i <= 4; i += 1) {
          view.group.position.addScaledVector(place(along + (reach * i) / 4), 1 / 9);
        }
        const [from, to] = [place(along - Math.max(reach, 0.02)), place(along + Math.max(reach, 0.02))];
        aim = Math.atan2(to.x - from.x, to.z - from.z);
      }
      const old = heading;
      heading = turned(heading, t > 0.93 ? 0 : aim, clamp((t - before) * time * 0.012, 0, 1));
      if (flown !== undefined) {
        // Into the turn, softly, and only once it is off the ground.
        const seconds = Math.max(0.001, ((t - before) * time) / 1000);
        const wanted = clamp((-BANK * (heading - old)) / seconds, -LEAN, LEAN) * flown.air;
        lean = lerp(lean, wanted, clamp(seconds * 8, 0, 1));
        view.figure?.lean?.(lean);
      }
      before = t;
      view.body.rotation.set(0, heading, 0);
      this.placeRing();
    };
  }

  /** The figure at `seat` takes off and flies where `chase` sends it, its stand
   *  keeping its tile, or comes home and lands: the other of what it does now,
   *  unless `on` says which. Only one with wings that stands idle, one at a time;
   *  one that went bankrupt may too, and is gone again once it is down.
   *  `own`: this screen steers it, and `tell` hears of it. */
  public soar(seat: number, on = !this.soaring, own = true): void {
    const { glide } = this;
    if (glide !== null) {
      // A landing is not turned round.
      if (glide.seat === seat && glide.own === own && glide.stage !== "down") {
        glide.back = !on;
        glide.to = null;
        if (own) {
          this.tell?.(on, null);
        }
      }
      return;
    }
    const view = this.pawns[seat];
    const wings = view?.figure?.wings;
    if (!on || view === undefined || wings === undefined || this.still || (!view.out && view.clip !== "idle")) {
      return;
    }
    view.group.visible = true;
    this.glide = {
      seat, view, wings, stage: "up", clock: 0, beats: 0, back: false, own, to: null, heading: view.body.rotation.y, speed: 0, lean: 0, air: 0,
    };
    this.show(view, "takeoff");
    view.rate = UP_RATE;
    if (own) {
      this.tell?.(true, null);
    }
  }

  /** Another screen flies the figure at `seat`: up and to `x`,`z` (none: it hangs
   *  where it is), or home and down. Nobody here steers it, and the one whose
   *  turn it is stays down. */
  public lead(seat: number, on: boolean, x?: number, z?: number): void {
    this.soar(seat, on && seat !== this.mover, false);
    const { glide } = this;
    if (glide === null || glide.own || glide.seat !== seat || glide.back || glide.stage === "down") {
      return;
    }
    glide.to = x === undefined || z === undefined
      ? null
      : new Vector3(clamp(x, -SOAR_X, SOAR_X), TILE_TOP, clamp(z, -SOAR_Z, SOAR_Z));
  }

  /** One flies freely and goes where this screen sends it. */
  public get soaring(): boolean {
    return this.glide !== null && this.glide.own && !this.glide.back && this.glide.stage !== "down";
  }

  /** Sends the free flier to where `ray` meets its height; null: it stays where it is. */
  public chase(ray: Ray | null): void {
    const { glide } = this;
    if (glide === null || !this.soaring) {
      return;
    }
    const reach = ray === null ? 0 : (TILE_TOP + SOAR_EYE - ray.origin.y) / ray.direction.y;
    glide.to = ray === null || !(reach > 0) ? null : ray.at(reach, new Vector3());
    glide.to?.set(clamp(glide.to.x, -SOAR_X, SOAR_X), TILE_TOP, clamp(glide.to.z, -SOAR_Z, SOAR_Z));
    this.tell?.(true, glide.to);
  }

  /** Ends a free flight at once, for the game itself moves that figure now;
   *  `home`: and puts it on its tile. */
  private settle(view: PawnView, home = false): void {
    if (this.glide?.view !== view) {
      return;
    }
    const { own, back } = this.glide;
    this.glide = null;
    view.figure?.lean?.(0);
    view.figure?.leave?.(null);
    // Cut short before it was called home: the other screens have not heard.
    if (own && !back) {
      this.tell?.(false, null);
    }
    if (home) {
      this.arrange();
    }
  }

  /** Moves the free flier on: towards where it is sent, slower the nearer it is,
   *  facing the way it goes and leaning into its turns; home, down and onto its
   *  stand when it is called back. */
  private glideOn(seconds: number): void {
    const { glide } = this;
    if (glide === null) {
      return;
    }
    const { view, wings } = glide;
    const home = this.slot(glide.seat);
    const ground = this.ground(view.tile);
    const at = view.group.position;
    glide.clock += seconds;
    let [far, turn, high] = [0, 0, 0];
    if (glide.stage === "down") {
      const part = clamp(glide.clock / (wings.land / DOWN_RATE), 0, 1);
      if (part === 1) {
        this.settle(view);
        this.show(view, this.rest(view));
        this.arrange();
        return;
      }
      at.lerp(home.at, clamp(seconds * 10, 0, 1));
      // To the front once the feet are down.
      glide.heading = turned(glide.heading, this.line ?? 0, part < LANDS ? 0 : clamp(seconds * 6, 0, 1));
    } else {
      if (glide.stage === "up" && glide.clock >= wings.takeoff / UP_RATE) {
        glide.stage = "air";
        this.show(view, "fly");
      }
      const off = glide.stage === "air" || glide.clock >= (wings.takeoff / UP_RATE) * LEAVES;
      const to = glide.back ? home.at : glide.to;
      let ahead = 0;
      if (off && to !== null) {
        const [x, z] = [to.x - at.x, to.z - at.z];
        far = Math.hypot(x, z);
        // Close by it drifts the last of the way as it hangs there: coming about
        // for every step would throw it from side to side.
        const near = clamp(1 - far / SOAR_NEAR, 0, 1);
        const old = glide.heading;
        glide.heading = turned(old, Math.atan2(x, z), clamp(seconds * SOAR_TURN * (1 - near) ** 2, 0, 1));
        turn = (glide.heading - old) / Math.max(0.001, seconds);
        // It comes about before it gets on: what lies behind it is not flown away from.
        ahead = Math.max(0.3, Math.cos(Math.atan2(x, z) - glide.heading)) * (1 - near);
        const drift = near * clamp(seconds * 3, 0, 1);
        at.x += x * drift;
        at.z += z * drift;
      }
      // It brakes harder than it gets going, or it would shoot past.
      const wanted = Math.min(SOAR_SPEED, far * 3) * ahead;
      glide.speed = lerp(glide.speed, wanted, clamp(seconds * (wanted < glide.speed ? 12 : 4), 0, 1));
      at.x += Math.sin(glide.heading) * glide.speed * seconds;
      at.z += Math.cos(glide.heading) * glide.speed * seconds;
      high = !off ? 0 : glide.back ? clamp(far / 2, 0, 1) : 1;
      if (glide.stage === "air") {
        view.rate = lerp(1.1, BEAT_RATE, glide.speed / SOAR_SPEED);
        const before = Math.floor(glide.beats);
        glide.beats += (seconds * view.rate) / wings.beat;
        // The landing takes over where the wings are as a beat begins.
        if (glide.back && far < 0.1 && glide.air < 0.25 && Math.floor(glide.beats) > before) {
          glide.stage = "down";
          glide.clock = 0;
          this.show(view, "land");
          view.rate = DOWN_RATE;
        }
      }
    }
    glide.air = lerp(glide.air, high, clamp(seconds * (glide.stage === "down" ? 6 : 3), 0, 1));
    glide.lean = lerp(glide.lean, clamp(-SOAR_BANK * turn, -SOAR_LEAN, SOAR_LEAN) * glide.air, clamp(seconds * 8, 0, 1));
    view.group.scale.setScalar(home.scale);
    view.body.position.y = ground + SOAR_HEIGHT * glide.air;
    view.body.rotation.set(0, glide.heading, 0);
    view.figure?.lean?.(glide.lean);
    // Out of the game it holds no tile: its stand flies with it.
    view.figure?.leave?.(view.out ? null : home.at.clone().setY(TILE_TOP + ground));
  }

  /** Straight there, in one high arc. */
  public leap(seat: number, tile: number): (t: number) => void {
    const view = this.pawns[seat];
    if (view === undefined) {
      return () => undefined;
    }
    this.settle(view);
    view.tile = tile;
    const last = this.slot(seat);
    if (view.figure !== null) {
      this.show(view, "fly");
    }
    return this.together(this.hops(view, [view.group.position.clone(), last.at], 1.3, last.scale), seat);
  }

  private hops(view: PawnView, stops: Vector3[], height: number, scale: number): (t: number) => void {
    const headings = stops.slice(1).map((to, i) => Math.atan2(to.x - stops[i].x, to.z - stops[i].z));
    const { group, body } = view;
    return (t) => {
      if (t === 1) {
        if (view.clip === "fly") {
          this.show(view, this.rest(view));
        }
        this.arrange();
        return;
      }
      const along = t * headings.length;
      const leg = Math.floor(along);
      const part = along - leg;
      group.position.lerpVectors(stops[leg], stops[leg + 1], easeInOut(part));
      group.position.y = TILE_TOP + 4 * part * (1 - part) * height;
      group.scale.setScalar(scale);
      const before = leg === 0 ? 0 : headings[leg - 1];
      let heading = turned(before, headings[leg], easeInOut(clamp(part * 2.4, 0, 1)));
      if (leg === headings.length - 1) {
        heading = turned(heading, 0, easeInOut(clamp(part * 2.4 - 1.4, 0, 1)));
      }
      // The waddle: over to one foot and then the other, squashed on landing.
      // An animated figure has its own way to fly.
      const air = view.figure === null ? Math.sin(part * Math.PI) : 0;
      body.rotation.set(0, heading, air * (leg % 2 === 0 ? 0.2 : -0.2), "YXZ");
      if (view.figure === null) {
        body.scale.set(1.07 - air * 0.12, 0.9 + air * 0.16, 1.07 - air * 0.12);
      }
      this.placeRing();
    };
  }

  public leave(seat: number): (t: number) => void {
    const view = this.pawns[seat];
    if (view === undefined) {
      return () => undefined;
    }
    this.settle(view);
    const { x } = view.group.scale;
    return (t) => {
      view.group.scale.setScalar(Math.max(0.001, x * (1 - easeInOut(t))));
      view.body.rotation.y = view.figure === null ? easeInOut(t) * Math.PI * 2 : 0;
      if (t === 1) {
        view.out = true;
        this.arrange();
      }
    };
  }

  /** Whoever is on turn shifts from foot to foot while the table waits. */
  public breathe(seconds: number): void {
    const view = this.pawns[this.mover];
    if (this.ring.visible && view !== undefined) {
      view.body.rotation.z = view.figure === null ? Math.sin(seconds * 2.4) * 0.05 : 0;
      this.ring.scale.setScalar(view.group.scale.x * (1.03 + 0.05 * Math.sin(seconds * 2.6)));
    }
  }
}

/** How long a walk over that many tiles takes, in milliseconds. */
export const walkTime = (steps: number): number => clamp(380 + steps * 270, 700, 3000);

/** In the open water south of the gulf of Antalya. */
const TRAY = new Vector3(-0.75, 0.03, 2.72);

/** The first die goes at this pace and is down at FALL; the other one follows. */
const PACE = 1.1;
const FALL = 0.42;
/** The part of a throw after which the first die touches the table. */
export const DICE_LAND = FALL / PACE;

export class DiceView {
  public readonly group = new Group();
  private readonly dice: Mesh[];
  /** Their own, so that they can light up. */
  private readonly ivory = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
  private shown = "";

  public constructor(shared: Shared) {
    const tray = new Mesh(
      new Kit()
        .lathe([[0.68, 0], [0.67, 0.06], [0.63, 0.085], [0.58, 0.075], [0.56, 0.03]], "#a9683a")
        .cylinder(0.575, 0.575, 0.035, PALETTE.frame, {}, 40)
        .build(),
      shared.paint,
    );
    tray.position.copy(TRAY).setY(0.02);
    tray.receiveShadow = true;
    const cube = die();
    this.dice = [0, 1].map(() => {
      const mesh = new Mesh(cube, this.ivory);
      mesh.castShadow = true;
      return mesh;
    });
    this.group.add(tray, ...this.dice);
    this.show([]);
  }

  public get center(): Vector3 {
    return TRAY;
  }

  private spot(index: number, count: number): Vector3 {
    const side = count === 1 ? 0 : index === 0 ? -0.25 : 0.25;
    return new Vector3(TRAY.x + side, 0.055 + DIE_SIZE / 2, TRAY.z + (count === 1 ? 0 : side * 0.18));
  }

  /** The dice at rest; before the first roll they show a five and a two. */
  public show(values: number[]): void {
    const shown = values.length === 0 ? [5, 2] : values;
    // Thrown dice stay as they fell when the board that follows says the same.
    if (shown.join() === this.shown) {
      return;
    }
    this.shown = shown.join();
    this.dice.forEach((mesh, index) => {
      mesh.visible = index < shown.length;
      if (mesh.visible) {
        mesh.position.copy(this.spot(index, shown.length));
        mesh.quaternion.copy(dieUp(shown[index], index === 0 ? 0.22 : -0.16));
      }
    });
  }

  public throw(values: number[], seed: number): (t: number) => void {
    // The board only ever names the two dice of a roll. A single die stays until the next one.
    if (values.length === 2) {
      this.shown = values.join();
    }
    const rolls = this.dice.slice(0, values.length).map((mesh, index) => {
      const to = this.spot(index, values.length);
      return {
        mesh,
        to,
        from: new Vector3(to.x - 1.7 - index * 0.35, 0, to.z + 0.35 - index * 0.3),
        up: dieUp(values[index], (steady(seed + index) - 0.5) * 0.7),
        axis: new Vector3(steady(seed + index + 7) - 0.3, 0.3 * steady(seed + index + 13), -1).normalize(),
      };
    });
    this.dice.forEach((mesh, index) => {
      mesh.visible = index < values.length;
    });
    const spin = new Quaternion();
    return (t) => {
      rolls.forEach(({ mesh, from, to, up, axis }, index) => {
        const own = clamp(t * PACE - index * 0.1, 0, 1);
        const forward = easeOut(own);
        mesh.position.lerpVectors(from, to, forward);
        const height = own < FALL
          ? 1.5 * (1 - (own / FALL) ** 2)
          : own < 0.74
            ? 0.4 * (1 - ((own - 0.58) / 0.16) ** 2)
            : 0.09 * Math.max(0, 1 - ((own - 0.83) / 0.09) ** 2);
        mesh.position.y = to.y + height;
        mesh.quaternion.copy(up).premultiply(spin.setFromAxisAngle(axis, (1 - forward) * 13));
      });
    };
  }

  /** 0: plain ivory, 1: glowing in `color`. */
  public glow(color: string, much: number): void {
    this.ivory.color.set("#ffffff").lerp(new Color(color), much);
    this.ivory.emissive.set(color);
    this.ivory.emissiveIntensity = much * 0.12;
  }

  /** Both jump up from where they lie, whirl `turns` times and land together. */
  public hop(height: number, turns: number): (t: number) => void {
    const home = this.dice.map((mesh) => ({ mesh, y: mesh.position.y, turn: mesh.quaternion.clone() }));
    const up = new Vector3(0, 1, 0);
    const spin = new Quaternion();
    return (t) => {
      const air = clamp(t / 0.86, 0, 1);
      // Pressed flat before the jump and again on landing.
      const press = t === 1 ? 0 : Math.max(0, 1 - Math.abs(t - 0.9) / 0.1) * 0.16;
      for (const { mesh, y, turn } of home) {
        mesh.position.y = y + 4 * air * (1 - air) * height - (press * DIE_SIZE) / 2;
        mesh.quaternion.copy(turn).premultiply(spin.setFromAxisAngle(up, easeInOut(air) * turns * Math.PI * 2));
        mesh.scale.setScalar(1 + 1.6 * air * (1 - air) - press * 0.5);
      }
    };
  }
}

const DECK_AT: Record<TurkiyeDeck, Vector3> = {
  sans: new Vector3(2.5, 0.02, 2.6),
  fon: new Vector3(4.1, 0.02, 2.6),
};
const CARD_W = 1.12;
const CARD_D = 1.48;
export const CARD_SIZE = { w: CARD_W, d: CARD_D };
const STACK = 0.17;

interface DeckView {
  group: Group;
  /** The card that flies; it lies hidden inside the stack in between. */
  card: Group;
  halo: Mesh;
}

export class DecksView {
  public readonly group = new Group();
  private readonly decks: Record<TurkiyeDeck, DeckView>;
  private invited: TurkiyeDeck | null = null;

  public constructor(shared: Shared) {
    const stack = new Kit();
    for (let i = 0; i < 4; i += 1) {
      stack.add(
        new RoundedBoxGeometry(CARD_W, STACK / 4 - 0.004, CARD_D, 1, 0.015),
        i % 2 === 0 ? "#fffdf6" : "#e9dfca",
        { y: (i + 0.5) * (STACK / 4) },
      );
    }
    const solid = stack.build();
    const sheet = new Kit().add(new RoundedBoxGeometry(CARD_W, 0.012, CARD_D, 1, 0.006), "#fffdf6").build();
    const face = new PlaneGeometry(CARD_W - 0.03, CARD_D - 0.03).rotateX(-Math.PI / 2);
    const halo = new Kit()
      .box(CARD_W + 0.22, 0.03, CARD_D + 0.22, PALETTE.gold)
      .build();
    const glow = new MeshBasicMaterial({ color: PALETTE.gold, toneMapped: false });
    const make = (deck: TurkiyeDeck): DeckView => {
      const map = canvasTexture(drawDeck(deck), shared.anisotropy);
      const print = new MeshStandardMaterial({ map, roughness: 0.6, transparent: true });
      const pile = new Mesh(solid, shared.paint);
      pile.castShadow = true;
      pile.receiveShadow = true;
      const top = new Mesh(face, print);
      top.position.y = STACK + 0.002;
      top.receiveShadow = true;
      const card = new Group();
      const paper = new Mesh(sheet, shared.paint);
      paper.castShadow = true;
      const front = new Mesh(face, print);
      front.position.y = 0.009;
      card.add(paper, front);
      card.visible = false;
      const light = new Mesh(halo, glow);
      light.visible = false;
      const group = new Group();
      group.position.copy(DECK_AT[deck]);
      group.add(light, pile, top);
      this.group.add(group, card);
      return { group, card, halo: light };
    };
    this.decks = { sans: make("sans"), fon: make("fon") };
  }

  public at(deck: TurkiyeDeck): Vector3 {
    return DECK_AT[deck];
  }

  /** Where the deck lies that waits for a click. */
  public get waiting(): Vector3 | null {
    return this.invited === null ? null : DECK_AT[this.invited];
  }

  public invite(deck: TurkiyeDeck | null): void {
    this.invited = deck;
    for (const id of ["sans", "fon"] as const) {
      this.decks[id].halo.visible = id === deck;
      this.decks[id].group.position.y = DECK_AT[id].y + (id === deck ? 0.12 : 0);
    }
  }

  public breathe(seconds: number): void {
    if (this.invited !== null) {
      this.decks[this.invited].group.position.y = 0.16 + 0.05 * Math.sin(seconds * 3.2);
    }
  }

  /** The top card rises, turns over once and stops right before the camera. */
  public lift(deck: TurkiyeDeck, eye: { position: Vector3; quaternion: Quaternion }): (t: number) => void {
    const { card } = this.decks[deck];
    const from = DECK_AT[deck].clone().setY(STACK + 0.04);
    const ahead = new Vector3(0, 0, -1).applyQuaternion(eye.quaternion);
    const to = eye.position.clone().addScaledVector(ahead, 7.8);
    const flat = new Quaternion();
    // The card's face looks up (+y); facing the camera means +y towards it.
    const facing = eye.quaternion.clone().multiply(
      new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2),
    );
    const turn = new Quaternion();
    const axis = new Vector3(0, 0, 1);
    return (t) => {
      card.visible = t < 1;
      const along = easeInOut(t);
      card.position.lerpVectors(from, to, along);
      card.position.y += Math.sin(along * Math.PI) * 0.5;
      card.quaternion.slerpQuaternions(flat, facing, along)
        .multiply(turn.setFromAxisAngle(axis, Math.PI * 2 * easeInOut(t)));
      // Leaves by shrinking just before the HTML card opens in its place.
      card.scale.setScalar(t > 0.86 ? lerp(1, 0.4, (t - 0.86) / 0.14) : 1);
    };
  }
}

const COINS = 7;

export class CoinsView {
  public readonly mesh: InstancedMesh<BufferGeometry>;
  private readonly matrix = new Matrix4();

  public constructor(shared: Shared) {
    this.mesh = new InstancedMesh(coin(), shared.paint, COINS);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  public fly(from: Vector3, to: Vector3): (t: number) => void {
    const at = new Vector3();
    const turn = new Quaternion();
    const size = new Vector3();
    const axis = new Vector3(1, 0, 0.4).normalize();
    const start = from.clone();
    const end = to.clone();
    const arc = clamp(start.distanceTo(end) * 0.22, 0.5, 1.6);
    return (t) => {
      this.mesh.visible = t > 0 && t < 1;
      for (let i = 0; i < COINS; i += 1) {
        const own = clamp(t * 1.5 - (i / COINS) * 0.5, 0, 1);
        const along = easeInOut(own);
        at.lerpVectors(start, end, along);
        at.y += 0.35 + 4 * own * (1 - own) * arc;
        at.x += (steady(i) - 0.5) * 0.3 * (1 - along);
        turn.setFromAxisAngle(axis, own * 9 + i);
        size.setScalar(own <= 0 || own >= 1 ? 0.001 : 1.2);
        this.mesh.setMatrixAt(i, this.matrix.compose(at, turn, size));
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    };
  }
}

const CONFETTI = 70;

export class ConfettiView {
  public readonly mesh: InstancedMesh;
  private readonly matrix = new Matrix4();

  public constructor(colors: string[]) {
    this.mesh = new InstancedMesh(
      new PlaneGeometry(0.1, 0.16),
      new MeshBasicMaterial({ side: DoubleSide, toneMapped: false }),
      CONFETTI,
    );
    for (let i = 0; i < CONFETTI; i += 1) {
      this.mesh.setColorAt(i, new Color(colors[i % colors.length]));
    }
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  public rain(over: Vector3): (t: number) => void {
    const at = new Vector3();
    const turn = new Quaternion();
    const size = new Vector3();
    const axis = new Vector3();
    const center = over.clone();
    return (t) => {
      this.mesh.visible = t < 1;
      for (let i = 0; i < CONFETTI; i += 1) {
        const own = clamp(t * 1.3 - steady(i + 90) * 0.3, 0, 1);
        const angle = steady(i) * Math.PI * 2;
        const reach = (0.4 + steady(i + 30) * 1.5) * easeOut(own);
        at.set(
          center.x + Math.cos(angle) * reach,
          center.y + 0.4 + 6.4 * own * (1 - own) * (0.7 + 0.5 * steady(i + 60)),
          center.z + Math.sin(angle) * reach,
        );
        axis.set(steady(i + 3) - 0.5, 1, steady(i + 5) - 0.5).normalize();
        turn.setFromAxisAngle(axis, own * 11 + i);
        size.setScalar(own <= 0 || own >= 1 ? 0.001 : 1);
        this.mesh.setMatrixAt(i, this.matrix.compose(at, turn, size));
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    };
  }
}
