// The board itself: its enamel base, 36 squares, whose they are, and what is built.
import {
  type BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  SRGBColorSpace,
  Shape,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { TURKIYE_PAWNS, type TurkiyeTile } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { asText } from "../as-text";
import { pawnLook } from "../hud/seat-pawns";
import { Kit } from "./kit";
import { BASE_D, BASE_W, CELL, LIP, TILE_COUNT, TILE_TOP, tileRect } from "./layout";
import { CORNER_PIECES, buildings } from "./models";
import { PALETTE, canvas2d, writeLine } from "./palette";
import { BAR, BUILT, FACE, FOOT, drawMedal, drawPledge, drawTile, tileColor } from "./tile-face";

/** A square with the joint around it left out. */
const SLAB = CELL - 0.03;
/** How high an owner's frame stands above it. */
const RAISED = 0.065;
/** The light line around it: the colour of a neighbour can be nearly the same. */
const EDGE = 0.028;

export function canvasTexture(canvas: HTMLCanvasElement, anisotropy = 1): Texture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Materials used all over the scene, made once per scene. */
export interface Shared {
  paint: Material;
  /** By seat, in the colour of the pawn that plays there. */
  seats: MeshStandardMaterial[];
  anisotropy: number;
}

export function sharedMaterials(anisotropy: number): Shared {
  return {
    paint: new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    seats: TURKIYE_PAWNS.map((pawn) => new MeshStandardMaterial({ color: pawn.color, roughness: 0.42 })),
    anisotropy,
  };
}

interface TileView {
  x: number;
  z: number;
  face: Mesh<PlaneGeometry, MeshStandardMaterial>;
  /** The owner's frame with their medal on it. */
  frame: Mesh | null;
  houses: Mesh | null;
  state: TurkiyeTile;
}

const FREE: TurkiyeTile = { owner: -1, level: 0, mortgaged: false };

function rounded<T extends Path>(path: T, left: number, right: number, near: number, far: number, r: number): T {
  path.absarc(right - r, far - r, r, 0, Math.PI / 2);
  path.absarc(left + r, far - r, r, Math.PI / 2, Math.PI);
  path.absarc(left + r, near + r, r, Math.PI, Math.PI * 1.5);
  path.absarc(right - r, near + r, r, Math.PI * 1.5, Math.PI * 2);
  return path;
}

/** A frame that lies flat; `foot` is its bar on the viewer's side. */
function frameOf(w: number, d: number, bar: number, height: number, foot = bar, corner = 0.05, soft = 0.012): BufferGeometry {
  const shape = rounded(new Shape(), -w / 2, w / 2, -d / 2, d / 2, corner);
  shape.holes.push(rounded(new Path(), -w / 2 + bar, w / 2 - bar, -d / 2 + foot, d / 2 - bar, 0.03));
  return new ExtrudeGeometry(shape, {
    depth: height - soft, bevelSize: soft, bevelOffset: -soft, bevelThickness: soft, bevelSegments: 3, curveSegments: 10,
  }).rotateX(-Math.PI / 2);
}

/** How far a medal leans towards the viewer, and where its middle is on the square. */
const LEAN = 0.2;
const MEDAL = { r: 0.172, y: 0.09, z: CELL / 2 - 0.128 };
/** On a mortgaged place it makes room for the word. */
const ASIDE = -0.4;

export class BoardView {
  public readonly group = new Group();
  /** The arrow on the first corner. Whoever waits there for the start hides half of it. */
  public readonly arrow: Mesh;
  private readonly tiles: TileView[] = [];
  private readonly houses = [1, 2, 3, 4, 5].map(buildings);
  private readonly frames = [0, ASIDE].map((x) => new Kit()
    .add(frameOf(SLAB - 2 * EDGE, SLAB - 2 * EDGE, BAR - EDGE, RAISED, FOOT - EDGE), "#ffffff")
    .add(new CylinderGeometry(MEDAL.r, MEDAL.r, 0.07, 32).translate(0, -0.035, 0), "#ffffff", { x, y: MEDAL.y, z: MEDAL.z, rx: LEAN })
    .build());
  private readonly rim = frameOf(SLAB, SLAB, EDGE, RAISED);
  private readonly light = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 });
  private readonly disc = new CircleGeometry(MEDAL.r - 0.012, 32).rotateX(-Math.PI / 2);
  /** By seat: the portrait of whoever plays there. */
  private readonly medals = TURKIYE_PAWNS.map(() => new MeshStandardMaterial({ roughness: 0.6 }));
  private readonly plate = new PlaneGeometry(0.62, 0.15).rotateX(-Math.PI / 2);
  private readonly pledge: MeshStandardMaterial;
  private readonly outlines: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  private hovered = -1;
  private marked = new Set<number>();

  public constructor(private readonly shared: Shared) {
    this.pledge = new MeshStandardMaterial({ map: canvasTexture(drawPledge(), shared.anisotropy), roughness: 0.6 });
    const tray = new Mesh(
      frameOf(BASE_W, BASE_D, LIP - 0.02, TILE_TOP + 0.5, LIP - 0.02, 0.2, 0.05),
      new MeshStandardMaterial({ color: PALETTE.frame, roughness: 0.4 }),
    );
    tray.position.y = -0.5;
    // Shows as a fine line of brass between the squares.
    const floor = new Mesh(
      new PlaneGeometry(BASE_W - LIP, BASE_D - LIP).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ color: PALETTE.rim, roughness: 0.4 }),
    );
    floor.position.y = 0.02;
    tray.castShadow = true;
    tray.receiveShadow = true;
    floor.receiveShadow = true;
    this.group.add(tray, floor, this.title());

    const solids = new Kit();
    const arrow = new Kit();
    const halo = frameOf(CELL + 0.14, CELL + 0.14, 0.075, 0.06);
    TURKIYE_RULES.tiles.forEach((rule, id) => {
      const { x, z } = tileRect(id);
      solids.add(
        new RoundedBoxGeometry(SLAB, TILE_TOP, SLAB, 2, 0.025),
        rule.kind === "city" ? PALETTE.card : tileColor(rule),
        { x, y: TILE_TOP / 2, z },
      );
      if (rule.corner !== "") {
        const piece = new Kit();
        CORNER_PIECES[rule.corner](piece, {});
        (rule.corner === "start" ? arrow : solids).join(piece, { x, y: TILE_TOP, z: z - 0.2, size: 0.84 });
      }
      const face = new Mesh(
        new PlaneGeometry(FACE, FACE).rotateX(-Math.PI / 2),
        new MeshStandardMaterial({
          map: canvasTexture(drawTile(rule, FREE), shared.anisotropy),
          roughness: 0.7,
        }),
      );
      face.position.set(x, TILE_TOP + 0.002, z);
      face.receiveShadow = true;
      this.group.add(face);
      this.tiles.push({ x, z, face, frame: null, houses: null, state: FREE });

      const outline = new Mesh(halo, new MeshBasicMaterial({ color: PALETTE.gold, toneMapped: false }));
      outline.position.set(x, TILE_TOP - 0.01, z);
      outline.visible = false;
      this.outlines.push(outline);
      this.group.add(outline);
    });
    const solid = new Mesh(solids.build(), shared.paint);
    this.arrow = new Mesh(arrow.build(), shared.paint);
    for (const mesh of [solid, this.arrow]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private title(): Mesh {
    const [canvas, g] = canvas2d(1024, 130);
    g.fillStyle = "#f3d58c";
    g.letterSpacing = "14px";
    // It stands upright below the camera, which flattens it.
    writeLine(g, "TÜRKİYE TURU", 512, 66, 1000, 78, 1.5);
    const mesh = new Mesh(
      new PlaneGeometry(2.6, 0.33),
      new MeshBasicMaterial({ map: canvasTexture(canvas, this.shared.anisotropy), transparent: true }),
    );
    mesh.position.set(0, -0.2, BASE_D / 2 + 0.002);
    return mesh;
  }

  public state(id: number): TurkiyeTile {
    return this.tiles[id]?.state ?? FREE;
  }

  /** Whose portrait is on the medals; resolves when the pictures are there. */
  public async seat(pawns: readonly number[], mine: number): Promise<void> {
    await Promise.all(pawns.map(async (pawn, seat) => {
      const { color, portrait } = pawnLook(pawn, seat === mine);
      const medal = this.medals[seat];
      const look = `${color} ${portrait}`;
      if (medal.name === look) {
        return;
      }
      medal.name = look;
      let picture: ImageBitmap | null = null;
      try {
        picture = await createImageBitmap(await (await fetch(portrait)).blob());
      } catch (error) {
        // The frame still tells the owner by its colour.
        console.error("Türkiye Turu: portrait not loaded", asText(error));
      }
      if (medal.name === look) {
        medal.map?.dispose();
        medal.map = canvasTexture(drawMedal(color, picture), this.shared.anisotropy);
        medal.needsUpdate = true;
      }
      picture?.close();
    }));
  }

  private claim({ x, z }: TileView, { owner, mortgaged }: TurkiyeTile): Mesh {
    const frame = new Mesh(this.frames[mortgaged ? 1 : 0], this.shared.seats[owner]);
    frame.position.set(x, TILE_TOP, z);
    frame.castShadow = true;
    frame.receiveShadow = true;
    const rim = new Mesh(this.rim, this.light);
    rim.receiveShadow = true;
    frame.add(rim);
    const medal = new Mesh(this.disc, this.medals[owner]);
    medal.position.set(mortgaged ? ASIDE : 0, MEDAL.y + 0.002, MEDAL.z + 0.001);
    medal.rotation.x = LEAN;
    frame.add(medal);
    if (mortgaged) {
      const word = new Mesh(this.plate, this.pledge);
      word.position.set(0.17, RAISED + 0.002, CELL / 2 - 0.015 - FOOT / 2);
      frame.add(word);
    }
    return frame;
  }

  /** How far above the bare square somebody stands: an owner's frame lies there. */
  public height(id: number): number {
    return this.state(id).owner < 0 ? 0 : RAISED;
  }

  /** Returns the parts that changed, so that the caller can make them pop. */
  public set(id: number, next: TurkiyeTile): Mesh[] {
    const view = this.tiles[id];
    if (view === undefined) {
      return [];
    }
    const { state: old, face } = view;
    const changed: Mesh[] = [];
    const taken = old.owner !== next.owner || old.mortgaged !== next.mortgaged;
    if (taken || old.level !== next.level) {
      face.material.map?.dispose();
      face.material.map = canvasTexture(drawTile(TURKIYE_RULES.tiles[id], next), this.shared.anisotropy);
    }
    if (taken) {
      view.frame?.removeFromParent();
      view.frame = null;
      if (next.owner >= 0) {
        view.frame = this.claim(view, next);
        this.group.add(view.frame);
        changed.push(view.frame);
      }
    }
    if (old.level !== next.level) {
      view.houses?.removeFromParent();
      view.houses = null;
      if (next.level > 0) {
        const houses = new Mesh(this.houses[Math.min(5, next.level) - 1], this.shared.paint);
        houses.position.set(view.x, TILE_TOP, view.z + BUILT);
        houses.castShadow = true;
        this.group.add(houses);
        view.houses = houses;
        changed.push(houses);
      }
    }
    view.state = { ...next };
    return changed;
  }

  public hover(id: number): void {
    this.hovered = id;
    this.refreshOutlines();
  }

  public mark(ids: number[]): void {
    this.marked = new Set(ids);
    this.refreshOutlines();
  }

  private refreshOutlines(): void {
    for (let id = 0; id < TILE_COUNT; id += 1) {
      const frame = this.outlines[id];
      const marked = this.marked.has(id);
      frame.visible = marked || id === this.hovered;
      frame.material.color.set(marked ? PALETTE.gold : "#ffffff");
    }
  }

  /** What may not hang in the scene when it is torn down. */
  public spares(): { dispose: () => void }[] {
    return [
      ...this.houses, ...this.frames, this.rim, this.light, this.disc, this.plate, this.pledge, ...this.medals,
      ...[this.pledge, ...this.medals].flatMap(({ map }) => map ?? []),
    ];
  }
}
