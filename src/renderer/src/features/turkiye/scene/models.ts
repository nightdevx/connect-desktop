// Every small solid of the set: houses, dice, natural sights, corner pieces.
import { type BufferGeometry, CylinderGeometry, Quaternion, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { Kit, type Place } from "./kit";
import { CREAM, INK, PALETTE } from "./palette";

const WALL = "#fffdf7";

function house(kit: Kit, at: Place, size: number): void {
  const y = (at.y ?? 0) + 0.12 * size;
  kit.box(0.15 * size, 0.12 * size, 0.17 * size, WALL, at);
  // The white gable shows under the roof's edge: a house, not a red block.
  kit.roof(0.15 * size, 0.09 * size, 0.172 * size, WALL, { ...at, y });
  kit.roof(0.19 * size, 0.114 * size, 0.15 * size, PALETTE.roof, { ...at, y: y - 0.002 });
}

function hotel(kit: Kit, w: number): void {
  kit.box(w, 0.26, 0.2, WALL);
  kit.box(w + 0.01, 0.035, 0.21, "#8fb4c9", { y: 0.07 });
  kit.box(w + 0.01, 0.035, 0.21, "#8fb4c9", { y: 0.16 });
  kit.box(w + 0.06, 0.05, 0.26, PALETTE.roof, { y: 0.26 });
  kit.box(w * 0.5, 0.05, 0.14, WALL, { y: 0.31 });
  kit.box(w * 0.5 + 0.04, 0.035, 0.18, PALETTE.roof, { y: 0.36 });
}

/** Buildings for a level: side by side along the strip. */
export function buildings(level: number, arrangement: "row" | "column"): BufferGeometry {
  const kit = new Kit();
  if (level === 5) {
    hotel(kit, arrangement === "row" ? 0.56 : 0.32);
    return kit.build();
  }
  for (let i = 0; i < level; i += 1) {
    const along = (i - (level - 1) / 2) * 0.232;
    house(kit, arrangement === "row" ? { x: along } : { z: along }, 1.12);
  }
  return kit.build();
}

export const DIE_SIZE = 0.4;
const PIPS: [number, number][][] = [
  [[0, 0]],
  [[-1, -1], [1, 1]],
  [[-1, -1], [0, 0], [1, 1]],
  [[-1, -1], [1, 1], [-1, 1], [1, -1]],
  [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]],
  [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
];
/** Which way each face looks on the untouched die; opposite faces add up to 7. */
const FACES = [
  new Vector3(0, 1, 0),
  new Vector3(0, 0, 1),
  new Vector3(1, 0, 0),
  new Vector3(-1, 0, 0),
  new Vector3(0, 0, -1),
  new Vector3(0, -1, 0),
];
const UP = new Vector3(0, 1, 0);

export function die(): BufferGeometry {
  const kit = new Kit();
  kit.add(new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, 0.06), "#fffdf6");
  FACES.forEach((normal, index) => {
    const turn = new Quaternion().setFromUnitVectors(UP, normal);
    const [r, color] = index === 0 ? [0.06, PALETTE.roof] : [0.04, INK];
    for (const [a, b] of PIPS[index]) {
      const pip = new CylinderGeometry(r, r, 0.004, 18)
        .translate(a * 0.105, DIE_SIZE / 2 + 0.001, b * 0.105)
        .applyQuaternion(turn);
      kit.add(pip, color);
    }
  });
  return kit.build();
}

/** The rotation that shows `value` on top. */
export function dieUp(value: number, yaw: number): Quaternion {
  const face = FACES[Math.min(6, Math.max(1, Math.round(value))) - 1];
  return new Quaternion()
    .setFromAxisAngle(UP, yaw)
    .multiply(new Quaternion().setFromUnitVectors(face, UP));
}

/** What nature put on the map, and what floats above it. */
export const SIGHTS = {
  /** Kapadokya: a small family of rock cones with darker caps. */
  chimneys(kit: Kit, at: Place): void {
    for (const [dx, dz, h] of [[0, 0, 0.2], [0.1, 0.045, 0.15], [-0.1, 0.03, 0.17], [0.02, 0.1, 0.12], [-0.07, -0.08, 0.13], [0.09, -0.07, 0.17]]) {
      const x = (at.x ?? 0) + dx;
      const z = (at.z ?? 0) + dz;
      kit.cone(0.05, h, "#efd3ae", { x, y: at.y, z }, 9);
      kit.cone(0.032, 0.05, "#9c7960", { x, y: (at.y ?? 0) + h * 0.8, z }, 9);
    }
  },
  /** Pamukkale: white steps, each with a pool. */
  terraces(kit: Kit, at: Place): void {
    for (const [dx, dz, r, h] of [[0, 0.07, 0.12, 0.05], [0.08, -0.01, 0.11, 0.09], [-0.03, -0.07, 0.1, 0.14], [-0.1, 0.03, 0.07, 0.08]]) {
      const x = (at.x ?? 0) + dx;
      const z = (at.z ?? 0) + dz;
      kit.cylinder(r, r * 1.06, h, "#ffffff", { x, y: at.y, z }, 20);
      kit.cylinder(r * 0.75, r * 0.75, 0.004, "#84d3e2", { x, y: (at.y ?? 0) + h, z }, 20);
    }
  },
  balloon(color: string, stripe: string): BufferGeometry {
    return new Kit()
      .box(0.05, 0.04, 0.05, "#a3805c")
      .lathe([[0.022, 0.07], [0.075, 0.13], [0.122, 0.21], [0.13, 0.26]], color)
      .lathe([[0.13, 0.26], [0.13, 0.295]], stripe)
      .lathe([[0.13, 0.295], [0.105, 0.36], [0.055, 0.4], [0, 0.41]], color)
      .build();
  },
};

export function ferry(): BufferGeometry {
  return new Kit()
    .box(0.36, 0.05, 0.12, "#4b6072")
    .cone(0.06, 0.1, "#4b6072", { x: 0.18, y: 0.0251, rz: -Math.PI / 2 }, 4)
    .box(0.34, 0.045, 0.11, WALL, { y: 0.05 })
    .box(0.24, 0.04, 0.09, WALL, { y: 0.095 })
    .cylinder(0.022, 0.022, 0.07, "#d9a13b", { x: -0.03, y: 0.13 }, 12)
    .build();
}

/** One clear object per corner. */
export const CORNER_PIECES = {
  start(kit: Kit, at: Place): void {
    const x = at.x ?? 0;
    kit.box(0.5, 0.09, 0.2, CREAM, { ...at, x: x - 0.14 });
    kit.add(new CylinderGeometry(0.3, 0.3, 0.09, 3).rotateY(Math.PI / 2).translate(0, 0.045, 0), CREAM, { ...at, x: x + 0.24 });
  },
  tea(kit: Kit, at: Place): void {
    const y = at.y ?? 0;
    const red = "#e8dcc4";
    kit.lathe([[0, 0], [0.18, 0], [0.22, 0.09], [0.13, 0.23], [0, 0.23]], red, at);
    kit.lathe([[0, 0], [0.1, 0], [0.15, 0.07], [0.09, 0.17], [0, 0.18]], red, { ...at, y: y + 0.23 });
    kit.ball(0.03, INK, { ...at, y: y + 0.43 });
    kit.cylinder(0.02, 0.035, 0.2, red, { ...at, x: (at.x ?? 0) + 0.12, y: y + 0.27, rz: -0.8 }, 12);
    kit.ring(0.09, 0.02, INK, { ...at, x: (at.x ?? 0) - 0.18, y: y + 0.12, rz: Math.PI / 2 }, Math.PI);
    kit.ring(0.06, 0.017, INK, { ...at, x: (at.x ?? 0) - 0.12, y: y + 0.32, rz: Math.PI / 2 }, Math.PI);
  },
  festival(kit: Kit, at: Place): void {
    const y = at.y ?? 0;
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2;
      kit.box(0.16, 0.18, 0.03, i % 2 === 0 ? CREAM : "#e8697f", {
        x: (at.x ?? 0) + Math.sin(angle) * 0.28, y, z: (at.z ?? 0) + Math.cos(angle) * 0.28, ry: angle,
      });
    }
    kit.cone(0.37, 0.26, "#e8697f", { ...at, y: y + 0.18 }, 12, true);
    kit.box(0.012, 0.13, 0.012, INK, { ...at, y: y + 0.42 });
    kit.box(0.1, 0.055, 0.012, PALETTE.gold, { ...at, x: (at.x ?? 0) + 0.055, y: y + 0.49 });
  },
  traffic(kit: Kit, at: Place): void {
    const y = at.y ?? 0;
    kit.cylinder(0.12, 0.13, 0.03, INK, at);
    kit.box(0.2, 0.52, 0.12, INK, { ...at, y: y + 0.03 });
    ["#58a65c", "#ffc933", "#f0503c"].forEach((color, i) => {
      kit.cylinder(0.06, 0.06, 0.03, color, {
        ...at, y: y + 0.13 + i * 0.16, z: (at.z ?? 0) + 0.05, rx: Math.PI / 2,
      });
    });
  },
};

export function coin(): BufferGeometry {
  return new Kit()
    .cylinder(0.1, 0.1, 0.03, "#e9b43a", { y: -0.015 }, 24)
    .cylinder(0.07, 0.07, 0.036, "#ffd970", { y: -0.018 }, 24)
    .build();
}
