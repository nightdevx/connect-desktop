// One camera with a resting view and, while something plays, a detour from it.
import { PerspectiveCamera, type Vector2, Vector3 } from "three";
import { BASE_D, BASE_W, TILE_TOP, lineSlot } from "./layout";
import { clamp } from "./motion";

export interface View {
  x: number;
  y: number;
  z: number;
  dist: number;
  /** Turn around the board and height above it, in radians. */
  az: number;
  el: number;
  /** Share of the canvas that a side panel covers; less than 0 on the left. */
  aside: number;
}

const KEYS = ["x", "y", "z", "dist", "az", "el", "aside"] as const;
const FOV = 19;
const OVERVIEW_EL = 0.94;
const TOP_EL = Math.PI / 2;
const MIN_EL = 0.42;
/** Low over the first corner, turned to the line of players who wait there. */
export const START_TURN = -0.6;
const START = { x: -6.15, y: 0.45, z: 4.05, az: START_TURN, el: 0.4 };
/** Board units that this line needs beside the panel. */
const LINE_W = 3;
/** Behind the start screen: the same corner from lower down, with the map behind. */
export const MENU_TURN = -0.62;
const MENU = { x: -6.3, y: 1.02, z: 3.95, az: MENU_TURN, el: 0.25 };
const MENU_W = 3.3;
/** How far that view swings to each side and up, in radians, and how fast. */
const SWAY = { az: 0.075, el: 0.014, pace: 0.2 };
/** One figure with some air, seen from its own height; `top` and `bottom` are
 *  CSS pixels it keeps clear of: the window's buttons and the row of faces. */
const PICK = { tall: 1.3, middle: TILE_TOP + 0.52, el: 0.2, top: 62, bottom: 14 };
/** Whoever won, beside the panel with the result: room for the dance on every
 *  side, and this much more for every team-mate. */
const WIN = { tall: 1.75, wide: 1.25, more: 0.44, middle: TILE_TOP + 0.56, el: 0.2 };
const MAX_AZ = 1.15;
const MIN_DIST = 5;
/** How far from the middle of the board the middle of the picture gets by hand:
 *  close to its edges, so that the board is never lost. */
const REACH = { x: 7, z: 4.8 };
const SMOOTH = 0.26;
/** The view that is locked to a player: how much of the board shows on each side
 *  of the figure, and the least and most by hand; how high it is seen from; and how
 *  softly the view goes from one player to the next. */
const HELD = { air: 2.7, least: 1.1, most: 7, el: 0.84, smooth: 0.4 };
/** The dice or a deck that comes into that picture needs less around it. */
const BESIDE = 0.95;
/** Without the lock, what shows on each side of a figure that walks. */
const ALONG = 3.6;
/** The view goes along behind a figure, never ahead of it: by this many seconds,
 *  which rounds the corners, and by no more than this many board units. */
const TRAIL = { time: 0.06, most: 0.5 };
/** CSS pixels the player bar and the usual dock take from the canvas. */
const BAR = 104;
const DOCK = 130;
/** The view buttons hang on the left edge beside the far half of the board, which
 *  leans in: this much more keeps the two apart. */
const EDGE = 34;

/** The board's outermost points: everything that has to fit. */
const EXTENT = [-BASE_W / 2, BASE_W / 2].flatMap((x) => [
  new Vector3(x, -0.4, BASE_D / 2),
  new Vector3(x, TILE_TOP, BASE_D / 2),
  new Vector3(x, TILE_TOP, -BASE_D / 2),
  // Whoever stands on the far corners.
  new Vector3(x * 0.88, 0.8, -4.2),
]);

/** What has to show around a point of the board. It lies in the plane of the
 *  picture, not on the table: there nothing is nearer, so the point is its middle. */
function around({ x, z }: Vector3, air: number, { az, el }: View): Vector3[] {
  const at = new Vector3(x, TILE_TOP + 0.45, z);
  const right = new Vector3(Math.cos(az), 0, -Math.sin(az)).multiplyScalar(air);
  const up = new Vector3(-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el))
    .multiplyScalar(air / 2);
  return [at.clone().add(right), at.clone().sub(right), at.clone().add(up), at.clone().sub(up)];
}

function place(camera: PerspectiveCamera, view: View): void {
  const { x, y, z, dist, az, el, aside } = view;
  const flat = Math.cos(el);
  const up = Math.sin(el);
  camera.position.set(x + Math.sin(az) * flat * dist, y + up * dist, z + Math.cos(az) * flat * dist);
  // Spelled out instead of world up, which has no answer straight from above.
  camera.up.set(-Math.sin(az) * up, flat, -Math.cos(az) * up);
  camera.lookAt(x, y, z);
  // The middle of the picture moves to the middle of what the panel leaves.
  camera.setViewOffset(camera.aspect, 1, (aside * camera.aspect) / 2, 0, camera.aspect, 1);
  camera.updateMatrixWorld();
}

type Fitted = "overview" | "top" | "start" | "pick" | "menu" | "win";

export class CameraRig {
  public readonly camera = new PerspectiveCamera(FOV, 1, 1, 120);
  private readonly probe = new PerspectiveCamera(FOV, 1, 1, 120);
  private readonly speed: View = { x: 0, y: 0, z: 0, dist: 0, az: 0, el: 0, aside: 0 };
  private current: View = { x: 0, y: 0, z: 0, dist: 36, az: 0, el: OVERVIEW_EL, aside: 0 };
  private rest: View = this.current;
  private detour: View | null = null;
  /** The figure the view is locked to: where it stood last, and the board beside it. */
  private held: { at: Vector3; air: number } | null = null;
  /** What has to be in that picture as well, for as long as it matters. */
  private beside: Vector3 | null = null;
  /** A figure on its way: `at` is its own place, which changes as it walks, and
   *  `seen` where the view has got to. */
  private walker: { at: Vector3; seen: Vector3 } | null = null;
  /** The view that a glance at a place or a player comes back to; null without one. */
  private before: { rest: View; fitted: Fitted | null; slid: boolean } | null = null;
  /** Which fitted view the rest follows when the canvas changes size. */
  private fitted: Fitted | null = "overview";
  /** Slid aside by hand: there it stays until another view is asked for. */
  private slid = false;
  private width = 1;
  private height = 1;
  private far = 40;
  /** 1 while the view sways, on its way to 0 when another one takes over. */
  private swing = 0;
  private clock = 0;
  /** CSS pixels a side panel takes (less than 0: on the left), and their share of the canvas. */
  private covered = 0;
  private bar = BAR;
  private aside = 0;
  /** Share of the canvas's width that is left for the board. */
  private free = 1;
  private dock = 0;
  /** How many stand in the picture of the winners. */
  private crowd = 1;

  public constructor(private readonly still: boolean) {}

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    for (const camera of [this.camera, this.probe]) {
      camera.aspect = width / height;
    }
    this.refit();
    if (this.fitted !== null && this.detour === null) {
      this.cut();
    }
    this.draw();
  }

  private draw(): void {
    const { current, swing, clock } = this;
    place(this.camera, swing === 0 ? current : {
      ...current,
      az: current.az + Math.sin(clock * SWAY.pace) * SWAY.az * swing,
      el: current.el + Math.sin(clock * SWAY.pace * 0.7) * SWAY.el * swing,
    });
  }

  /** CSS pixels covered by a side panel on the right, by the dock and by the player
   *  bar: the view moves into the rest. Returns whether that changes anything. */
  public cover(right: number, bottom: number, top = BAR): boolean {
    if (right === this.covered && bottom === this.dock && top === this.bar) {
      return false;
    }
    this.bar = top;
    this.covered = right;
    this.dock = bottom;
    this.refit();
    if (this.detour !== null) {
      this.detour = { ...this.detour, aside: this.aside };
    }
    this.settle();
    return true;
  }

  /** What `cover` was told last. */
  public get room(): { right: number; bottom: number } {
    return { right: this.covered, bottom: this.dock };
  }

  private refit(): void {
    const edge = this.covered > 0 ? EDGE : 0;
    this.aside = Math.min(0.6, (this.covered - edge) / this.width);
    this.free = 1 - Math.min(0.6, (Math.abs(this.covered) + edge) / this.width);
    this.far = this.fit(OVERVIEW_EL).dist * 1.12;
    this.rest = this.fitted === null ? { ...this.rest, aside: this.aside } : this.view(this.fitted);
  }

  private view(kind: Fitted): View {
    if (kind === "pick") {
      const { x, z } = lineSlot(1, 0, START_TURN);
      const bottom = this.dock + PICK.bottom;
      // How much board there is from edge to edge when the figure fills the free part.
      const tall = PICK.tall / Math.max(0.4, 1 - (PICK.top + bottom) / this.height);
      const y = PICK.middle - ((bottom - PICK.top) / 2 / this.height) * tall;
      return { x, y, z, az: START_TURN, el: PICK.el, dist: tall / 2 / Math.tan((FOV * Math.PI) / 360), aside: 0 };
    }
    if (kind === "win") {
      const { x, z } = lineSlot(1, 0, START_TURN);
      const wide = (WIN.wide + (this.crowd - 1) * WIN.more) / (this.camera.aspect * (1 - Math.abs(this.aside)));
      const dist = Math.max(WIN.tall, wide) / 2 / Math.tan((FOV * Math.PI) / 360);
      return { x, y: WIN.middle, z, az: START_TURN, el: WIN.el, dist, aside: this.aside };
    }
    if (kind !== "start" && kind !== "menu") {
      return this.fit(kind === "top" ? TOP_EL : OVERVIEW_EL);
    }
    const room = 2 * Math.tan((FOV * Math.PI) / 360) * this.camera.aspect * (1 - Math.abs(this.aside));
    if (kind === "menu") {
      return { ...MENU, dist: Math.max(8.5, MENU_W / room), aside: this.aside };
    }
    return { ...START, dist: Math.max(9.5, LINE_W / room), aside: this.aside };
  }

  /** The closest view at this height with the whole board, or just these points,
   *  between bar and dock. */
  private fit(el: number, az = 0, points = EXTENT, far = Infinity): View {
    const view: View = { x: 0, y: 0, z: 0, dist: 36, az, el, aside: 0 };
    const dock = Math.max(DOCK, this.dock);
    // Small canvases keep at least two fifths of their height for the board.
    const squeeze = Math.min(1, (this.height * 0.6) / (this.bar + dock));
    const top = 1 - (2 * this.bar * squeeze) / this.height;
    const bottom = -1 + (2 * dock * squeeze) / this.height;
    const tan = Math.tan((FOV * Math.PI) / 360);
    const point = new Vector3();
    for (let pass = 0; pass < 14; pass += 1) {
      place(this.probe, view);
      let [low, high, left, right] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const corner of points) {
        point.copy(corner).project(this.probe);
        low = Math.min(low, point.y);
        high = Math.max(high, point.y);
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
      }
      const away = (((high + low) / 2 - (top + bottom) / 2) * view.dist * tan) / Math.sin(el);
      const across = ((left + right) / 2) * view.dist * tan * this.probe.aspect;
      view.x += across * Math.cos(az) - away * Math.sin(az);
      view.z -= across * Math.sin(az) + away * Math.cos(az);
      const grow = Math.max((high - low) / (top - bottom), (right - left) / 2 / (0.985 * this.free));
      view.dist = Math.min(far, view.dist * grow);
    }
    return { ...view, aside: this.aside };
  }

  /** One of the views that fit the window; a glance remembers the one it leaves for `back`. */
  public rested(kind: Fitted, glance = false, crowd = 1): void {
    this.leave(glance);
    this.crowd = crowd;
    this.fitted = kind;
    this.slid = false;
    this.rest = this.view(kind);
    this.detour = null;
    this.settle();
  }

  /** Close to one point; a glance remembers the view it leaves for `back`. */
  public look(at: Vector3, dist: number, el: number, az: number, glance = false): void {
    this.leave(glance);
    this.fitted = null;
    this.slid = false;
    this.rest = { x: at.x, y: at.y, z: at.z, dist: Math.min(dist, this.far), az, el, aside: this.aside };
    this.detour = null;
    this.settle();
  }

  /** One glance after another goes back to what was there before the first. */
  private leave(glance: boolean): void {
    this.before = glance ? (this.before ?? { rest: this.rest, fitted: this.fitted, slid: this.slid }) : null;
    this.held = null;
  }

  public back(): void {
    const { before } = this;
    if (before === null) {
      return;
    }
    const { rest, fitted, slid } = before;
    this.before = null;
    this.fitted = fitted;
    this.slid = slid;
    // The window may have changed since.
    this.rest = fitted === null ? { ...rest, aside: this.aside } : this.view(fitted);
    this.detour = null;
    this.settle();
  }

  /** Locks the view to a figure, or takes the lock to another one. From now on
   *  `hold` says where it is. */
  public lock(at: Vector3): void {
    if (this.held === null) {
      this.before = null;
      this.fitted = null;
      this.detour = null;
      this.beside = null;
      this.rest = { ...this.rest, az: 0, el: HELD.el };
    }
    this.held = { at: at.clone(), air: this.held?.air ?? HELD.air };
  }

  public get locked(): boolean {
    return this.held !== null;
  }

  /** Every frame: where the figure is now, and what else has to be seen. */
  public hold(at: Vector3, also: Vector3 | null, dt: number): void {
    const { held, rest } = this;
    if (held === null) {
      return;
    }
    this.carry(held.at, at, dt);
    this.rest = this.close(held.at, held.air, this.beside ?? also);
    this.settle();
  }

  /** The view at the resting angle with a figure in its middle: without the lock
   *  from no further away than it rests. */
  private close(at: Vector3, air: number, also: Vector3 | null = null): View {
    const { rest } = this;
    return this.fit(
      rest.el,
      rest.az,
      [...around(at, air, rest), ...(also === null ? [] : around(also, BESIDE, rest))],
      this.held === null ? rest.dist : Infinity,
    );
  }

  /** Moves the picture by as much as the figure moved. What it still lacks to have
   *  the figure in its middle is up to `update`. */
  private carry(seen: Vector3, at: Vector3, dt: number): void {
    const { x, z } = seen;
    seen.sub(at).multiplyScalar(Math.exp(-dt / TRAIL.time)).clampLength(0, TRAIL.most).add(at);
    this.current.x += seen.x - x;
    this.current.z += seen.z - z;
  }

  /** Nothing pulls at a view from above, nor at what is being looked at. */
  private get stays(): boolean {
    return this.still || this.rest.el > 1.45 || this.before !== null;
  }

  /** Goes to a figure and along with it on its way; `release` goes back. Returns
   *  whether it takes a moment to get there. */
  public escort(at: Vector3): boolean {
    const { held, current } = this;
    if (held === null && this.stays) {
      return false;
    }
    this.beside = null;
    this.walker = { at, seen: at.clone() };
    const goal = this.close(at, held?.air ?? ALONG);
    if (held === null) {
      this.detour = goal;
    }
    return !this.still && (Math.hypot(goal.x - current.x, goal.z - current.z) > 0.8 || current.dist > goal.dist * 1.2);
  }

  /** Leans towards what is happening; `release` goes back to the resting view. A
   *  locked view keeps its figure and opens until this is in the picture too. */
  public follow(at: Vector3): void {
    const { rest } = this;
    this.walker = null;
    if (this.held !== null) {
      this.beside = at;
      return;
    }
    if (this.stays) {
      return;
    }
    const near = clamp(rest.dist * 0.8, MIN_DIST, rest.dist);
    this.detour = {
      ...rest,
      x: rest.x + (at.x - rest.x) * 0.45,
      z: rest.z + (at.z - rest.z) * 0.45,
      dist: near,
    };
  }

  public release(): void {
    this.detour = null;
    this.beside = null;
    this.walker = null;
  }

  private settle(): void {
    if (this.still) {
      this.cut();
    }
  }

  public cut(): void {
    this.current = { ...this.rest };
    this.detour = null;
    for (const key of KEYS) {
      this.speed[key] = 0;
    }
    this.swing = this.sways;
    this.draw();
  }

  private get sways(): number {
    return this.fitted === "menu" && !this.still ? 1 : 0;
  }

  private takeOver(): View {
    this.fitted = null;
    this.detour = null;
    this.rest = { ...this.current };
    return this.rest;
  }

  public orbit(dx: number, dy: number): void {
    const { az, el } = this.current;
    const turned = {
      az: clamp(az - dx * 0.0045, -MAX_AZ, MAX_AZ),
      // From a lower view it only goes up.
      el: clamp(el + dy * 0.0045, Math.min(MIN_EL, el), TOP_EL),
    };
    if (this.held === null) {
      this.takeOver();
      Object.assign(this.rest, turned);
      this.cut();
      return;
    }
    // Around the figure: the way to it goes on as it was.
    Object.assign(this.rest, turned);
    Object.assign(this.current, turned);
    Object.assign(this.speed, { az: 0, el: 0 });
    this.draw();
  }

  /** The point of the table under a point of the picture. Near the horizon it comes
   *  closer than it is, or the smallest step there would be a huge one. */
  private under(ndcX: number, ndcY: number): Vector3 {
    const { position } = this.camera;
    const ray = new Vector3(ndcX, ndcY, 0.5).unproject(this.camera).sub(position).normalize();
    return ray.multiplyScalar(position.y / Math.max(0.17, -ray.y)).add(position);
  }

  /** Slides the board along with the mouse: what lay under `from` comes under `to`. */
  public slide(from: Vector2, to: Vector2): void {
    const held = this.under(from.x, from.y);
    const now = this.under(to.x, to.y);
    const view = this.takeOver();
    view.x = clamp(view.x + held.x - now.x, -REACH.x, REACH.x);
    view.z = clamp(view.z + held.z - now.z, -REACH.z, REACH.z);
    this.slid = true;
    this.cut();
  }

  /** Zooms towards the point of the board under the mouse, or, when the view is
   *  locked, towards the figure. */
  public zoom(delta: number, ndcX: number, ndcY: number): void {
    const change = Math.exp(clamp(delta, -240, 240) * 0.0013);
    if (this.held !== null) {
      this.held.air = clamp(this.held.air * change, HELD.least, HELD.most);
      return;
    }
    const from = { ...(this.detour ?? this.rest) };
    const dist = clamp(from.dist * change, MIN_DIST, this.far);
    const at = this.under(ndcX, ndcY);
    const share = 1 - dist / from.dist;
    // The further out, the closer to the middle: zooming out ends on the board,
    // unless a hand has put it elsewhere.
    const slack = this.slid ? 1 : clamp(1.25 - dist / this.far, 0.06, 1);
    this.fitted = null;
    this.detour = null;
    this.rest = {
      ...from,
      dist,
      x: clamp(from.x + (at.x - from.x) * share, -REACH.x * slack, REACH.x * slack),
      z: clamp(from.z + (at.z - from.z) * share, -REACH.z * slack, REACH.z * slack),
    };
    this.settle();
  }

  /** Returns true while the camera is still on its way. */
  public update(dt: number): boolean {
    const { held, walker } = this;
    // A hand on the board ends the detour, and this with it.
    if (held === null && walker !== null && this.detour !== null) {
      this.carry(walker.seen, walker.at, dt);
      this.detour = this.close(walker.seen, ALONG);
    }
    const goal = this.detour ?? this.rest;
    let moving = false;
    // Whoever is about to walk does not wait for long.
    const omega = 2 / (held === null || walker !== null ? SMOOTH : HELD.smooth);
    const x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (const key of KEYS) {
      const change = this.current[key] - goal[key];
      const drag = (this.speed[key] + omega * change) * dt;
      this.speed[key] = (this.speed[key] - omega * drag) * decay;
      this.current[key] = goal[key] + (change + drag) * decay;
      if (Math.abs(change) > 0.0008 || Math.abs(this.speed[key]) > 0.002) {
        moving = true;
      }
    }
    if (!moving) {
      this.current = { ...goal };
    }
    this.clock += dt;
    // Comes and goes by itself, so that the next view starts without a jerk.
    this.swing = Math.abs(this.sways - this.swing) < 0.002
      ? this.sways
      : this.swing + (this.sways - this.swing) * Math.min(1, dt * 4);
    this.draw();
    return moving;
  }
}
