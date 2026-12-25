// Every small solid of the set: houses, dice, natural sights, corner pieces.
import { type BufferGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Quaternion, Vector3 } from "three";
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
  kit.box(w, 0.25, 0.2, WALL);
  // Windows in rows, or the block reads as a pile of books from above.
  const windows = Math.round(w / 0.085);
  for (let floor = 0; floor < 2; floor += 1) {
    for (let i = 0; i < windows; i += 1) {
      const x = ((i + 0.5) / windows - 0.5) * (w - 0.03);
      kit.box(0.045, 0.05, 0.206, "#5d93b3", { x, y: 0.055 + floor * 0.095 });
    }
  }
  kit.box(w + 0.04, 0.03, 0.24, PALETTE.roof, { y: 0.25 });
  kit.box(w * 0.55, 0.06, 0.12, WALL, { y: 0.28, z: -0.02 });
  kit.roof(0.16, 0.08, w * 0.55 + 0.04, PALETTE.roof, { y: 0.34, z: -0.02, ry: Math.PI / 2 });
}

/** Buildings for a level: side by side along the strip. */
export function buildings(level: number, arrangement: "row" | "column"): BufferGeometry {
  const kit = new Kit();
  if (level === 5) {
    hotel(kit, arrangement === "row" ? 0.56 : 0.31);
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
  cloud(): BufferGeometry {
    const kit = new Kit();
    for (const [x, y, z, r] of [[0, 0, 0, 0.2], [0.22, -0.03, 0.04, 0.15], [-0.23, -0.04, 0, 0.14], [0.05, 0, 0.13, 0.14], [-0.1, 0.05, -0.08, 0.15]]) {
      kit.add(new IcosahedronGeometry(r, 1).scale(1, 0.62, 1), "#ffffff", { x, y, z });
    }
    return kit.build();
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

/** The wooden two-master of the Aegean. */
export function gulet(): BufferGeometry {
  const kit = new Kit()
    .box(0.2, 0.035, 0.07, "#8a4f2a")
    .cone(0.035, 0.1, "#8a4f2a", { x: 0.1, y: 0.0175, rz: -Math.PI / 2 }, 4)
    .box(0.19, 0.008, 0.06, "#e2bd85", { y: 0.035 });
  for (const [x, h] of [[0.04, 0.2], [-0.05, 0.16]]) {
    kit.cylinder(0.004, 0.005, h, "#6b3d20", { x, y: 0.035 }, 5);
    kit.add(new CylinderGeometry(0.001, 0.055, h * 0.8, 3).scale(1, 1, 0.12).translate(0, h * 0.4, 0), WALL, { x: x - 0.03, y: 0.055 });
  }
  return kit.build();
}

/** One clear object per corner. */
export const CORNER_PIECES = {
  start(kit: Kit, at: Place): void {
    const x = at.x ?? 0;
    kit.box(0.5, 0.09, 0.2, CREAM, { ...at, x: x - 0.14 });
    kit.add(new CylinderGeometry(0.3, 0.3, 0.09, 3).rotateY(Math.PI / 2).translate(0, 0.045, 0), CREAM, { ...at, x: x + 0.24 });
  },
  /** A full glass on its saucer, sugar and spoon beside it. */
  tea(kit: Kit, at: Place): void {
    const x = at.x ?? 0;
    const y = at.y ?? 0;
    const z = at.z ?? 0;
    kit.lathe([[0, 0], [0.2, 0], [0.34, 0.05], [0.35, 0.07], [0.2, 0.03], [0, 0.03]], "#fffaf0", at);
    kit.ring(0.335, 0.014, "#d3392f", { ...at, y: y + 0.063, rx: Math.PI / 2 });
    // The slim waist is what makes it a tea glass.
    kit.lathe([[0, 0], [0.12, 0], [0.135, 0.05], [0.105, 0.15], [0.115, 0.24], [0.15, 0.33], [0, 0.33]], "#c4431c", { ...at, y: y + 0.035 });
    kit.lathe([[0.15, 0], [0.165, 0.07], [0.155, 0.07], [0.142, 0]], "#f6fbfb", { ...at, y: y + 0.365 });
    kit.ring(0.16, 0.01, PALETTE.gold, { ...at, y: y + 0.435, rx: Math.PI / 2 });
    kit.box(0.07, 0.05, 0.07, "#ffffff", { x: x + 0.23, y: y + 0.055, z: z + 0.06, ry: 0.4 });
    kit.box(0.24, 0.012, 0.03, "#d5dbde", { x: x - 0.2, y: y + 0.07, z: z + 0.12, ry: 0.5 });
  },
  /** A round top with scalloped stripes, and bunting on two poles. */
  festival(kit: Kit, at: Place): void {
    const x = at.x ?? 0;
    const y = at.y ?? 0;
    const z = at.z ?? 0;
    const parts = 12;
    for (let i = 0; i < parts; i += 1) {
      const angle = (i / parts) * Math.PI * 2;
      const color = i % 2 === 0 ? "#fff6e6" : "#ef4f6f";
      const slice = (Math.PI * 2) / parts;
      kit.add(new CylinderGeometry(0.29, 0.29, 0.2, 2, 1, true, angle, slice).translate(0, 0.1, 0), color, at, true);
      kit.add(new ConeGeometry(0.38, 0.26, 2, 1, true, angle, slice).translate(0, 0.13, 0), color, { ...at, y: y + 0.2 }, true);
      kit.add(new CylinderGeometry(0.38, 0.37, 0.05, 2, 1, true, angle, slice).translate(0, 0.025, 0), color, { ...at, y: y + 0.155 }, true);
    }
    kit.cylinder(0.008, 0.008, 0.14, INK, { ...at, y: y + 0.45 }, 6);
    kit.box(0.11, 0.06, 0.012, PALETTE.gold, { x: x + 0.06, y: y + 0.53, z });
    for (const side of [-1, 1]) {
      kit.cylinder(0.012, 0.014, 0.34, "#fff6e6", { x: x + side * 0.6, y, z: z + 0.1 }, 8);
      kit.ball(0.03, PALETTE.gold, { x: x + side * 0.6, y: y + 0.35, z: z + 0.1 });
      ["#ffc933", "#4fb0e0", "#7ccf6b"].forEach((color, i) => {
        kit.add(new ConeGeometry(0.035, 0.07, 3).rotateX(Math.PI).scale(1, 1, 0.2), color, {
          x: x + side * (0.54 - i * 0.08), y: y + 0.3 - Math.sin(((i + 1) / 4) * Math.PI) * 0.04, z: z + 0.1 - i * 0.02,
        });
      });
    }
  },
  /** The light is red and one small car waits before it. */
  traffic(kit: Kit, at: Place): void {
    const x = (at.x ?? 0) + 0.3;
    const y = at.y ?? 0;
    const z = at.z ?? 0;
    kit.cylinder(0.12, 0.13, 0.03, INK, { x, y, z });
    kit.cylinder(0.022, 0.022, 0.14, "#5a6670", { x, y: y + 0.03, z }, 10);
    kit.add(new RoundedBoxGeometry(0.2, 0.5, 0.13, 2, 0.04).translate(0, 0.25, 0), INK, { x, y: y + 0.15, z });
    ["#4f8a57", "#b88a1c", "#ff4a35"].forEach((color, i) => {
      const light = { x, y: y + 0.24 + i * 0.155, z: z + 0.055, rx: Math.PI / 2 };
      kit.cylinder(0.062, 0.062, 0.025, color, light, 18);
    });
    const car = { x: x - 0.52, y, z: z + 0.04 };
    kit.add(new RoundedBoxGeometry(0.4, 0.1, 0.2, 2, 0.035).translate(0, 0.05, 0), "#ffffff", { ...car, y: y + 0.045 });
    kit.add(new RoundedBoxGeometry(0.22, 0.1, 0.17, 2, 0.035).translate(0, 0.05, 0), "#ffffff", { ...car, x: car.x - 0.02, y: y + 0.125 });
    kit.box(0.17, 0.05, 0.176, "#34495a", { ...car, x: car.x - 0.02, y: y + 0.145 });
    kit.box(0.402, 0.022, 0.204, "#d3392f", { ...car, y: y + 0.075 });
    for (const [dx, dz] of [[-0.12, 0.09], [0.12, 0.09], [-0.12, -0.09], [0.12, -0.09]]) {
      kit.add(new CylinderGeometry(0.045, 0.045, 0.04, 14).rotateX(Math.PI / 2), INK, { x: car.x + dx, y: y + 0.045, z: car.z + dz });
    }
  },
};

export function coin(): BufferGeometry {
  return new Kit()
    .cylinder(0.1, 0.1, 0.03, "#e9b43a", { y: -0.015 }, 24)
    .cylinder(0.07, 0.07, 0.036, "#ffd970", { y: -0.018 }, 24)
    .build();
}
