// Owns the renderer, the frame loop, the pointer and the lifetime of everything.
import {
  BoxGeometry,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  type Material,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PMREMGenerator,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  Sprite,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { TURKIYE_PAWNS, type TurkiyeBoard, type TurkiyeDeck, type TurkiyeEvent } from "@shared/turkiye";
import { asText } from "../as-text";
import type { SceneFocus, SceneQuality, TurkiyeScene, TurkiyeSceneOptions } from "../contract";
import { BoardView, canvasTexture, sharedMaterials, type Shared } from "./board";
import { CameraRig, MENU_TURN, START_TURN } from "./camera";
import { Director } from "./director";
import { DoublesView } from "./doubles";
import { loadFigures } from "./figures";
import type { LoadFigures } from "./figures/types";
import { LandmarksView } from "./landmarks";
import { TILE_COUNT, TILE_TOP, lineSlot, tileRect } from "./layout";
import { MapView } from "./map";
import { menuSlot } from "./menu";
import { Pace, Timeline, steady } from "./motion";
import { CARD_SIZE, CoinsView, ConfettiView, DecksView, DiceView, PawnsView } from "./pieces";
import { canvas2d } from "./palette";

const MOVING_GAP = 12;
const IDLE_GAP = 31;
/** Pointer travel, in CSS pixels, that turns a click into a drag. */
const DRAG = 5;

/** A canvas can only ever have one context, and React mounts twice in
 *  development: the context goes only if nobody has taken the canvas again. */
const closing = new WeakMap<HTMLCanvasElement, number>();

type Target = { tile: number } | { deck: TurkiyeDeck };

function backdrop(): Texture {
  const [canvas, g] = canvas2d(512, 512);
  const glow = g.createRadialGradient(256, 200, 20, 256, 230, 400);
  glow.addColorStop(0, "#ffe6c8");
  glow.addColorStop(0.55, "#fbcba4");
  glow.addColorStop(1, "#efa27f");
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 512);
  return canvasTexture(canvas);
}

export class TurkiyeStage implements TurkiyeScene {
  public readonly renderer: WebGLRenderer;
  public readonly rig: CameraRig;
  public frames = 0;

  private readonly scene = new Scene();
  private readonly view = { width: 1, height: 1 };
  private readonly timeline = new Timeline(() => this.wake());
  private readonly shared: Shared;
  private readonly map: MapView;
  private readonly board: BoardView;
  private readonly landmarks: LandmarksView;
  private readonly pawns: PawnsView;
  private readonly dice: DiceView;
  private readonly decks: DecksView;
  private readonly director: Director;
  private readonly sun = new DirectionalLight("#ffebcd", 3.0);
  private readonly targets: { mesh: Mesh; target: Target }[] = [];
  private readonly ray = new Raycaster();
  private readonly listeners = new AbortController();
  private readonly observer: ResizeObserver;
  /** The canvas' own: it may lie in another window than this code. */
  private readonly window: Window & typeof globalThis;

  /** What enamel, dice and water mirror: a plain studio. */
  private reflections: WebGLRenderTarget | null = null;
  private pace: Pace;
  private raf = 0;
  private last = 0;
  private seconds = 0;
  private active = true;
  private disposed = false;
  /** On the character screen: one figure at a time. */
  private picking = false;
  /** Behind the start screen: a picture to look at, not to touch. */
  private menu = false;
  /** The seat the view is locked to; less than 0 for none. */
  private followed = -1;
  /** When the next figure there greets, in `seconds`. */
  private greeting = 0;
  /** The winners are on: when the next one jumps for joy, in `seconds`; and which. */
  private joy: { at: number; turn: number } | null = null;
  private viewChanged = true;
  /** The button that is down: the left one turns the board, the right one slides it. */
  private press: { x: number; y: number; dragged: boolean; slide: boolean } | null = null;
  private over: Target | null = null;
  /** The pointer is down and leads the figure that flies freely. */
  private steering = false;
  private lost = 0;

  public constructor(private readonly options: TurkiyeSceneOptions, load: LoadFigures | null = loadFigures) {
    const { canvas, quality } = options;
    window.clearTimeout(closing.get(canvas));
    this.window = canvas.ownerDocument.defaultView ?? window;
    this.pace = new Pace(quality);
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: quality !== "low",
      powerPreference: "high-performance",
    });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.shared = sharedMaterials(this.renderer.capabilities.getMaxAnisotropy());
    this.rig = new CameraRig(options.reducedMotion);
    this.map = new MapView(this.shared);
    this.board = new BoardView(this.shared);
    this.landmarks = new LandmarksView(this.shared);
    this.pawns = new PawnsView(this.shared, options.reducedMotion, (tile) => this.board.height(tile));
    // To the centimetre: finer than that is the hand shaking, and every change is a request.
    const near = (value: number): number => Math.round(value * 100) / 100;
    this.pawns.tell = (on, to) => options.onSoar?.(to === null ? { on } : { on, x: near(to.x), z: near(to.z) });
    this.dice = new DiceView(this.shared);
    this.decks = new DecksView(this.shared);
    const coins = new CoinsView(this.shared);
    const doubles = new DoublesView(this.dice.center);
    const confetti = new ConfettiView([...TURKIYE_PAWNS.map((pawn) => pawn.color), "#ffc933", "#fff4dc"]);

    this.light();
    this.scene.add(
      this.map.group, this.board.group, this.landmarks.group, this.pawns.group,
      this.dice.group, doubles.group, this.decks.group, coins.mesh, confetti.mesh,
    );
    this.addTargets();
    this.director = new Director({
      scene: this.scene, timeline: this.timeline, rig: this.rig, view: this.view,
      board: this.board, pawns: this.pawns, dice: this.dice, doubles,
      decks: this.decks, coins, confetti, reducedMotion: options.reducedMotion,
      sound: options.onCue,
    });

    canvas.style.touchAction = "none";
    this.observer = new this.window.ResizeObserver(() => {
      this.resize();
      this.redraw();
    });
    this.observer.observe(canvas.parentElement ?? canvas);
    this.applyPace();
    this.rig.cut();
    this.listen();
    this.wake();
    if (load !== null) {
      this.pawns.group.visible = false;
      void this.bringFigures(load);
    }
  }

  /** The board does not wait for them; should they fail, simple pawns stand in. */
  private async bringFigures(load: LoadFigures): Promise<void> {
    try {
      const figures = await load();
      if (this.disposed) {
        figures.forEach((figure) => figure.dispose());
        return;
      }
      this.pawns.adopt(figures);
    } catch (error) {
      console.error("Türkiye Turu: figures not loaded", asText(error));
    }
    this.pawns.group.visible = true;
    this.changed();
  }

  public seat(pawns: readonly number[]): void {
    void this.board.seat(pawns).then(() => this.look());
    const fresh = this.pawns.fill(pawns);
    if (this.picking && fresh.includes(0) && !this.options.reducedMotion) {
      void this.timeline.run(360, this.pawns.enter(0));
    }
    this.changed();
  }

  public setBoard(board: TurkiyeBoard): void {
    if (this.disposed) {
      return;
    }
    board.tiles.forEach((tile, id) => this.director.setTile(id, tile));
    board.seats.forEach((seat, index) => this.pawns.set(index, seat.pos, seat.bankrupt || seat.left, seat.stuck));
    const turn = board.events.filter((event) => event.kind === "turn").at(-1);
    if (turn === undefined) {
      this.pawns.arrange();
    } else {
      this.pawns.setMover(turn.seat);
    }
    this.dice.show(board.dice);
    this.director.recount(board.doubles);
    this.changed();
  }

  public async play(event: TurkiyeEvent): Promise<void> {
    if (this.disposed) {
      return;
    }
    try {
      const shown = this.director.play(event, !this.active);
      this.changed();
      await shown;
    } catch (error) {
      // The shell awaits this in a queue: one broken picture must not stop the game.
      console.error("Türkiye Turu: event not shown", event.kind, asText(error));
    }
    this.changed();
  }

  public skip(): void {
    this.director.skip();
    this.changed();
  }

  public cover(right: number, bottom: number, top?: number): void {
    if (!this.disposed && this.rig.cover(right, bottom, top)) {
      this.openOnMenu();
      this.look();
    }
  }

  /** The first thing on screen is simply there; it does not fly in. */
  private openOnMenu(): void {
    if (this.menu && this.seconds < 0.5) {
      this.rig.cut();
    }
  }

  public focus(target: SceneFocus): void {
    if (this.disposed) {
      return;
    }
    if (target.kind === "back") {
      this.rig.back();
      this.look();
      return;
    }
    this.picking = target.kind === "pick";
    this.followed = target.kind === "follow" ? target.seat : -1;
    const menu = target.kind === "menu";
    if (this.menu !== menu) {
      this.menu = menu;
      this.greeting = this.seconds + 2.5;
      this.map.showGulet(!menu);
      this.press = null;
      this.hover(null);
    }
    const won = target.kind === "win";
    const waiting = this.picking || target.kind === "start" || menu || won;
    if (!won) {
      this.joy = null;
    } else if (this.joy === null) {
      this.joy = { at: this.seconds + 5, turn: 0 };
      this.director.shower(lineSlot(1, 0, START_TURN));
    }
    if (menu) {
      this.pawns.lineUp(MENU_TURN, menuSlot);
    } else if (won) {
      this.pawns.lineUp(START_TURN, lineSlot, target.seats);
    } else {
      this.pawns.lineUp(waiting ? START_TURN : null);
    }
    // The figures may just have changed places.
    this.changed();
    if (this.board.arrow.visible === waiting) {
      this.board.arrow.visible = !waiting;
      this.changed();
    }
    if (menu || target.kind === "overview" || target.kind === "top" || target.kind === "start" || target.kind === "pick") {
      this.rig.rested(target.kind, target.kind === "overview" && target.glance === true);
      this.openOnMenu();
    } else if (target.kind === "win") {
      this.rig.rested("win", false, target.seats.length);
    } else if (target.kind === "follow") {
      const at = this.pawns.position(target.seat);
      if (at !== null) {
        this.rig.lock(at);
      }
    } else if (target.kind === "seat") {
      const at = this.pawns.position(target.seat);
      if (at !== null) {
        this.rig.look(new Vector3(at.x * 0.8, 0, at.z * 0.72), 13, 0.92, 0, target.glance);
      }
    } else {
      if (target.tile >= 0 && target.tile < TILE_COUNT) {
        const { x, z } = tileRect(target.tile);
        this.rig.look(new Vector3(x * 0.84, 0, z * 0.86), 11, 0.88, 0, true);
      }
    }
    this.look();
  }

  public invite(deck: TurkiyeDeck | null): void {
    this.decks.invite(deck);
    this.changed();
  }

  public crown(seats: readonly number[]): void {
    this.pawns.crown(seats);
    this.changed();
  }

  public soar(seat: number, on?: boolean): void {
    this.pawns.soar(seat, on);
    this.wake();
  }

  public lead(seat: number, on: boolean, x?: number, z?: number): void {
    this.pawns.lead(seat, on, x, z);
    this.wake();
  }

  /** Sends the free flier to where the pointer is; null: the pointer let go. */
  private steer(event: PointerEvent | null): void {
    this.steering = event !== null;
    if (event !== null) {
      this.ray.setFromCamera(this.spot(event.clientX, event.clientY), this.rig.camera);
    }
    this.pawns.chase(event === null ? null : this.ray.ray);
  }

  public highlight(tiles: number[]): void {
    this.board.mark(tiles);
    this.look();
  }

  public setQuality(quality: SceneQuality): void {
    this.pace = new Pace(quality);
    this.applyPace();
    this.redraw();
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.sleepOrWake();
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.director.dispose();
    this.disposed = true;
    this.window.cancelAnimationFrame(this.raf);
    window.clearTimeout(this.lost);
    this.listeners.abort();
    this.observer.disconnect();
    this.freeLookup(this.shared.paint);
    this.pawns.dispose();
    for (const spare of this.board.spares()) {
      spare.dispose();
    }
    this.shared.paint.dispose();
    for (const { mesh } of this.targets) {
      mesh.geometry.dispose();
    }
    this.scene.traverse((node) => {
      if (node instanceof InstancedMesh) {
        node.dispose();
      }
      if (node instanceof Mesh || node instanceof Sprite) {
        node.geometry.dispose();
        const material: Material = node.material;
        if ("map" in material && material.map instanceof Texture) {
          material.map.dispose();
        }
        material.dispose();
      }
    });
    if (this.scene.background instanceof Texture) {
      this.scene.background.dispose();
    }
    this.reflections?.dispose();
    this.sun.dispose();
    this.scene.clear();
    this.renderer.dispose();
    const { canvas } = this.options;
    canvas.style.cursor = "";
    // A window that was closed has taken its context along.
    closing.set(canvas, window.setTimeout(() => this.window.closed || this.renderer.forceContextLoss(), 400));
  }

  /** three shares one small lookup texture between all renderers. It remembers
   *  every renderer that used it, and would keep this one alive for good. */
  private freeLookup(user: Material): void {
    const used = this.renderer.properties.get(user);
    if (typeof used !== "object" || used === null || !("uniforms" in used)) {
      return;
    }
    const { dfgLUT } = used.uniforms as Record<string, { value: unknown } | undefined>;
    if (dfgLUT?.value instanceof Texture) {
      dfgLUT.value.dispose();
    }
  }

  private mirror(): void {
    this.reflections?.dispose();
    const studio = new RoomEnvironment();
    const maker = new PMREMGenerator(this.renderer);
    // Its own shaders make Direct3D print harmless warnings about rounding.
    this.renderer.debug.checkShaderErrors = false;
    this.reflections = maker.fromScene(studio, 0.04);
    this.renderer.debug.checkShaderErrors = true;
    maker.dispose();
    studio.traverse((part) => {
      if (part instanceof Mesh && part.material instanceof MeshStandardMaterial) {
        this.freeLookup(part.material);
      }
    });
    studio.dispose();
    this.scene.environment = this.reflections.texture;
  }

  private light(): void {
    this.scene.background = backdrop();
    this.mirror();
    this.scene.environmentIntensity = 0.38;
    this.scene.add(new HemisphereLight("#fff6ea", "#e6c6ac", 0.7));
    const { sun } = this;
    sun.position.set(-5.5, 11, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.015;
    sun.shadow.radius = 2.5;
    const { camera } = sun.shadow;
    camera.left = -9;
    camera.right = 9;
    camera.top = 8;
    camera.bottom = -8;
    camera.near = 2;
    camera.far = 24;
    const floor = new Mesh(
      new PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
      new ShadowMaterial({ color: "#8a3d1e", opacity: 0.22 }),
    );
    floor.position.y = -0.5;
    floor.receiveShadow = true;
    this.scene.add(sun, sun.target, floor);
  }

  /** Simple boxes the pointer is tested against; they are never drawn. */
  private addTargets(): void {
    const add = (mesh: Mesh, target: Target): void => {
      mesh.updateMatrixWorld();
      this.targets.push({ mesh, target });
    };
    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      const rect = tileRect(tile);
      const mesh = new Mesh(new BoxGeometry(rect.w, TILE_TOP, rect.d));
      mesh.position.set(rect.x, TILE_TOP / 2, rect.z);
      add(mesh, { tile });
    }
    for (const deck of ["sans", "fon"] as const) {
      const mesh = new Mesh(new BoxGeometry(CARD_SIZE.w + 0.1, 0.4, CARD_SIZE.d + 0.1));
      mesh.position.copy(this.decks.at(deck)).setY(0.15);
      add(mesh, { deck });
    }
  }

  /** A point of the window in the picture's own measure: -1 to 1, upwards. */
  private spot(x: number, y: number): Vector2 {
    const { left, top } = this.options.canvas.getBoundingClientRect();
    return new Vector2(((x - left) / this.view.width) * 2 - 1, 1 - ((y - top) / this.view.height) * 2);
  }

  private pick(event: PointerEvent): Target | null {
    this.ray.setFromCamera(this.spot(event.clientX, event.clientY), this.rig.camera);
    const [hit] = this.ray.intersectObjects(this.targets.map(({ mesh }) => mesh), false);
    return this.targets.find(({ mesh }) => mesh === hit?.object)?.target ?? null;
  }

  private hover(target: Target | null): void {
    this.options.canvas.style.cursor = this.menu ? "" : target === null ? "grab" : "pointer";
    if (target === this.over) {
      return;
    }
    this.over = target;
    this.board.hover(target !== null && "tile" in target ? target.tile : -1);
    this.look();
  }

  private listen(): void {
    const { canvas, onTile, onDeck } = this.options;
    const { signal } = this.listeners;
    canvas.addEventListener("pointerdown", (event) => {
      // While one flies freely the pointer leads it and does not turn the board.
      if (event.button === 0 && !this.menu && this.pawns.soaring) {
        canvas.setPointerCapture(event.pointerId);
        this.steer(event);
        return;
      }
      // The figure that is being chosen stays in the middle.
      const slide = event.button === 2 && !this.picking;
      if ((event.button === 0 || slide) && !this.menu) {
        this.press = { x: event.clientX, y: event.clientY, dragged: false, slide };
        canvas.setPointerCapture(event.pointerId);
      }
    }, { signal });
    canvas.addEventListener("pointermove", (event) => {
      if (this.steering) {
        this.steer(event);
        return;
      }
      const { press } = this;
      if (press === null) {
        this.hover(this.menu ? null : this.pick(event));
        return;
      }
      const { clientX: x, clientY: y } = event;
      if (!press.dragged && Math.hypot(x - press.x, y - press.y) < DRAG) {
        return;
      }
      if (!press.dragged) {
        this.hover(null);
        canvas.style.cursor = "grabbing";
      }
      this.press = { ...press, x, y, dragged: true };
      if (press.slide) {
        this.rig.slide(this.spot(press.x, press.y), this.spot(x, y));
      } else {
        this.rig.orbit(x - press.x, y - press.y);
      }
      this.look();
    }, { signal });
    canvas.addEventListener("pointerup", (event) => {
      if (this.steering) {
        this.steer(null);
        return;
      }
      const { press } = this;
      this.press = null;
      if (press === null) {
        return;
      }
      const target = this.pick(event);
      this.hover(target);
      if (press.dragged || press.slide || target === null) {
        return;
      }
      if ("tile" in target) {
        onTile(target.tile);
      } else {
        onDeck(target.deck);
      }
    }, { signal });
    canvas.addEventListener("pointercancel", () => {
      this.steer(null);
      this.press = null;
      this.hover(null);
    }, { signal });
    canvas.addEventListener("pointerleave", () => {
      if (this.press === null) {
        this.hover(null);
      }
    }, { signal });
    canvas.addEventListener("wheel", (event) => {
      if (this.menu) {
        return;
      }
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1;
      const { x, y } = this.spot(event.clientX, event.clientY);
      this.rig.zoom(event.deltaY * lines, x, y);
      this.look();
    }, { signal, passive: false });
    canvas.addEventListener("webglcontextlost", () => {
      this.lost = window.setTimeout(() => this.options.onLost(true), 5000);
    }, { signal });
    canvas.addEventListener("webglcontextrestored", () => {
      window.clearTimeout(this.lost);
      this.options.onLost(false);
      // three uploads everything again except what was drawn on the graphics card.
      this.mirror();
      this.changed();
    }, { signal });
  }

  /** Without frames nothing would ever finish, so what plays ends right away. */
  private sleepOrWake(): void {
    if (this.disposed) {
      return;
    }
    if (this.active) {
      this.changed();
      return;
    }
    this.director.skip();
    this.window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
  }

  private get sharpness(): number {
    return this.pace.step === 0 ? Math.min(this.window.devicePixelRatio, 2) : 1;
  }

  private applyPace(): void {
    this.sun.castShadow = this.pace.step < 2;
    this.resize();
  }

  /** A canvas is empty after its size was set: outside of `frame` the picture has
   *  to come back at once, or the background shows through until the next frame. */
  private redraw(): void {
    if (this.frames > 0 && !this.disposed) {
      this.renderer.render(this.scene, this.rig.camera);
    }
  }

  private resize(): void {
    const { canvas } = this.options;
    const box = canvas.parentElement ?? canvas;
    const width = Math.max(1, box.clientWidth);
    const height = Math.max(1, box.clientHeight);
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(width, height, false);
    // Another sharpness alone leaves the camera on its way.
    if (width !== this.view.width || height !== this.view.height) {
      this.view.width = width;
      this.view.height = height;
      this.rig.resize(width, height);
    }
    this.changed();
  }

  /** Something on the board is not where the last frame drew it. */
  private changed(): void {
    this.renderer.shadowMap.needsUpdate = true;
    this.look();
  }

  /** Only the view changed: the shadows stay as they are, and they cost most. */
  private look(): void {
    this.viewChanged = true;
    this.wake();
  }

  private wake(): void {
    if (this.raf === 0 && !this.disposed && this.active) {
      this.raf = this.window.requestAnimationFrame((now) => this.frame(now));
    }
  }

  private frame(now: number): void {
    this.raf = 0;
    const asleep = this.last === 0;
    const gap = asleep ? 16 : now - this.last;
    const moving = this.timeline.busy || this.viewChanged || this.pawns.lively;
    if (gap < (moving ? MOVING_GAP : IDLE_GAP)) {
      this.wake();
      return;
    }
    this.last = now;
    // No event tells that the window went to a screen with another scale.
    if (this.renderer.getPixelRatio() !== this.sharpness) {
      this.resize();
    }
    if (this.pace.frame(gap, moving)) {
      this.applyPace();
    }
    const dt = Math.min(0.1, gap / 1000);
    this.seconds += dt;

    if (this.timeline.busy) {
      this.timeline.update(dt);
      this.renderer.shadowMap.needsUpdate = true;
    } else if (this.pawns.casting) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    // Slid aside by hand, the board stays there until the button is let go.
    const held = this.press?.slide ? null : this.pawns.position(this.followed);
    if (held !== null) {
      this.rig.hold(held, this.decks.waiting, dt);
    }
    const travelling = this.rig.update(dt);
    const alive = !this.options.reducedMotion;
    if (alive) {
      this.map.move(this.seconds);
      this.landmarks.move(this.seconds);
      if (!this.timeline.busy) {
        this.pawns.breathe(this.seconds);
      }
      if (this.menu && this.seconds > this.greeting) {
        this.greeting = this.seconds + 3.5 + steady(this.seconds) * 3;
        this.pawns.act(Math.floor(steady(this.greeting) * TURKIYE_PAWNS.length), "wave");
      }
      if (this.joy !== null && this.seconds > this.joy.at) {
        this.pawns.rejoice(this.joy.turn);
        this.joy = { at: this.seconds + 5 + steady(this.seconds) * 3, turn: this.joy.turn + 1 };
      }
      this.pawns.update(dt);
      this.decks.breathe(this.seconds);
    }
    this.renderer.render(this.scene, this.rig.camera);
    this.frames += 1;
    this.viewChanged = travelling;
    if (alive || travelling || this.timeline.busy) {
      this.wake();
    } else {
      this.last = 0;
    }
  }
}
