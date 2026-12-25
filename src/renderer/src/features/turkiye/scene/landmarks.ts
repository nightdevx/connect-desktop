// What stands on the four transport and the two energy places.
import {
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from "three";
import type { Shared } from "./board";
import { Kit, type Place } from "./kit";
import {
  CHIMNEY, CRANE, FUNNEL, LAMPS, RADAR, ROTOR_LEAN, SPILL, TURBINES,
  airport, dam, fleck, hook, lamp, landing, port, radar, rotor, station, steamer, windFarm,
} from "./landmark-models";
import { TILE_TOP, tileRect } from "./layout";
import { easeInOut, steady } from "./motion";

const PLACES = { station: 5, dam: 10, port: 16, airport: 22, wind: 26, ferry: 32 };
/** From the middle of the square towards its far edge: the name keeps the near one. */
const BACK = 0.24;

const PUFFS = 4;
const FLECKS = 6;

/** A point of the slab that lies on `tile`, on the board. */
function on(tile: number, at: Place = {}): Vector3 {
  const { x, z } = tileRect(tile);
  return new Vector3(x + (at.x ?? 0), TILE_TOP + (at.y ?? 0), z - BACK + (at.z ?? 0));
}

export class LandmarksView {
  public readonly group = new Group();
  private readonly load: Mesh;
  private readonly dish: Mesh;
  private readonly ship: Mesh;
  private readonly rotors: Mesh[];
  private readonly smoke: InstancedMesh;
  private readonly spill: InstancedMesh;
  private readonly lights = new MeshBasicMaterial({ toneMapped: false });
  private readonly matrix = new Matrix4();
  private readonly dim = new Color("#a3241a");
  private readonly bright = new Color("#ff4a2e");

  public constructor(shared: Shared) {
    const still = new Mesh(
      new Kit()
        .join(station(), on(PLACES.station))
        .join(dam(), on(PLACES.dam))
        .join(port(), on(PLACES.port))
        .join(airport(), on(PLACES.airport))
        .join(windFarm(), on(PLACES.wind))
        .join(landing(), on(PLACES.ferry))
        .build(),
      shared.paint,
    );
    still.castShadow = true;
    still.receiveShadow = true;
    // The movers cast no shadow: a still shadow map keeps an idle table cheap.
    this.load = new Mesh(hook(0.13), shared.paint);
    this.dish = new Mesh(radar(), shared.paint);
    this.dish.position.copy(on(PLACES.airport, RADAR));
    this.ship = new Mesh(steamer(), shared.paint);
    this.ship.receiveShadow = true;
    const blades = rotor();
    this.rotors = TURBINES.map(({ x, y, z, r }) => {
      const mesh = new Mesh(blades, shared.paint);
      mesh.position.copy(on(PLACES.wind, { x, y: y + 0.012, z: z + 0.022 }));
      mesh.rotation.x = ROTOR_LEAN;
      mesh.scale.setScalar(r);
      return mesh;
    });
    const glow = lamp();
    const lamps = [on(PLACES.airport, LAMPS.tower), on(PLACES.port, LAMPS.crane)].map((at) => {
      const mesh = new Mesh(glow, this.lights);
      mesh.position.copy(at);
      return mesh;
    });
    this.smoke = new InstancedMesh(
      new IcosahedronGeometry(0.05, 1),
      new MeshStandardMaterial({ color: "#ffffff", roughness: 1, emissive: "#dfe9f2", emissiveIntensity: 0.3 }),
      PUFFS * 2,
    );
    this.spill = new InstancedMesh(fleck(), shared.paint, FLECKS * SPILL.gates.length);
    for (const mesh of [this.smoke, this.spill]) {
      mesh.frustumCulled = false;
    }
    this.group.add(still, this.load, this.dish, this.ship, ...this.rotors, ...lamps, this.smoke, this.spill);
    this.move(0);
  }

  /** Called every frame while the board is on screen and motion is allowed. */
  public move(seconds: number): void {
    this.rotors.forEach((mesh, i) => {
      mesh.rotation.z = -seconds * (0.9 - i * 0.12) - i * 0.7;
    });
    this.dish.rotation.y = seconds * 1.1;
    this.lights.color.lerpColors(this.dim, this.bright, Math.max(0, Math.sin(seconds * 2.6)) ** 2);
    // Out over the containers and back, with a rest at both ends.
    const swing = easeInOut(Math.min(1, Math.max(0, 0.5 - 0.72 * Math.cos(seconds * 0.35))));
    this.load.position.copy(on(PLACES.port, { x: CRANE.from + (CRANE.to - CRANE.from) * swing, y: CRANE.y, z: CRANE.z }));
    this.ship.position.copy(on(PLACES.ferry, { x: 0.02, y: 0.03 + Math.sin(seconds * 1.1) * 0.004, z: 0.09 }));
    this.ship.rotation.set(Math.sin(seconds * 0.8) * 0.025, 0, Math.sin(seconds * 0.6 + 1) * 0.008);
    this.puff(0, seconds, on(PLACES.station, CHIMNEY), 1);
    this.puff(PUFFS, seconds + 1.3, on(PLACES.ferry, { x: 0.02 + FUNNEL.x, y: 0.03 + FUNNEL.y, z: 0.09 }), -0.6);
    this.smoke.instanceMatrix.needsUpdate = true;
    this.pour(seconds);
  }

  private puff(first: number, seconds: number, from: Vector3, drift: number): void {
    for (let i = 0; i < PUFFS; i += 1) {
      const own = (seconds * 0.28 + i / PUFFS) % 1;
      // Grows on its way up and thins out at the end.
      const size = Math.min(1, own * 3.2) * (0.35 + own * 0.65) * Math.min(1, (1 - own) * 2.6);
      this.smoke.setMatrixAt(first + i, this.matrix.makeScale(size, size, size).setPosition(
        from.x + own * own * 0.16 * drift, from.y + own * 0.22, from.z - own * 0.03,
      ));
    }
  }

  private pour(seconds: number): void {
    const from = on(PLACES.dam);
    const lean = Math.atan2(SPILL.front - SPILL.back, SPILL.top - SPILL.foot);
    SPILL.gates.forEach((x, gate) => {
      for (let i = 0; i < FLECKS; i += 1) {
        const seed = gate * FLECKS + i;
        const own = (seconds * 0.42 + i / FLECKS + gate * 0.13) % 1;
        const size = Math.min(1, own * 8, (1 - own) * 8);
        this.matrix.makeRotationX(-lean).scale(new Vector3(Math.max(0.001, size), Math.max(0.001, size), 1));
        this.spill.setMatrixAt(seed, this.matrix.setPosition(
          from.x + x + (steady(seed) - 0.5) * 0.06,
          from.y + SPILL.top + (SPILL.foot - SPILL.top) * own,
          from.z + SPILL.back + (SPILL.front - SPILL.back) * own + x * x * 0.62 + 0.014,
        ));
      }
    });
    this.spill.instanceMatrix.needsUpdate = true;
  }
}
