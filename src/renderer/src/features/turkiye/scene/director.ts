// Turns one event of the server into one short piece of animation.
import { type Mesh, type Scene, Vector3 } from "three";
import type { TurkiyeEvent, TurkiyeEventKind, TurkiyeTile } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import type { TurkiyeCue } from "../contract";
import type { BoardView } from "./board";
import type { CameraRig } from "./camera";
import { DOUBLE_HOLD, DOUBLE_MS, type DoublesView } from "./doubles";
import type { FigureClip } from "./figures/types";
import { LABEL_SCALE, ScreenLabel, type Viewport, amountTag } from "./labels";
import { TILE_TOP } from "./layout";
import { clamp, easeOut, pop, type Timeline } from "./motion";
import { type CoinsView, type ConfettiView, DICE_LAND, type DecksView, type DiceView, type PawnsView } from "./pieces";

export interface World {
  scene: Scene;
  timeline: Timeline;
  rig: CameraRig;
  view: Viewport;
  board: BoardView;
  pawns: PawnsView;
  dice: DiceView;
  doubles: DoublesView;
  decks: DecksView;
  coins: CoinsView;
  confetti: ConfettiView;
  reducedMotion: boolean;
  sound: (cue: TurkiyeCue, seat: number) => void;
}

const wait = (): void => undefined;
/** The view gets to a figure before that sets off, in milliseconds. */
const MEET_MS = 420;
const SHOWER = { wait: 1400, ms: 2600 };

/** What is heard as soon as the event begins; the rest waits for its moment in `act`. */
const CUES: Partial<Record<TurkiyeEventKind, TurkiyeCue>> = {
  turn: "turn", start: "start", buy: "buy", gain: "gain", pay: "pay", rent: "pay", help: "pay", pot: "pot",
  build: "build", sell: "sell", mortgage: "lock", redeem: "lock", card: "card", stuck: "stuck", free: "free",
  auctionStart: "auction", bid: "bid", tradeOpen: "trade-open", trade: "trade", debt: "debt", bankrupt: "bankrupt", over: "win",
};
const STEP_NOTES = 6;
/** More notes than this in one walk would rattle. */
const MOST_STEPS = 20;

export class Director {
  private latest = 0;
  private skipped = 0;
  private homeward = 0;
  /** Thrown in a row in this turn. */
  private doubles = 0;

  public constructor(private readonly world: World) {}

  /** `instantly` applies the event without showing it. */
  public async play(event: TurkiyeEvent, instantly: boolean): Promise<void> {
    this.latest += 1;
    const run = this.latest;
    if (instantly) {
      this.skipped = run;
    }
    await this.act(event, run);
  }

  public skip(): void {
    this.skipped = this.latest;
    this.world.timeline.finish();
    this.goHome();
  }

  /** Confetti for whoever stands here now, once that of the last event has come down. */
  public shower({ x, z }: { x: number; z: number }): void {
    const { confetti, reducedMotion, timeline } = this.world;
    if (reducedMotion) {
      return;
    }
    const rain = confetti.rain(new Vector3(x, TILE_TOP, z));
    void timeline.run(SHOWER.wait + SHOWER.ms, (t) => {
      const ms = t * (SHOWER.wait + SHOWER.ms) - SHOWER.wait;
      if (ms > 0) {
        rain(ms / SHOWER.ms);
      }
    });
  }

  public dispose(): void {
    window.clearTimeout(this.homeward);
    this.skip();
  }

  /** The board says how many doubles this turn has seen so far. */
  public recount(doubles: number): void {
    this.doubles = doubles;
  }

  public setTile(id: number, state: TurkiyeTile): Mesh[] {
    return this.world.board.set(id, state);
  }

  /** A skipped run jumps to its end; so does a cut for reduced motion, after
   *  which the result stays a moment so that it can be seen. */
  private async run(run: number, ms: number, step: (t: number) => void, fades = false): Promise<void> {
    if (run <= this.skipped) {
      step(1);
      return;
    }
    if (this.world.reducedMotion && !fades) {
      step(1);
      await this.world.timeline.run(Math.min(ms, 220), wait);
      return;
    }
    await this.world.timeline.run(ms, step);
  }

  private watch(at: Vector3): void {
    window.clearTimeout(this.homeward);
    this.world.rig.follow(at);
  }

  private goHome(): void {
    window.clearTimeout(this.homeward);
    this.world.rig.release();
  }

  private goHomeSoon(): void {
    window.clearTimeout(this.homeward);
    // The next event often follows at once; do not swing back and forth for it.
    this.homeward = window.setTimeout(() => this.goHome(), 420);
  }

  private async act(event: TurkiyeEvent, run: number): Promise<void> {
    const { pawns, dice, decks, rig, confetti } = this.world;
    const { seat, other, tile, amount } = event;
    const cue = CUES[event.kind];
    if (cue !== undefined) {
      this.hear(run, cue, seat);
    }
    switch (event.kind) {
      case "turn":
        this.doubles = 0;
        pawns.setMover(seat);
        this.react(run, seat, "wave");
        return;
      case "roll":
      case "die": {
        const values = event.dice ?? [];
        const double = values.length === 2 && values[0] === values[1];
        if (event.kind === "roll") {
          this.doubles = double ? this.doubles + 1 : 0;
        }
        const row = this.doubles;
        if (values.length > 0) {
          pawns.setMover(seat);
          this.showBeside(dice.center);
          if (pawns.animated) {
            // The dice show up when the hand lets go of them.
            this.react(run, seat, "throw");
            await this.run(run, 330, wait);
          }
          const fall = dice.throw(values, event.id);
          let landed = false;
          await this.run(run, 900, (t) => {
            fall(t);
            if (!landed && t >= DICE_LAND) {
              landed = true;
              this.hear(run, values.length === 1 ? "die" : "dice", seat);
            }
          });
          if (double) {
            await this.celebrate(run, seat, row);
          } else {
            await this.run(run, 160, wait);
            this.goHomeSoon();
          }
        }
        return;
      }
      case "move": {
        pawns.setMover(seat);
        if (event.from !== tile) {
          await this.meet(run, seat);
        }
        const walk = pawns.walk(seat, event.from, tile);
        if (walk.steps > 0) {
          await this.run(run, pawns.animated ? walk.time : clamp(260 + walk.steps * 175, 600, 2200), this.audible(run, seat, walk));
          this.goHomeSoon();
        }
        return;
      }
      case "jump":
        await this.meet(run, seat);
        await this.run(run, 800, pawns.leap(seat, tile));
        this.goHomeSoon();
        return;
      case "buy":
      case "auctionEnd":
        if (seat >= 0 && tile >= 0) {
          if (event.kind === "auctionEnd") {
            this.hear(run, "sold", seat);
          }
          this.say(run, seat, -amount);
          this.react(run, seat, "cheer");
          await this.change(run, [[tile, { owner: seat }]]);
        }
        return;
      case "build":
      case "sell": {
        const { level } = this.world.board.state(tile);
        const next = clamp(level + (event.kind === "build" ? (event.count ?? 1) : -1), 0, 5);
        this.say(run, seat, event.kind === "build" ? -amount : amount);
        await this.change(run, [[tile, { level: next }]]);
        return;
      }
      case "mortgage":
      case "redeem":
        this.say(run, seat, event.kind === "redeem" ? -amount : amount);
        await this.change(run, [[tile, { mortgaged: event.kind === "mortgage" }]]);
        return;
      case "trade": {
        const { offer } = event;
        if (offer !== undefined) {
          this.react(run, offer.from, "cheer");
          this.react(run, offer.to, "cheer");
          await this.change(run, [
            ...offer.give.map((id): [number, Partial<TurkiyeTile>] => [id, { owner: offer.to }]),
            ...offer.want.map((id): [number, Partial<TurkiyeTile>] => [id, { owner: offer.from }]),
          ]);
        }
        return;
      }
      case "card": {
        const deck = TURKIYE_RULES.cards.find((card) => card.id === event.card)?.deck;
        if (deck !== undefined) {
          decks.invite(null);
          this.showBeside(decks.at(deck));
          await this.run(run, 600, decks.lift(deck, rig.camera));
          this.goHomeSoon();
        }
        return;
      }
      case "rent":
        this.react(run, seat, "sad");
        await this.transfer(run, seat, other, amount);
        return;
      case "collect":
        this.react(run, seat, "cheer");
        await this.transfer(run, other, seat, amount);
        this.hear(run, "gain", seat);
        return;
      case "pay":
        this.react(run, seat, "sad");
        await this.say(run, seat, -amount);
        return;
      case "stuck":
        pawns.hold(seat, true);
        return;
      case "free":
        pawns.hold(seat, false);
        if (amount > 0) {
          await this.say(run, seat, -amount);
        }
        return;
      case "gain":
      case "pot":
        this.react(run, seat, "cheer");
        await this.say(run, seat, amount);
        return;
      case "start":
        await this.say(run, seat, amount);
        return;
      case "bankrupt":
      case "left":
        if (pawns.animated) {
          this.react(run, seat, event.kind === "left" ? "wave" : "lose");
          await this.run(run, event.kind === "left" ? 1300 : 2100, wait);
        }
        if (other >= 0 && amount > 0) {
          await this.transfer(run, seat, other, amount);
        }
        await this.run(run, 500, pawns.leave(seat));
        return;
      case "over": {
        this.goHome();
        const winner = pawns.position(seat);
        pawns.act(seat, "win");
        if (winner !== null && !this.world.reducedMotion) {
          pawns.setMover(seat);
          void this.run(run, 2200, confetti.rain(winner));
          await this.run(run, 900, wait);
        }
        return;
      }
      default:
        return;
    }
  }

  /** The `row`th double in a row. The third is no luck: it leads to Trafik. */
  private async celebrate(run: number, seat: number, row: number): Promise<void> {
    const { dice, doubles, rig, view, reducedMotion } = this.world;
    const color = row >= 3 ? "#ff5a3a" : "#ffd23a";
    const light = doubles.show(row, reducedMotion, rig, view);
    void this.run(run, DOUBLE_MS, (t) => {
      light(t);
      const ms = t * DOUBLE_MS;
      dice.glow(color, t === 1 ? 0 : clamp(ms / 110, 0, 1) * clamp((DOUBLE_MS - ms) / 420, 0, 1));
    }, true);
    this.react(run, seat, row >= 3 ? "sad" : "cheer");
    if (row < 3) {
      this.hear(run, "double", seat);
    }
    if (row < 3 && !reducedMotion) {
      void this.run(run, row === 1 ? 560 : 680, dice.hop(row === 1 ? 0.75 : 1.05, row));
    }
    this.watch(dice.center);
    await this.run(run, DOUBLE_HOLD, wait, true);
    this.goHomeSoon();
  }

  private hear(run: number, cue: TurkiyeCue, seat: number): void {
    if (run > this.skipped) {
      this.world.sound(cue, seat);
    }
  }

  /** The walk with a note for every square, one step up the scale each. The figure
   *  never stops on its way, so the notes keep an even beat. One that flies takes
   *  no steps and is not heard. */
  private audible(run: number, seat: number, { steps, flies, step }: { steps: number; flies: boolean; step: (t: number) => void }): (t: number) => void {
    if (flies) {
      return step;
    }
    const every = Math.ceil(steps / MOST_STEPS);
    const notes = Math.ceil(steps / every);
    let heard = 0;
    return (t) => {
      step(t);
      const due = Math.min(notes, Math.floor((t / 0.95) * notes));
      if (due > heard) {
        this.hear(run, `step-${(due - 1) % STEP_NOTES}`, seat);
        heard = due;
      }
    };
  }

  /** What a figure feels about it; nobody waits for that. */
  private react(run: number, seat: number, clip: FigureClip): void {
    if (run > this.skipped) {
      this.world.pawns.act(seat, clip);
    }
  }

  /** The view that is locked to a player would miss this. */
  private showBeside(at: Vector3): void {
    if (this.world.rig.locked) {
      this.watch(at);
    }
  }

  /** The view goes to a figure first, and then along with it. */
  private async meet(run: number, seat: number): Promise<void> {
    const at = this.world.pawns.position(seat);
    if (at === null || run <= this.skipped) {
      return;
    }
    window.clearTimeout(this.homeward);
    if (this.world.rig.escort(at)) {
      await this.run(run, MEET_MS, wait);
    }
  }

  private async change(run: number, tiles: [number, Partial<TurkiyeTile>][]): Promise<void> {
    const parts = tiles.flatMap(([id, change]) =>
      this.setTile(id, { ...this.world.board.state(id), ...change }));
    await this.run(run, 380, (t) => {
      for (const part of parts) {
        part.scale.setScalar(Math.max(0.05, pop(t)));
      }
    });
  }

  private async transfer(run: number, from: number, to: number, amount: number): Promise<void> {
    const { pawns, coins } = this.world;
    const start = pawns.position(from);
    const end = pawns.position(to);
    void this.say(run, from, -amount);
    if (start === null || end === null) {
      return;
    }
    if (!this.world.reducedMotion) {
      await this.run(run, 520, coins.fly(start, end));
    }
    // The payer's label is on its way out: the next event need not wait for this.
    void this.say(run, to, amount);
  }

  /** "+₺200" over a pawn. The label outlives the promise by a little. */
  private async say(run: number, seat: number, amount: number): Promise<void> {
    const at = this.world.pawns.position(seat);
    if (at === null || amount === 0 || run <= this.skipped) {
      return;
    }
    const { rig, view, scene } = this.world;
    const label = new ScreenLabel();
    const text = `${amount > 0 ? "+" : "−"}₺${Math.abs(amount).toLocaleString("tr-TR")}`;
    label.paint(amountTag(text, amount > 0, clamp(view.height * 0.022, 17, 24)), LABEL_SCALE);
    label.sprite.renderOrder = 20;
    label.sprite.position.copy(at).setY(TILE_TOP + 1.05);
    scene.add(label.sprite);
    const rise = this.world.reducedMotion ? 0 : 26;
    const showing = this.run(run, 950, (t) => {
      label.place(rig.camera, view, 0, 16 + rise * easeOut(t));
      label.sprite.material.opacity = t < 0.12 ? t / 0.12 : clamp((1 - t) / 0.3, 0, 1);
      if (t === 1) {
        label.dispose();
      }
    }, true);
    void showing;
    await this.run(run, 420, wait);
  }
}
