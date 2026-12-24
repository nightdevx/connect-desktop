// The landscape in the middle of the board. It is there to be looked at: nothing
// on it belongs to the game, and nothing on it can be clicked.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from "three";
import { type Shared, canvasTexture } from "./board";
import { LAKES, LAND, type Lake, type Point, project } from "./geography";
import { Kit } from "./kit";
import { INNER_D, INNER_W } from "./layout";
import { SIGHTS, ferry } from "./models";
import { steady } from "./motion";
import { PALETTE, canvas2d, mix } from "./palette";
import { coast, heightAt, lakeReach, landColor, noise, woodland } from "./terrain";

const SEA_LEVEL = 0.03;
const SEA_PX = 128;
const COLUMNS = 270;
const ROWS = 170;

/** A height field without the squares that lie under the sea. */
function terrain(): Mesh {
  const wide = COLUMNS + 1;
  const count = wide * (ROWS + 1);
  const positions = new Float32Array(count * 3);
  const shores = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = ((i % wide) / COLUMNS - 0.5) * INNER_W;
    const z = (Math.floor(i / wide) / ROWS - 0.5) * INNER_D;
    shores[i] = coast(x, z);
    positions.set([x, heightAt(x, z, shores[i]) + SEA_LEVEL, z], i * 3);
  }
  const index: number[] = [];
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      const a = row * wide + column;
      const corners = [a, a + wide, a + 1, a + wide + 1];
      if (corners.some((i) => shores[i] > 0)) {
        index.push(a, a + wide, a + 1, a + 1, a + wide, a + wide + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute("normal");
  const colors = new Float32Array(count * 3);
  const color = new Color();
  for (let i = 0; i < count; i += 1) {
    const [x, y, z] = positions.subarray(i * 3, i * 3 + 3);
    landColor(color, x, z, y - SEA_LEVEL, normals.getY(i), shores[i]).toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function sea(shared: Shared): Mesh {
  const [canvas, g] = canvas2d(INNER_W * SEA_PX, INNER_D * SEA_PX);
  g.fillStyle = PALETTE.sea;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.translate(canvas.width / 2, canvas.height / 2);
  g.scale(SEA_PX, SEA_PX);
  g.lineJoin = "round";
  // Many thin steps read as one soft slope of shallow water.
  const bands = 18;
  for (let band = 0; band <= bands; band += 1) {
    const t = band / bands;
    g.strokeStyle = mix(PALETTE.sea, PALETTE.shore, t);
    g.lineWidth = 0.62 * (1 - t) + 0.14;
    for (const outline of LAND) {
      g.beginPath();
      outline.forEach(([x, z]) => g.lineTo(x, z));
      g.closePath();
      g.stroke();
    }
  }
  const mesh = new Mesh(
    new PlaneGeometry(INNER_W, INNER_D).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ map: canvasTexture(canvas, shared.anisotropy), roughness: 0.42 }),
  );
  mesh.position.y = SEA_LEVEL;
  mesh.receiveShadow = true;
  return mesh;
}

function lake(shape: Lake, color: string, roughness: number): Mesh {
  const outline: Vector2[] = [];
  for (let i = 0; i < 48; i += 1) {
    const angle = (i / 48) * Math.PI * 2;
    const x = Math.cos(angle) * shape.rx;
    const z = Math.sin(angle) * shape.rz;
    // The same uneven rim as the hollow the terrain leaves for it.
    const reach = 1.1 / lakeReach(shape, shape.at[0] + x, shape.at[1] + z);
    outline.push(new Vector2(x * reach, -z * reach));
  }
  const mesh = new Mesh(
    new ShapeGeometry(new Shape(outline)).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color, roughness }),
  );
  mesh.position.set(shape.at[0], shape.level + SEA_LEVEL - 0.008, shape.at[1]);
  mesh.receiveShadow = true;
  return mesh;
}

function forest(shared: Shared): InstancedMesh {
  const spots: { at: Vector3; seed: number }[] = [];
  const gap = 0.088;
  for (let row = 0; row * gap < INNER_D; row += 1) {
    for (let column = 0; column * gap < INNER_W; column += 1) {
      const seed = row * 131 + column;
      const x = (column + 0.5 * (row % 2) + (steady(seed) - 0.5) * 0.55) * gap - INNER_W / 2;
      const z = (row + (steady(seed + 0.3) - 0.5) * 0.55) * gap - INNER_D / 2;
      const shore = coast(x, z);
      if (shore > 0) {
        const height = heightAt(x, z, shore);
        if (woodland(x, z, height, shore) > 0.3 + steady(seed + 0.6) * 0.5) {
          spots.push({ at: new Vector3(x, height + SEA_LEVEL - 0.008, z), seed });
        }
      }
    }
  }
  const tree = new Kit()
    .cylinder(0.01, 0.012, 0.03, "#a98a6b", {}, 5)
    .cone(0.046, 0.085, "#ffffff", { y: 0.022 }, 7, true)
    .cone(0.034, 0.075, "#ffffff", { y: 0.068 }, 7, true)
    .build();
  const mesh = new InstancedMesh(tree, shared.paint, spots.length);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const size = new Vector3();
  const dark = new Color("#4c8a55");
  const light = new Color("#7cad5e");
  spots.forEach(({ at, seed }, i) => {
    size.setScalar(0.85 + steady(seed + 0.9) * 0.5);
    mesh.setMatrixAt(i, matrix.compose(at, turn.setFromAxisAngle(up, seed), size));
    mesh.setColorAt(i, new Color().lerpColors(dark, light, noise(at.x * 3, at.z * 3) * 0.6 + steady(seed + 0.2) * 0.4));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Places on the map that people know, made by nature and by water. */
function sights(shared: Shared): Mesh {
  const kit = new Kit();
  const at = (place: Point): { x: number; y: number; z: number } => {
    const [x, z] = project(place);
    return { x, y: heightAt(x, z) + SEA_LEVEL - 0.012, z };
  };
  SIGHTS.chimneys(kit, at([34.75, 38.95]));
  SIGHTS.terraces(kit, at([29.45, 38.0]));
  const mesh = new Mesh(kit.build(), shared.paint);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export class MapView {
  public readonly group = new Group();
  private readonly boat: Mesh;
  private readonly balloons: Mesh[];

  public constructor(shared: Shared) {
    // The movers cast no shadow: a still shadow map keeps an idle table cheap.
    this.boat = new Mesh(ferry(), shared.paint);
    this.boat.position.y = SEA_LEVEL - 0.004;
    this.balloons = [["#d9674f", "#fff0cf"], ["#4f8fc4", "#fff0cf"]].map(
      ([color, stripe]) => new Mesh(SIGHTS.balloon(color, stripe), shared.paint),
    );
    this.group.add(
      terrain(), sea(shared), forest(shared), sights(shared),
      lake(LAKES.van, "#5fb4cc", 0.3), lake(LAKES.tuz, "#f6e3e0", 0.8),
      this.boat, ...this.balloons,
    );
    this.move(0);
  }

  /** The ferry crosses the Black Sea in about a minute; two balloons drift. */
  public move(seconds: number): void {
    const turn = (seconds / 70) * Math.PI * 2 + 2.2;
    this.boat.position.x = Math.cos(turn) * 1.5 - 0.6;
    this.boat.position.z = -2.88 + Math.sin(turn) * 0.1;
    this.boat.rotation.y = Math.atan2(-Math.cos(turn) * 0.1, -Math.sin(turn) * 1.5);
    const [x, z] = project([34.75, 38.95]);
    this.balloons.forEach((balloon, i) => {
      balloon.position.set(
        x + (i === 0 ? -0.22 : 0.24) + Math.sin(seconds * 0.11 + i * 2) * 0.09,
        0.72 + i * 0.22 + Math.sin(seconds * 0.35 + i) * 0.035,
        z + (i === 0 ? -0.05 : -0.22) + Math.cos(seconds * 0.09 + i) * 0.06,
      );
    });
  }
}

