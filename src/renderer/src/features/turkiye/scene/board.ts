// The board itself: its enamel base, 36 squares, whose they are, and what is built.
import {
  BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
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
import { BUILT, COIN, FACE, PLATE, drawPlate, drawTile, tileColor } from "./tile-face";

/** A square with the joint around it left out. */
const SLAB = CELL - 0.03;

export function canvasTexture(canvas: HTMLCanvasElement, anisotropy = 1): Texture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Materials used all over the scene, made once per scene. */
export interface Shared {
  paint: Material;
  anisotropy: number;
}

export function sharedMaterials(anisotropy: number): Shared {
  return {
    paint: new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    anisotropy,
  };
}

interface TileView {
  x: number;
  z: number;
  face: Mesh<PlaneGeometry, MeshStandardMaterial>;
  /** The owner's, over the foot of the square. */
  plate: Mesh<BufferGeometry, MeshStandardMaterial> | null;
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

/** A frame that lies flat. */
function frameOf(w: number, d: number, bar: number, height: number, corner = 0.05, soft = 0.012): BufferGeometry {
  const shape = rounded(new Shape(), -w / 2, w / 2, -d / 2, d / 2, corner);
  shape.holes.push(rounded(new Path(), -w / 2 + bar, w / 2 - bar, -d / 2 + bar, d / 2 - bar, 0.03));
  return new ExtrudeGeometry(shape, {
    depth: height - soft, bevelSize: soft, bevelOffset: -soft, bevelThickness: soft, bevelSegments: 3, curveSegments: 10,
  }).rotateX(-Math.PI / 2);
}

/** An owner's plate with the coin on it, its picture laid on from above. */
function plateOf(): BufferGeometry {
  const geometry = new Kit()
    .add(new RoundedBoxGeometry(FACE, PLATE.h, PLATE.d, 2, 0.012).translate(0, PLATE.h / 2, 0), "#ffffff")
    .cylinder(COIN.r - 0.006, COIN.r, PLATE.h + 0.014, "#ffffff", { x: COIN.x }, 40)
    .build();
  const at = geometry.getAttribute("position");
  const uv = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i += 1) {
    uv.set([at.getX(i) / FACE + 0.5, 0.5 - at.getZ(i) / PLATE.d], i * 2);
  }
  return geometry.setAttribute("uv", new BufferAttribute(uv, 2));
}

export class BoardView {
  public readonly group = new Group();
  /** The arrow on the first corner. Whoever waits there for the start hides half of it. */
  public readonly arrow: Mesh;
  private readonly tiles: TileView[] = [];
  private readonly houses = [1, 2, 3, 4, 5].map(buildings);
  private readonly plate = plateOf();
  /** By seat: the colour and the portrait of whoever plays there. */
  private readonly looks: { color: string; portrait: string; picture: ImageBitmap | null }[] =
    TURKIYE_PAWNS.map(({ color }) => ({ color, portrait: "", picture: null }));
  private readonly outlines: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  private hovered = -1;
  private marked = new Set<number>();

  public constructor(private readonly shared: Shared) {
    const tray = new Mesh(
      frameOf(BASE_W, BASE_D, LIP - 0.02, TILE_TOP + 0.5, 0.2, 0.05),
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
      this.tiles.push({ x, z, face, plate: null, houses: null, state: FREE });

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

  /** Whose portrait is on the coins; resolves when the pictures are there. */
  public async seat(pawns: readonly number[], mine: number): Promise<void> {
    await Promise.all(pawns.map(async (pawn, seat) => {
      const { color, portrait } = pawnLook(pawn, seat === mine);
      const old = this.looks[seat];
      if (old.portrait === portrait) {
        return;
      }
      const look: (typeof this.looks)[number] = { color, portrait, picture: null };
      this.looks[seat] = look;
      old.picture?.close();
      try {
        look.picture = await createImageBitmap(await (await fetch(portrait)).blob());
      } catch (error) {
        // The plate still tells the owner by its colour.
        console.error("Türkiye Turu: portrait not loaded", asText(error));
      }
      if (this.looks[seat] !== look) {
        // Somebody else has sat down there meanwhile.
        look.picture?.close();
        return;
      }
      this.tiles.forEach(({ plate, state }, id) => {
        if (plate !== null && state.owner === seat) {
          plate.material.map?.dispose();
          plate.material.map = this.print(id, state);
        }
      });
    }));
  }

  private print(id: number, { owner, mortgaged }: TurkiyeTile): Texture {
    const { color, picture } = this.looks[owner];
    const text = mortgaged ? "İPOTEK" : `₺${TURKIYE_RULES.tiles[id].price}`;
    return canvasTexture(drawPlate(color, picture, text), this.shared.anisotropy);
  }

  /** How far above the bare square somebody stands: an owner's plate lies there. */
  public height(id: number): number {
    return this.state(id).owner < 0 ? 0 : PLATE.h;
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
      view.plate?.removeFromParent();
      view.plate?.material.map?.dispose();
      view.plate?.material.dispose();
      view.plate = null;
      if (next.owner >= 0) {
        view.plate = new Mesh(this.plate, new MeshStandardMaterial({ map: this.print(id, next), roughness: 0.42 }));
        view.plate.position.set(view.x, TILE_TOP, view.z + PLATE.z);
        view.plate.receiveShadow = true;
        this.group.add(view.plate);
        changed.push(view.plate);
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
    return [this.plate, ...this.houses, ...this.looks.map(({ picture }) => ({ dispose: () => picture?.close() }))];
  }
}
