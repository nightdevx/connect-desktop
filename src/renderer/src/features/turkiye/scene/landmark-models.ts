// The six places that are no cities: one small diorama each, on a slab of its own.
// They are made in board units and set up smaller; every slab is SLAB wide and deep and lies on y = 0, the
// viewer stands at +z. What moves is a part of its own, around its own origin.
import { type BufferGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, Shape, SphereGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { Kit, type Place } from "./kit";

export const SLAB = { w: 0.97, d: 0.55, h: 0.03 };

const C = {
  white: "#ffffff",
  cream: "#fff4dd",
  stone: "#ddd5c5",
  concrete: "#d3d9da",
  dark: "#2c3c4a",
  glass: "#3f7fa6",
  steel: "#8c9aa5",
  water: "#35bccb",
  foam: "#e9fbfb",
  grass: "#8fc25a",
  leaf: "#4c9a47",
  rock: "#b39c83",
  wood: "#c08a50",
  red: "#e0483a",
  blue: "#2f7fc4",
  teal: "#23918b",
  amber: "#ffb627",
  crane: "#ff9a1f",
  green: "#4cae6b",
} as const;

const Y = SLAB.h;

function slab(kit: Kit, color: string, h = SLAB.h): void {
  kit.add(new RoundedBoxGeometry(SLAB.w, h, SLAB.d, 2, Math.min(0.012, h / 2.1)).translate(0, h / 2, 0), color);
}

/** Flat outline (x to the right, y away from the viewer) raised to a height. */
function raised(outline: Shape, h: number): BufferGeometry {
  return new ExtrudeGeometry(outline, { depth: h, bevelEnabled: false, curveSegments: 14 }).rotateX(-Math.PI / 2);
}

/** A hull with its bow at +x, narrower at the keel. */
function hull(length: number, width: number, h: number, stern: number): BufferGeometry {
  const [l, w] = [length / 2, width / 2];
  const shape = new Shape();
  shape.moveTo(-l + stern, -w);
  shape.lineTo(l * 0.45, -w);
  shape.quadraticCurveTo(l * 0.85, -w * 0.8, l, 0);
  shape.quadraticCurveTo(l * 0.85, w * 0.8, l * 0.45, w);
  shape.lineTo(-l + stern, w);
  shape.quadraticCurveTo(-l, w, -l, w * 0.35);
  shape.lineTo(-l, -w * 0.35);
  shape.quadraticCurveTo(-l, -w, -l + stern, -w);
  const solid = raised(shape, h);
  const at = solid.getAttribute("position");
  for (let i = 0; i < at.count; i += 1) {
    if (at.getY(i) < h / 2) {
      at.setXYZ(i, at.getX(i) * 0.93, at.getY(i), at.getZ(i) * 0.8);
    }
  }
  solid.computeVertexNormals();
  return solid;
}

const lying = (r: number, length: number): BufferGeometry => new CylinderGeometry(r, r, length, 20).rotateZ(Math.PI / 2);

/** A stick from one point to another, in the plane that faces the viewer. */
function beam(kit: Kit, from: [number, number], to: [number, number], z: number, thick: number, color: string): void {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  kit.box(thick, Math.hypot(dx, dy), thick, color, { x: from[0], y: from[1], z, rz: -Math.atan2(dx, dy) });
}

function tree(kit: Kit, at: Place, size = 1): void {
  kit.cone(0.032 * size, 0.07 * size, C.leaf, at, 7, true);
  kit.cone(0.024 * size, 0.055 * size, "#5fb052", { ...at, y: (at.y ?? 0) + 0.04 * size }, 7, true);
}

function wheel(kit: Kit, x: number, y: number, z: number, r: number, color: string): void {
  kit.add(new CylinderGeometry(r, r, 0.014, 14).rotateX(Math.PI / 2), color, { x, y, z });
}

export function station(): Kit {
  const kit = new Kit();
  slab(kit, C.stone);
  // Track.
  kit.box(0.96, 0.008, 0.2, "#a08c78", { y: Y, z: 0.155 });
  for (let i = 0; i < 16; i += 1) {
    kit.box(0.024, 0.012, 0.17, "#7a5c42", { x: -0.45 + i * 0.06, y: Y, z: 0.155 });
  }
  for (const z of [0.105, 0.205]) {
    kit.box(0.96, 0.012, 0.01, "#eef3f5", { y: Y + 0.012, z });
  }
  // Platform with its yellow line.
  kit.box(0.96, 0.04, 0.1, C.concrete, { y: Y, z: -0.005 });
  kit.box(0.96, 0.004, 0.018, C.amber, { y: Y + 0.04, z: 0.032 });
  // The building: two wings and a clock tower.
  const back = -0.165;
  kit.box(0.74, 0.19, 0.16, C.cream, { y: Y, z: back });
  kit.box(0.76, 0.018, 0.18, C.white, { y: Y + 0.19, z: back });
  kit.roof(0.2, 0.085, 0.78, C.teal, { y: Y + 0.205, z: back, ry: Math.PI / 2 });
  for (const x of [-0.31, -0.22, -0.13, 0.13, 0.22, 0.31]) {
    kit.box(0.052, 0.085, 0.01, C.glass, { x, y: Y + 0.07, z: back + 0.08 });
    kit.add(new CylinderGeometry(0.026, 0.026, 0.01, 14).rotateX(Math.PI / 2), C.glass, { x, y: Y + 0.155, z: back + 0.08 });
  }
  kit.box(0.17, 0.4, 0.18, C.cream, { y: Y, z: back });
  kit.box(0.2, 0.02, 0.21, C.white, { y: Y + 0.4, z: back });
  kit.add(new CylinderGeometry(0.004, 0.142, 0.15, 4).rotateY(Math.PI / 4).translate(0, 0.075, 0), C.teal, { y: Y + 0.42, z: back }, true);
  kit.box(0.075, 0.12, 0.01, C.dark, { y: Y + 0.03, z: back + 0.09 });
  const clock = { y: Y + 0.3, z: back + 0.094, rx: Math.PI / 2 };
  kit.cylinder(0.066, 0.066, 0.008, C.dark, clock);
  kit.cylinder(0.054, 0.054, 0.013, C.white, clock);
  kit.box(0.01, 0.042, 0.004, C.dark, { y: Y + 0.3, z: back + 0.109 });
  kit.box(0.032, 0.01, 0.004, C.dark, { x: 0.012, y: Y + 0.296, z: back + 0.109 });
  // The train: a steam engine and two coaches.
  const rail = Y + 0.024;
  const z = 0.155;
  const engine = -0.29;
  kit.box(0.29, 0.03, 0.09, C.dark, { x: engine, y: rail + 0.03, z });
  kit.add(lying(0.054, 0.19), C.red, { x: engine - 0.04, y: rail + 0.115, z });
  kit.add(lying(0.058, 0.026), C.dark, { x: engine - 0.135, y: rail + 0.115, z });
  kit.add(lying(0.057, 0.012), C.amber, { x: engine - 0.03, y: rail + 0.115, z });
  kit.cylinder(0.03, 0.019, 0.07, C.dark, { x: engine - 0.105, y: rail + 0.155, z }, 14);
  kit.ball(0.026, C.amber, { x: engine - 0.02, y: rail + 0.168, z });
  kit.box(0.09, 0.14, 0.115, C.red, { x: engine + 0.095, y: rail + 0.05, z });
  kit.box(0.092, 0.045, 0.117, C.dark, { x: engine + 0.095, y: rail + 0.125, z });
  kit.box(0.12, 0.016, 0.135, C.dark, { x: engine + 0.095, y: rail + 0.19, z });
  kit.box(0.03, 0.03, 0.1, C.amber, { x: engine - 0.155, y: rail + 0.02, z });
  for (const x of [-0.1, -0.035, 0.03, 0.1]) {
    wheel(kit, engine + x, rail + 0.03, z + 0.05, 0.032, C.amber);
    wheel(kit, engine + x, rail + 0.03, z + 0.055, 0.02, C.dark);
  }
  for (const x of [0.03, 0.325]) {
    kit.box(0.27, 0.02, 0.09, C.dark, { x, y: rail + 0.025, z });
    kit.box(0.275, 0.055, 0.115, C.blue, { x, y: rail + 0.04, z });
    kit.box(0.275, 0.06, 0.115, C.cream, { x, y: rail + 0.095, z });
    kit.add(new CylinderGeometry(0.062, 0.062, 0.285, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.55, 1), C.white, { x, y: rail + 0.153, z });
    for (let i = -2; i <= 2; i += 1) {
      kit.box(0.034, 0.035, 0.118, C.dark, { x: x + i * 0.05, y: rail + 0.108, z });
    }
    for (const dx of [-0.09, 0.09]) {
      wheel(kit, x + dx, rail + 0.024, z + 0.05, 0.024, C.steel);
    }
  }
  return kit;
}

/** Where the engine's smoke comes from, on the station's slab. */
export const CHIMNEY = { x: -0.395, y: Y + 0.26, z: 0.155 };

const BOXES = [C.red, C.blue, C.amber, C.green, C.white, "#f0803c"];

function container(kit: Kit, x: number, y: number, z: number, color: string): void {
  kit.box(0.112, 0.05, 0.052, color, { x, y, z });
  kit.box(0.114, 0.006, 0.054, C.dark, { x, y: y + 0.022, z });
}

/** The crane's arm runs along x at this height and depth. The whole crane is low:
 *  a price lies right behind it. */
export const CRANE = { y: 0.33, z: -0.12, from: -0.02, to: 0.36, top: 0.45 };

export function port(): Kit {
  const kit = new Kit();
  slab(kit, C.water);
  const quay = 0.075;
  kit.box(SLAB.w - 0.01, quay, 0.27, C.concrete, { z: -0.137 });
  kit.box(SLAB.w - 0.01, 0.006, 0.02, C.amber, { y: quay, z: -0.014 });
  for (let i = 0; i < 6; i += 1) {
    kit.box(0.03, 0.045, 0.014, C.dark, { x: -0.4 + i * 0.16, y: 0.025, z: 0.002 });
  }
  // The crane: a gate on four legs, an arm, and stays from its top.
  const { y, z, top } = CRANE;
  for (const side of [-0.07, 0.07]) {
    for (const x of [-0.34, -0.16]) {
      kit.box(0.034, y - quay, 0.034, C.crane, { x, y: quay, z: z + side });
      kit.box(0.05, 0.024, 0.04, C.dark, { x, y: quay, z: z + side });
    }
    kit.box(0.2, 0.03, 0.026, C.crane, { x: -0.25, y: 0.2, z: z + side });
  }
  for (const side of [-0.03, 0.03]) {
    kit.box(0.86, 0.03, 0.022, C.crane, { x: 0, y, z: z + side });
  }
  for (let i = 0; i < 7; i += 1) {
    kit.box(0.02, 0.024, 0.07, C.crane, { x: -0.41 + i * 0.1367, y: y + 0.002, z });
  }
  beam(kit, [-0.33, y], [-0.25, top], z, 0.03, C.crane);
  beam(kit, [-0.17, y], [-0.25, top], z, 0.03, C.crane);
  beam(kit, [-0.25, top - 0.01], [-0.42, y + 0.02], z, 0.012, C.dark);
  beam(kit, [-0.25, top - 0.01], [0.38, y + 0.02], z, 0.012, C.dark);
  kit.box(0.1, 0.06, 0.09, C.dark, { x: -0.38, y: y - 0.045, z });
  kit.box(0.07, 0.06, 0.07, C.white, { x: -0.1, y: y - 0.06, z: z + 0.02 });
  kit.box(0.072, 0.03, 0.072, C.glass, { x: -0.1, y: y - 0.045, z: z + 0.021 });
  // Containers ashore.
  for (const [x, floor, side, color] of [[0.28, 0, -0.21, 1], [0.41, 0, -0.21, 3], [0.41, 1, -0.21, 0], [0.41, 0, -0.14, 2], [0.02, 0, -0.21, 3]]) {
    container(kit, x, quay + floor * 0.052, side, BOXES[color]);
  }
  // The ship lies in front of the quay, bow to the right.
  const sea = 0.022;
  const deck = sea + 0.075;
  kit.add(hull(0.9, 0.19, 0.08, 0.03), C.red, { x: 0, y: sea, z: 0.135 }, true);
  kit.add(hull(0.91, 0.197, 0.012, 0.03), C.white, { x: 0, y: deck - 0.008, z: 0.135 }, true);
  kit.add(hull(0.86, 0.17, 0.006, 0.03), "#a65a4a", { x: 0, y: deck, z: 0.135 });
  kit.add(hull(0.94, 0.225, 0.004, 0.03), C.foam, { x: 0, y: SLAB.h - 0.001, z: 0.135 });
  // Red would drown in the hull.
  const cargo = [C.blue, C.white, C.green, C.amber];
  [0, 1, 2, 3].forEach((column) => {
    [-0.045, 0.012, 0.069].forEach((side, row) => {
      const high = 1 + ((column * 2 + row) % 3 === 0 ? 1 : 0) + (row < 2 && column % 2 === 1 ? 1 : 0);
      for (let floor = 0; floor < Math.min(2, high); floor += 1) {
        container(kit, -0.19 + column * 0.122, deck + 0.01 + floor * 0.052, 0.122 + side, cargo[(column * 3 + row * 2 + floor) % 4]);
      }
    });
  });
  kit.box(0.08, 0.15, 0.15, C.white, { x: -0.33, y: deck + 0.01, z: 0.135 });
  kit.box(0.1, 0.03, 0.17, C.white, { x: -0.33, y: deck + 0.15, z: 0.135 });
  kit.box(0.082, 0.026, 0.152, C.dark, { x: -0.33, y: deck + 0.118, z: 0.135 });
  kit.box(0.082, 0.018, 0.152, C.glass, { x: -0.33, y: deck + 0.07, z: 0.135 });
  kit.cylinder(0.022, 0.024, 0.07, C.blue, { x: -0.4, y: deck + 0.08, z: 0.135 }, 14);
  kit.cylinder(0.0225, 0.0225, 0.018, C.dark, { x: -0.4, y: deck + 0.148, z: 0.135 }, 14);
  return kit;
}

/** What hangs from the arm: y = 0 is the arm, the load hangs `down` below. */
export function hook(down: number): BufferGeometry {
  const kit = new Kit().box(0.06, 0.03, 0.075, C.red, { y: -0.008 });
  for (const x of [-0.035, 0.035]) {
    kit.box(0.006, down, 0.006, C.dark, { x, y: -down });
  }
  container(kit, 0, -down - 0.05, 0, C.blue);
  return kit.build();
}

function airliner(): Kit {
  const kit = new Kit();
  const nose = 0.3;
  const y = 0.095;
  // Drawn upright from tail to nose, then laid down.
  kit.lathe([
    [0, 0], [0.012, 0.004], [0.03, 0.09], [0.046, 0.17], [0.05, 0.24], [0.05, 0.5], [0.046, 0.545], [0.034, 0.58], [0.016, 0.6], [0, 0.605],
  ], C.white, { x: nose - 0.605, y, rz: -Math.PI / 2 });
  const wing = (span: number, root: number, tip: number, sweep: number): Shape => {
    const shape = new Shape();
    shape.moveTo(0, 0);
    shape.lineTo(-root, 0);
    shape.lineTo(-sweep - tip, span);
    shape.lineTo(-sweep, span);
    shape.closePath();
    return shape;
  };
  for (const side of [1, -1]) {
    const flip = (shape: Shape, h: number): BufferGeometry => {
      const part = raised(shape, h);
      if (side < 0) {
        // Turned over, not mirrored: a mirrored face would look inwards.
        part.translate(0, -h, 0).rotateX(Math.PI);
      }
      return part;
    };
    kit.add(flip(wing(0.29, 0.15, 0.05, 0.15), 0.012), "#dfe8ee", { x: 0.08, y: y - 0.025 });
    kit.add(flip(wing(0.04, 0.058, 0.05, 0.015), 0.014), C.blue, { x: -0.052, y: y - 0.026, z: -side * 0.252 });
    kit.add(flip(wing(0.12, 0.075, 0.035, 0.06), 0.01), "#dfe8ee", { x: -0.2, y: y + 0.012 });
    kit.add(lying(0.022, 0.085), C.blue, { x: 0.035, y: y - 0.045, z: side * 0.115 });
    kit.add(lying(0.0225, 0.014), C.white, { x: 0.072, y: y - 0.045, z: side * 0.115 });
    kit.box(0.31, 0.013, 0.004, C.glass, { x: 0.05, y: y + 0.008, z: side * 0.048 });
    kit.box(0.36, 0.01, 0.004, C.blue, { x: 0.04, y: y - 0.012, z: side * 0.0485 });
  }
  const fin = new Shape();
  fin.moveTo(0.06, 0);
  fin.lineTo(-0.07, 0);
  fin.lineTo(-0.1, 0.15);
  fin.lineTo(-0.045, 0.15);
  fin.closePath();
  kit.add(new ExtrudeGeometry(fin, { depth: 0.014, bevelEnabled: false }).translate(0, 0, -0.007), C.blue, { x: -0.2, y: y + 0.03 });
  kit.box(0.035, 0.018, 0.06, C.dark, { x: 0.243, y: y + 0.02, rz: -0.5 });
  for (const [x, z] of [[0.2, 0], [0, 0.05], [0, -0.05]]) {
    kit.box(0.01, 0.05, 0.01, C.steel, { x, y: 0.015, z });
    wheel(kit, x, 0.014, z, 0.015, C.dark);
  }
  return kit;
}

const TOWER = { x: 0.345, z: -0.13 };
/** The dish turns on the tower's roof. */
export const RADAR = { x: TOWER.x, y: Y + 0.535, z: TOWER.z };

export function airport(): Kit {
  const kit = new Kit();
  slab(kit, "#8b9dab");
  kit.box(0.94, 0.006, 0.07, C.grass, { y: Y, z: -0.235 });
  // Markings run under the plane, along the way it looks.
  const turn = -2.72;
  const lane = new Kit();
  for (let i = -3; i <= 3; i += 1) {
    lane.box(0.055, 0.003, 0.014, C.white, { x: i * 0.09 });
  }
  kit.join(lane, { x: -0.13, y: Y, z: 0.035, ry: turn });
  kit.box(0.94, 0.003, 0.01, C.amber, { y: Y, z: 0.25 });
  kit.join(airliner(), { x: -0.13, y: Y, z: 0.03, ry: turn });
  // Terminal and tower.
  const { x, z } = TOWER;
  kit.box(0.22, 0.09, 0.15, C.cream, { x: x + 0.01, y: Y, z: z - 0.02 });
  kit.box(0.24, 0.016, 0.17, C.teal, { x: x + 0.01, y: Y + 0.09, z: z - 0.02 });
  kit.box(0.19, 0.04, 0.152, C.glass, { x: x + 0.01, y: Y + 0.03, z: z - 0.02 });
  kit.cylinder(0.034, 0.046, 0.36, C.white, { x, y: Y, z }, 20);
  kit.cylinder(0.041, 0.041, 0.03, C.red, { x, y: Y + 0.23, z }, 20);
  kit.cylinder(0.082, 0.04, 0.04, C.white, { x, y: Y + 0.35, z }, 20);
  kit.cylinder(0.094, 0.076, 0.075, C.glass, { x, y: Y + 0.39, z }, 12);
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    kit.box(0.008, 0.078, 0.008, C.white, { x: x + Math.sin(angle) * 0.086, y: Y + 0.388, z: z + Math.cos(angle) * 0.086 });
  }
  kit.cylinder(0.075, 0.105, 0.025, C.white, { x, y: Y + 0.465, z }, 20);
  kit.cylinder(0.01, 0.012, 0.05, C.dark, { x, y: Y + 0.485, z }, 8);
  return kit;
}

export function radar(): BufferGeometry {
  return new Kit()
    .box(0.13, 0.034, 0.012, C.red, { rx: -0.25 })
    .box(0.05, 0.012, 0.03, C.dark, { z: -0.012 })
    .build();
}

export function landing(): Kit {
  const kit = new Kit();
  slab(kit, C.water);
  // The pier: planks on posts, and the little house where people wait.
  const deck = 0.085;
  kit.box(0.96, 0.018, 0.16, C.wood, { y: deck - 0.018, z: -0.19 });
  for (let i = 0; i < 16; i += 1) {
    kit.box(0.004, 0.003, 0.16, "#8f6238", { x: -0.45 + i * 0.06, y: deck - 0.001, z: -0.19 });
  }
  for (const x of [-0.45, -0.23, 0, 0.23, 0.45]) {
    kit.cylinder(0.014, 0.014, 0.09, "#8f6238", { x, z: -0.113 }, 8);
    kit.cylinder(0.018, 0.018, 0.03, C.dark, { x, y: deck, z: -0.125 }, 10);
  }
  kit.box(0.3, 0.13, 0.12, C.cream, { x: -0.29, y: deck, z: -0.2 });
  kit.roof(0.17, 0.09, 0.35, C.teal, { x: -0.29, y: deck + 0.13, z: -0.2, ry: Math.PI / 2 });
  for (const x of [-0.39, -0.29, -0.19]) {
    kit.box(0.05, 0.08, 0.01, C.glass, { x, y: deck + 0.025, z: -0.14 });
  }
  for (const x of [0.12, 0.36]) {
    kit.cylinder(0.006, 0.006, 0.15, C.dark, { x, y: deck, z: -0.22 }, 6);
    kit.ball(0.02, C.amber, { x, y: deck + 0.16, z: -0.22 });
  }
  return kit;
}

/** Bow to the right, y = 0 is the water line. */
export function steamer(): BufferGeometry {
  const kit = new Kit();
  kit.add(hull(0.86, 0.2, 0.004, 0.09), C.foam, { y: 0.001 });
  kit.add(hull(0.8, 0.165, 0.035, 0.08), "#1d4a73", {}, true);
  kit.add(hull(0.81, 0.175, 0.045, 0.08), C.white, { y: 0.034 }, true);
  kit.add(hull(0.815, 0.18, 0.01, 0.08), C.amber, { y: 0.056 }, true);
  kit.add(hull(0.79, 0.16, 0.004, 0.08), "#f0d9ae", { y: 0.078 });
  const cabin = (w: number, d: number, h: number, x: number, y: number, windows: number): void => {
    kit.add(new RoundedBoxGeometry(w, h, d, 2, 0.014).translate(0, h / 2, 0), C.white, { x, y });
    for (let i = 0; i < windows; i += 1) {
      kit.box((w / windows) * 0.6, h * 0.42, d + 0.005, C.glass, { x: x + ((i + 0.5) / windows - 0.5) * (w - 0.04), y: y + h * 0.32 });
    }
    kit.add(new RoundedBoxGeometry(w + 0.03, 0.012, d + 0.024, 1, 0.005).translate(0, 0.006, 0), "#eef3f5", { x, y: y + h });
  };
  cabin(0.56, 0.15, 0.075, -0.05, 0.08, 9);
  cabin(0.44, 0.13, 0.068, -0.05, 0.166, 7);
  cabin(0.1, 0.11, 0.055, 0.12, 0.244, 2);
  // The funnel is what one knows it by.
  kit.cylinder(0.04, 0.045, 0.15, C.red, { x: -0.07, y: 0.244 }, 20);
  kit.cylinder(0.0435, 0.0435, 0.026, C.white, { x: -0.07, y: 0.32 }, 20);
  kit.cylinder(0.042, 0.041, 0.028, C.dark, { x: -0.07, y: 0.378 }, 20);
  kit.cylinder(0.005, 0.006, 0.13, C.dark, { x: 0.2, y: 0.244 }, 6);
  kit.cylinder(0.005, 0.006, 0.1, C.dark, { x: -0.24, y: 0.244 }, 6);
  for (const x of [-0.18, -0.02, 0.14]) {
    kit.add(new CylinderGeometry(0.02, 0.02, 0.008, 14).rotateX(Math.PI / 2), "#f0803c", { x, y: 0.056, z: 0.09 });
  }
  return kit.build();
}

/** Top of the ferry's funnel, from its own origin. */
export const FUNNEL = { x: -0.07, y: 0.42, z: 0 };

/** The dam's front runs from (0, top) down to (0, foot), leaning towards the viewer. */
export const SPILL = { gates: [-0.15, 0, 0.15], top: 0.315, foot: 0.04, back: -0.012, front: 0.088 };

export function dam(): Kit {
  const kit = new Kit();
  slab(kit, C.water);
  // The lake behind the wall.
  kit.box(0.94, 0.3, 0.24, "#2aa3c4", { z: -0.153 });
  for (const [x, z, w] of [[-0.12, -0.2, 0.16], [0.16, -0.15, 0.12], [-0.02, -0.11, 0.1]]) {
    kit.box(w, 0.003, 0.01, C.foam, { x, y: 0.3, z });
  }
  // The wall bends towards the lake and gets thicker at its foot.
  const [near, far] = [0.8, 0.86];
  const reach = 0.52;
  const arc = new Shape();
  arc.absarc(0, -near, near, Math.PI / 2 - reach, Math.PI / 2 + reach, false);
  arc.absarc(0, -near, far, Math.PI / 2 + reach, Math.PI / 2 - reach, true);
  arc.closePath();
  const high = 0.35;
  const wall = new ExtrudeGeometry(arc, { depth: high, bevelEnabled: false, curveSegments: 28 }).rotateX(-Math.PI / 2);
  const at = wall.getAttribute("position");
  for (let i = 0; i < at.count; i += 1) {
    if (at.getY(i) < 0.01 && Math.hypot(at.getX(i), at.getZ(i) - near) < (near + far) / 2) {
      at.setZ(i, at.getZ(i) + 0.1);
    }
  }
  wall.computeVertexNormals();
  kit.add(wall, "#ece6d8", { z: -0.02 });
  const crest = new Shape();
  crest.absarc(0, -near, near - 0.012, Math.PI / 2 - reach, Math.PI / 2 + reach, false);
  crest.absarc(0, -near, far + 0.012, Math.PI / 2 + reach, Math.PI / 2 - reach, true);
  crest.closePath();
  kit.add(new ExtrudeGeometry(crest, { depth: 0.022, bevelEnabled: false, curveSegments: 28 }).rotateX(-Math.PI / 2), C.white, { y: high, z: -0.02 });
  // Three gates, and the water that comes through them.
  const lean = Math.atan2(SPILL.front - SPILL.back, SPILL.top - SPILL.foot);
  const slope = Math.hypot(SPILL.front - SPILL.back, SPILL.top - SPILL.foot);
  for (const x of SPILL.gates) {
    const bend = x * x * 0.62;
    kit.box(0.105, 0.09, 0.05, C.dark, { x, y: SPILL.top - 0.03, z: SPILL.back - 0.018 + bend });
    kit.box(0.09, slope, 0.012, "#8fe0ec", { x, y: SPILL.foot, z: SPILL.front + bend, rx: -lean });
    for (const side of [-0.062, 0.062]) {
      kit.box(0.02, 0.12, 0.06, C.white, { x: x + side, y: high - 0.07, z: SPILL.back + bend });
    }
    for (const [dx, dz, r] of [[-0.03, 0.02, 0.026], [0.02, 0.028, 0.03], [0.045, 0.012, 0.02]]) {
      kit.add(new IcosahedronGeometry(r, 1).scale(1.2, 0.6, 1), C.foam, { x: x + dx, y: 0.035, z: SPILL.front + bend + dz });
    }
  }
  // Rocky slopes hold the wall on both sides.
  for (const side of [-1, 1]) {
    for (const [x, z, r, h, color] of [
      [0.37, -0.17, 0.15, 0.4, C.rock], [0.39, -0.165, 0.11, 0.46, C.grass],
      [0.385, 0.0, 0.13, 0.33, C.grass], [0.39, 0.1, 0.12, 0.2, C.rock], [0.4, 0.17, 0.11, 0.11, C.grass],
    ] as const) {
      kit.add(new CylinderGeometry(r * 0.45, r, h, 8).rotateY(side + z * 9).scale(0.75, 1, 0.75).translate(0, h / 2, 0), color, { x: side * x, z }, true);
    }
    tree(kit, { x: side * 0.41, y: 0.32, z: 0.01 }, 1.2);
    tree(kit, { x: side * 0.37, y: 0.45, z: -0.17 }, 1.2);
    tree(kit, { x: side * 0.43, y: 0.45, z: -0.15 });
    tree(kit, { x: side * 0.42, y: 0.1, z: 0.19 }, 1.4);
    tree(kit, { x: side * 0.37, y: 0.1, z: 0.21 }, 1.1);
  }
  return kit;
}

/** One fleck of white water. */
export const fleck = (): BufferGeometry => new Kit().box(0.013, 0.09, 0.006, C.white, { y: -0.045 }).build();

/** Where each turbine stands, how high its hub is and how long its blades are. */
export const TURBINES = [
  { x: -0.3, z: 0.06, y: 0.44, r: 0.18 },
  { x: 0.02, z: -0.03, y: 0.52, r: 0.21 },
  { x: 0.31, z: 0.1, y: 0.41, r: 0.17 },
];
/** The rotors look up a little, so that they stay round from above. */
export const ROTOR_LEAN = -0.38;

export function windFarm(): Kit {
  const kit = new Kit();
  slab(kit, C.grass);
  for (const [x, z, r, squash, color] of [
    [-0.29, 0.01, 0.17, 0.42, "#9acb62"], [0.02, -0.08, 0.17, 0.6, "#82b752"], [0.3, 0.06, 0.17, 0.34, "#9acb62"],
  ] as const) {
    // Half a ball: the rest would come out under the slab.
    kit.add(new SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, squash, 1), color, { x, y: Y - 0.004, z });
  }
  for (const { x, z, y } of TURBINES) {
    kit.cylinder(0.013, 0.024, y - 0.03, C.white, { x, y: 0.03, z: z - 0.05 }, 14);
    kit.add(new RoundedBoxGeometry(0.05, 0.05, 0.11, 2, 0.016), C.white, { x, y, z: z - 0.035, rx: ROTOR_LEAN });
  }
  // A hut and a few firs give the size.
  kit.box(0.11, 0.065, 0.075, C.cream, { x: 0.0, y: Y, z: 0.17 });
  kit.roof(0.1, 0.05, 0.13, C.red, { x: 0.0, y: Y + 0.065, z: 0.17, ry: Math.PI / 2 });
  for (const [x, z, size] of [[-0.44, 0.2, 1.3], [-0.13, 0.19, 1.2], [-0.37, 0.23, 1], [0.11, 0.21, 1.1], [0.44, -0.1, 1.3], [0.24, -0.19, 1.3], [0.33, -0.22, 1.1], [-0.43, -0.19, 1.4], [-0.33, -0.21, 1.1], [-0.18, -0.2, 1.3]]) {
    tree(kit, { x, y: Y, z }, size);
  }
  return kit;
}

/** Three blades around the hub, for a radius of 1. */
export function rotor(): BufferGeometry {
  const kit = new Kit();
  for (let i = 0; i < 3; i += 1) {
    const blade = (from: number, to: number, color: string): void => {
      const width = (r: number): number => 0.2 - r * 0.11;
      const shape = new Shape();
      shape.moveTo(-0.045, from);
      shape.lineTo(width(from) - 0.045, from + 0.04);
      shape.lineTo(width(to) - 0.045, to);
      shape.lineTo(-0.045, to);
      shape.closePath();
      kit.add(new ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: false }), color, { rz: (i / 3) * Math.PI * 2 });
    };
    blade(0.06, 0.74, C.white);
    blade(0.7, 1, C.red);
  }
  kit.ball(0.12, C.steel, { z: 0.02 });
  return kit.build();
}

/** Red lights on the tower and on the crane, in the units of their slabs. */
export const LAMPS = { tower: { x: TOWER.x, y: Y + 0.6, z: TOWER.z }, crane: { x: -0.25, y: CRANE.top + 0.015, z: CRANE.z } };
export const lamp = (): BufferGeometry => new SphereGeometry(0.02, 10, 8);
