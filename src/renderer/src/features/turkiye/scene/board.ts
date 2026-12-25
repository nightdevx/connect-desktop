// The board itself: its enamel base, 36 tiles, owner bands and buildings.
import {
  type BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { TURKIYE_PAWNS, type TurkiyeTile } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { Kit } from "./kit";
import { TILE_COUNT, TILE_DEPTH, TILE_TOP, inward, tileRect, type TileRect } from "./layout";
import { CORNER_PIECES, buildings } from "./models";
import { PALETTE, canvas2d, writeLine } from "./palette";
import { BAND, STRIP, drawTile, tileColor } from "./tile-face";

const GAP = 0.03;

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
  rect: TileRect;
  face: Mesh<PlaneGeometry, MeshStandardMaterial>;
  band: Mesh | null;
  houses: Mesh | null;
  state: TurkiyeTile;
}

const FREE: TurkiyeTile = { owner: -1, level: 0, mortgaged: false };

/** A frame that lies on a tile: hover, highlight. */
function outline(rect: TileRect): BufferGeometry {
  const bar = 0.075;
  const y = TILE_TOP - 0.02;
  const w = rect.w + 0.02;
  const d = rect.d + 0.02;
  return new Kit()
    .box(w, 0.06, bar, "#ffffff", { y, z: (d - bar) / 2 })
    .box(w, 0.06, bar, "#ffffff", { y, z: -(d - bar) / 2 })
    .box(bar, 0.06, d, "#ffffff", { y, x: (w - bar) / 2 })
    .box(bar, 0.06, d, "#ffffff", { y, x: -(w - bar) / 2 })
    .build();
}

export class BoardView {
  public readonly group = new Group();
  /** The arrow on the first corner. Whoever waits there for the start hides half of it. */
  public readonly arrow: Mesh;
  private readonly tiles: TileView[] = [];
  private readonly rowHouses: BufferGeometry[];
  private readonly columnHouses: BufferGeometry[];
  private readonly bandAcross = new RoundedBoxGeometry(0.94, 0.09, BAND - 0.03, 2, 0.025);
  private readonly bandAlong = new RoundedBoxGeometry(BAND - 0.03, 0.09, 0.98, 2, 0.025);
  private readonly outlines: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  private hovered = -1;
  private marked = new Set<number>();

  public constructor(private readonly shared: Shared) {
    this.rowHouses = [1, 2, 3, 4, 5].map((level) => buildings(level, "row"));
    this.columnHouses = [1, 2, 3, 4, 5].map((level) => buildings(level, "column"));

    const base = new Mesh(
      new RoundedBoxGeometry(13.76, 0.5, 10.06, 4, 0.18),
      new MeshStandardMaterial({ color: PALETTE.frame, roughness: 0.4 }),
    );
    base.position.y = -0.25;
    const rim = new Mesh(
      new RoundedBoxGeometry(13.34, 0.05, 9.64, 2, 0.02),
      new MeshStandardMaterial({ color: PALETTE.rim, roughness: 0.4 }),
    );
    rim.position.y = -0.005;
    base.castShadow = true;
    base.receiveShadow = true;
    rim.receiveShadow = true;
    this.group.add(base, rim, this.title());

    const solids = new Kit();
    const arrow = new Kit();
    TURKIYE_RULES.tiles.forEach((rule, id) => {
      const rect = tileRect(id);
      solids.add(
        new RoundedBoxGeometry(rect.w - GAP, TILE_TOP, rect.d - GAP, 2, 0.025),
        rule.kind === "city" || rule.kind === "transport" || rule.kind === "utility"
          ? PALETTE.card
          : tileColor(rule),
        { x: rect.x, y: TILE_TOP / 2, z: rect.z },
      );
      if (rule.corner !== "") {
        CORNER_PIECES[rule.corner](rule.corner === "start" ? arrow : solids, { x: rect.x, y: TILE_TOP, z: rect.z - 0.42 });
      }
      const face = new Mesh(
        new PlaneGeometry(rect.w - GAP - 0.03, rect.d - GAP - 0.03).rotateX(-Math.PI / 2),
        new MeshStandardMaterial({
          map: canvasTexture(drawTile(rule, rect, false), shared.anisotropy),
          roughness: 0.7,
        }),
      );
      face.position.set(rect.x, TILE_TOP + 0.002, rect.z);
      face.receiveShadow = true;
      this.group.add(face);
      this.tiles.push({ rect, face, band: null, houses: null, state: FREE });

      const frame = new Mesh(outline(rect), new MeshBasicMaterial({ color: PALETTE.gold, toneMapped: false }));
      frame.position.set(rect.x, 0, rect.z);
      frame.visible = false;
      this.outlines.push(frame);
      this.group.add(frame);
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
    mesh.position.set(0, -0.215, 5.032);
    return mesh;
  }

  public state(id: number): TurkiyeTile {
    return this.tiles[id]?.state ?? FREE;
  }

  /** Returns the parts that changed, so that the caller can make them pop. */
  public set(id: number, next: TurkiyeTile): Mesh[] {
    const view = this.tiles[id];
    if (view === undefined) {
      return [];
    }
    const { rect, state: old, face } = view;
    const changed: Mesh[] = [];
    if (old.mortgaged !== next.mortgaged) {
      face.material.map?.dispose();
      face.material.map = canvasTexture(
        drawTile(TURKIYE_RULES.tiles[id], rect, next.mortgaged),
        this.shared.anisotropy,
      );
    }
    const [inX, inZ] = inward(rect.side);
    if (old.owner !== next.owner) {
      view.band?.removeFromParent();
      view.band = null;
      face.material.color = new Color("#ffffff");
      if (next.owner >= 0) {
        face.material.color.lerp(this.shared.seats[next.owner].color, 0.24);
        const out = TILE_DEPTH / 2 - BAND / 2;
        const band = new Mesh(
          inX === 0 ? this.bandAcross : this.bandAlong,
          this.shared.seats[next.owner],
        );
        band.position.set(rect.x - inX * out, TILE_TOP - 0.015, rect.z - inZ * out);
        if (inZ > 0) {
          // Seen from the front, the far row's bands need height to be noticed.
          band.scale.y = 2.6;
          band.position.y += 0.07;
        }
        band.castShadow = true;
        this.group.add(band);
        view.band = band;
        changed.push(band);
      }
    }
    if (old.level !== next.level) {
      view.houses?.removeFromParent();
      view.houses = null;
      if (next.level > 0) {
        const reach = TILE_DEPTH / 2 - STRIP / 2;
        const set = inX === 0 ? this.rowHouses : this.columnHouses;
        const houses = new Mesh(set[Math.min(5, next.level) - 1], this.shared.paint);
        houses.position.set(rect.x + inX * reach, TILE_TOP, rect.z + inZ * reach);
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

  /** Geometries that may not hang in the scene when it is torn down. */
  public spares(): BufferGeometry[] {
    return [...this.rowHouses, ...this.columnHouses, this.bandAcross, this.bandAlong];
  }
}
