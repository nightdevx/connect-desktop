// The landscape in the middle of the board. It is there to be looked at: nothing
// on it belongs to the game, and nothing on it can be clicked.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from "three";
import { type Shared, canvasTexture } from "./board";
import { type Point, project } from "./geography";
import { paintLand, woodland } from "./ground";
import { Kit } from "./kit";
import { MAP_D, MAP_SCALE, MAP_W } from "./layout";
import { SIGHTS, ferry, gulet } from "./models";
import { steady } from "./motion";
import { COLUMNS, ROWS, Terrain, noise } from "./terrain";
import { CLOUDS, Weather, sea } from "./water";

const SEA_LEVEL = 0.03;

/** The height field without the squares that lie under the sea. */
function land(terrain: Terrain, shared: Shared, weather: Weather): Mesh {
  const wide = COLUMNS + 1;
  const count = terrain.height.length;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  terrain.each((i, x, z) => {
    positions.set([x, terrain.height[i] + SEA_LEVEL, z], i * 3);
    uvs.set([x / MAP_W + 0.5, 0.5 - z / MAP_D], i * 2);
  });
  const index: number[] = [];
  const { shore } = terrain;
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      const a = row * wide + column;
      if (shore[a] > 0 || shore[a + 1] > 0 || shore[a + wide] > 0 || shore[a + wide + 1] > 0) {
        index.push(a, a + wide, a + 1, a + 1, a + wide, a + wide + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  const material = new MeshStandardMaterial({
    map: canvasTexture(paintLand(terrain), shared.anisotropy),
    roughness: 0.95,
    flatShading: true,
  });
  weather.shade(material);
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function lakes(terrain: Terrain): Mesh[] {
  const water = new MeshStandardMaterial({ color: "#38a8c4", roughness: 0.16 });
  return terrain.lakes.filter(({ lake }) => lake.salt !== true).map(({ lake }) => {
    const mesh = new Mesh(
      new ShapeGeometry(new Shape(lake.shore.map(([x, z]) => new Vector2(x, -z)))).rotateX(-Math.PI / 2),
      water,
    );
    mesh.position.y = lake.level + SEA_LEVEL - 0.004;
    mesh.receiveShadow = true;
    return mesh;
  });
}

/** Firs in the north and in the mountains, round crowns along the warm coasts. */
function forests(terrain: Terrain, weather: Weather): InstancedMesh[] {
  const firs: Vector3[] = [];
  const crowns: Vector3[] = [];
  const gap = 0.062;
  for (let row = 0; row * gap < MAP_D; row += 1) {
    for (let column = 0; column * gap < MAP_W; column += 1) {
      const seed = row * 173 + column;
      const x = (column + 0.5 * (row % 2) + (steady(seed) - 0.5) * 0.7) * gap - MAP_W / 2;
      const z = (row + (steady(seed + 0.3) - 0.5) * 0.7) * gap - MAP_D / 2;
      if (woodland(terrain, x, z) > 0.06 + steady(seed + 0.6) * 0.6) {
        const height = terrain.sample(terrain.height, x, z);
        const warm = z > -1.05 && x < 1.2 && height < 0.24;
        (warm && steady(seed + 0.8) > 0.25 ? crowns : firs).push(new Vector3(x, height + SEA_LEVEL - 0.008, z));
      }
    }
  }
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  weather.shade(material);
  const fir = new Kit()
    .add(new ConeGeometry(0.04, 0.085, 5, 1, true).translate(0, 0.0425, 0), "#e8e8e8")
    .add(new ConeGeometry(0.029, 0.075, 5, 1, true).translate(0, 0.0875, 0), "#ffffff")
    .build();
  const crown = new Kit().add(new IcosahedronGeometry(0.036, 0).scale(1, 0.92, 1), "#ffffff", { y: 0.026 }).build();
  const grove = (tree: BufferGeometry, spots: Vector3[], dark: string, light: string): InstancedMesh => {
    const mesh = new InstancedMesh(tree, material, spots.length);
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const size = new Vector3();
    const from = new Color(dark);
    const to = new Color(light);
    const color = new Color();
    spots.forEach((at, i) => {
      size.setScalar(0.72 + steady(i + 0.9) * 0.6);
      mesh.setMatrixAt(i, matrix.compose(at, turn.setFromAxisAngle(up, i), size));
      mesh.setColorAt(i, color.lerpColors(from, to, noise(at.x * 3, at.z * 3) * 0.5 + steady(i + 0.2) * 0.5));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  return [grove(fir, firs, "#1f6b3c", "#4c9a47"), grove(crown, crowns, "#5d8a3a", "#9ab54f")];
}

/** Places on the map that people know, made by nature and by water. */
function sights(terrain: Terrain, shared: Shared): Mesh {
  const kit = new Kit();
  const at = (place: Point): { x: number; y: number; z: number } => {
    const [x, z] = project(place);
    return { x, y: terrain.sample(terrain.height, x, z) + SEA_LEVEL - 0.012, z };
  };
  SIGHTS.chimneys(kit, at([34.8, 38.98]));
  SIGHTS.terraces(kit, at([29.05, 38.2]));
  const mesh = new Mesh(kit.build(), shared.paint);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A ship that goes round and round on an oval: middle, reach, seconds a round. */
interface Voyage {
  ship: Mesh;
  at: Point;
  reach: Point;
  round: number;
}

const BALLOONS = [
  { paint: ["#d9483b", "#ffe2a1"], x: -0.3, y: 0.62, z: -0.02 },
  { paint: ["#2f7fc4", "#ffffff"], x: 0.2, y: 0.95, z: -0.2 },
  { paint: ["#f0a02a", "#fff2d0"], x: 0.32, y: 0.6, z: 0.16 },
];

/** Always the same and slow to make: kept for the next time the board opens. */
let shaped: Terrain | null = null;

export class MapView {
  public readonly group = new Group();
  private readonly weather = new Weather();
  private readonly voyages: Voyage[];
  private readonly balloons: Mesh[];
  private readonly clouds: InstancedMesh;
  private readonly matrix = new Matrix4();

  public constructor(shared: Shared) {
    this.group.scale.setScalar(MAP_SCALE);
    shaped ??= new Terrain();
    const terrain = shaped;
    // The movers cast no shadow: a still shadow map keeps an idle table cheap.
    this.voyages = [
      { ship: new Mesh(ferry(), shared.paint), at: [0.9, -2.78], reach: [1.7, 0.12], round: 150 },
      { ship: new Mesh(gulet(), shared.paint), at: [-4.45, 1.55], reach: [0.22, 0.6], round: 90 },
    ];
    this.balloons = BALLOONS.map(({ paint: [color, stripe] }) =>
      new Mesh(SIGHTS.balloon(color, stripe), shared.paint));
    this.clouds = new InstancedMesh(
      SIGHTS.cloud(),
      new MeshStandardMaterial({ color: "#ffffff", roughness: 1, emissive: "#dfe9f2", emissiveIntensity: 0.35 }),
      CLOUDS,
    );
    this.clouds.frustumCulled = false;
    this.group.add(
      land(terrain, shared, this.weather), sea(terrain, this.weather, SEA_LEVEL), ...lakes(terrain),
      ...forests(terrain, this.weather), sights(terrain, shared),
      ...this.voyages.map(({ ship }) => ship), ...this.balloons, this.clouds,
    );
    this.move(0);
  }

  /** From low down its masts would grow out of somebody's head. */
  public showGulet(shown: boolean): void {
    this.voyages[1].ship.visible = shown;
  }

  /** Slow enough to be noticed only when nothing else happens. */
  public move(seconds: number): void {
    this.weather.time.value = seconds;
    this.voyages.forEach(({ ship, at, reach, round }, i) => {
      const turn = (seconds / round) * Math.PI * 2 + i * 1.7 + 2.4;
      ship.position.set(
        at[0] + Math.cos(turn) * reach[0],
        SEA_LEVEL - 0.006 + Math.sin(seconds * 0.9 + i) * 0.003,
        at[1] + Math.sin(turn) * reach[1],
      );
      ship.rotation.y = Math.atan2(-Math.cos(turn) * reach[1], -Math.sin(turn) * reach[0]);
    });
    const [x, z] = project([34.8, 38.98]);
    this.balloons.forEach((balloon, i) => {
      const from = BALLOONS[i];
      balloon.position.set(
        x + from.x + Math.sin(seconds * 0.11 + i * 2) * 0.09,
        from.y + Math.sin(seconds * 0.35 + i) * 0.035,
        z + from.z + Math.cos(seconds * 0.09 + i) * 0.06,
      );
    });
    for (let i = 0; i < CLOUDS; i += 1) {
      const span = MAP_W + 1.6;
      const size = 0.5 + steady(i + 3) * 0.35;
      const drift = (steady(i + 11) * 0.3 + i / CLOUDS) * span + seconds * (0.022 + steady(i) * 0.012);
      const cx = (drift % span) - span / 2;
      // Over the land only: in the north they would hang in front of tile names,
      // in the south over the cards and the dice.
      const cz = ((i * 0.37 + 0.12) % 1) * 2.5 - 1.4;
      // Fades in and out at the rim instead of sailing over the tiles.
      const near = Math.min(1, Math.max(0, (MAP_W / 2 - 0.35 - Math.abs(cx)) / 0.5));
      this.clouds.setMatrixAt(i, this.matrix.makeScale(size * near, size * near, size * near).setPosition(cx, 1.05, cz));
      // The sun stands in the south-west: the shadow falls to the north-east.
      // The shader works in the units of the board, not in those of the map.
      this.weather.shadows[i].set(cx + 0.55, cz - 0.5, Math.max(0.001, 0.36 * size * near)).multiplyScalar(MAP_SCALE);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}
