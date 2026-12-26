// The players: toy businesspeople with big heads, and a courier on a scooter, seen mostly from above.
// Every one has its own silhouette first and its own props second, because at the
// overview's size only the silhouette and the colour are left.
import { type BufferGeometry, SphereGeometry } from "three";
import { TURKIYE_PAWNS } from "@shared/turkiye";
import { Kit } from "./kit";
import { CREAM, INK, mix } from "./palette";

type CharacterId = (typeof TURKIYE_PAWNS)[number]["id"];

const WHITE = "#fffdf7";
const GOLD = "#f2bd3a";
const SKIN = { rosy: "#f3b99a", fair: "#f7cba9", olive: "#dfa67c", tan: "#cf9468" };
/** Heads look up a little, into the camera that looks down on them. */
const LOOK_UP = -0.42;

/** Upright limb from `y` up; `lean` swings its top outwards. */
function limb(kit: Kit, r: number, length: number, color: string, x: number, y: number, z = 0, rz = 0, rx = 0): void {
  kit.cylinder(r, r, length, color, { x, y, z, rz, rx }, 14);
  kit.ball(r, color, { x, y, z });
}

function shoes(kit: Kit, color: string, apart: number, size = 1): void {
  for (const side of [-1, 1]) {
    kit.add(ellipsoid(0.058 * size, 0.04 * size, 0.085 * size), color, { x: side * apart, y: 0.085, z: 0.035 });
  }
}

function ellipsoid(x: number, y: number, z: number): BufferGeometry {
  return new SphereGeometry(1, 18, 12).scale(x, y, z);
}

interface Face {
  skin: string;
  r: number;
  /** Mouth: 1 a broad smile, 0 none. */
  smile?: number;
  brow?: string;
  eyes?: boolean;
}

/** A head around its own centre, face towards +z. */
function face({ skin, r, smile = 1, brow = INK, eyes = true }: Face): Kit {
  const head = new Kit().ball(r, skin);
  head.ball(r * 0.2, mix(skin, "#e07a5a", 0.35), { y: -r * 0.12, z: r * 1.02 });
  for (const side of [-1, 1]) {
    head.ball(r * 0.2, skin, { x: side * r * 1.0, y: -r * 0.05 });
    if (eyes) {
      head.ball(r * 0.25, "#ffffff", { x: side * r * 0.36, y: r * 0.22, z: r * 0.8 });
      head.ball(r * 0.13, "#1c242b", { x: side * r * 0.33, y: r * 0.24, z: r * 1.0 });
      head.box(r * 0.5, r * 0.13, r * 0.14, brow, {
        x: side * r * 0.4, y: r * 0.5, z: r * 0.84, rz: side * -0.07, rx: -0.4,
      });
    }
  }
  if (smile > 0) {
    head.ring(r * 0.34 * smile, r * 0.05, "#8e3b33", { y: -r * 0.32, z: r * 0.86, rz: Math.PI, rx: 0.3 }, Math.PI);
  }
  return head;
}

const CHARACTERS: Record<CharacterId, (kit: Kit, color: string) => void> = {
  patron(kit, color) {
    shoes(kit, "#3a2a24", 0.075);
    limb(kit, 0.05, 0.08, mix(color, INK, 0.35), -0.075, 0.09);
    limb(kit, 0.05, 0.08, mix(color, INK, 0.35), 0.075, 0.09);
    // Trousers up to the equator of the belly, shirt above it.
    kit.lathe([[0, 0.13], [0.13, 0.14], [0.21, 0.22], [0.235, 0.31], [0, 0.31]], color);
    kit.lathe([[0, 0.3], [0.235, 0.31], [0.225, 0.4], [0.17, 0.49], [0.08, 0.54], [0, 0.55]], WHITE);
    for (const side of [-1, 1]) {
      kit.ring(0.21, 0.017, color, { x: side * 0.105, y: 0.33, z: 0.01, ry: Math.PI / 2 }, Math.PI);
      // Elbows out, thumbs behind the braces.
      limb(kit, 0.045, 0.17, WHITE, side * 0.29, 0.36, 0.05, side * 0.5);
      limb(kit, 0.042, 0.13, WHITE, side * 0.29, 0.36, 0.05, side * 1.25, 1.0);
      kit.ball(0.05, SKIN.rosy, { x: side * 0.165, y: 0.41, z: 0.165 });
    }
    kit.ring(0.045, 0.016, GOLD, { x: 0.215, y: 0.395, z: 0.13, ry: 1.0 });
    kit.box(0.06, 0.04, 0.035, color, { y: 0.475, z: 0.18, rx: -0.6 });
    kit.cone(0.05, 0.12, color, { y: 0.375, z: 0.23, rx: -0.25 }, 4);
    const head = face({ skin: SKIN.rosy, r: 0.165, brow: "#6b4a35" });
    for (const side of [-1, 1]) {
      head.ball(0.06, "#6b4a35", { x: side * 0.15, y: 0.0, z: -0.05 }, 0.9);
    }
    // The shine on a bald head.
    head.add(ellipsoid(0.036, 0.012, 0.024), "#ffe9da", { x: -0.055, y: 0.148, z: 0.055, rx: 0.4, rz: 0.35 });
    kit.join(head, { y: 0.68, rx: LOOK_UP });
  },

  muteahhit(kit, color) {
    shoes(kit, "#c49a62", 0.09, 1.25);
    limb(kit, 0.055, 0.13, mix(color, INK, 0.3), -0.085, 0.1);
    limb(kit, 0.055, 0.13, mix(color, INK, 0.3), 0.085, 0.1);
    // Shoulders far wider than the hips.
    kit.lathe([[0, 0.2], [0.14, 0.2], [0.17, 0.3], [0.215, 0.45], [0.17, 0.52], [0, 0.54]], color);
    kit.cone(0.075, 0.24, WHITE, { y: 0.51, z: 0.125, rx: Math.PI + 0.12 }, 4);
    kit.box(0.036, 0.15, 0.02, "#ffc928", { y: 0.34, z: 0.2, rx: 0.12 });
    limb(kit, 0.055, 0.21, color, -0.25, 0.29, 0.02, -0.2);
    kit.ball(0.055, SKIN.tan, { x: -0.265, y: 0.25, z: 0.04 });
    limb(kit, 0.055, 0.17, color, 0.235, 0.34, 0.03, 0.05);
    kit.ball(0.055, SKIN.tan, { x: 0.21, y: 0.31, z: 0.12 });
    // The plans: three rolls that stick out before and behind.
    for (const [x, y, tone] of [[0.3, 0.36, WHITE], [0.35, 0.33, "#cfe4f2"], [0.31, 0.3, WHITE]] as const) {
      kit.cylinder(0.032, 0.032, 0.42, tone, { x, y, z: -0.21, rx: Math.PI / 2 }, 14);
      kit.cylinder(0.017, 0.017, 0.424, "#7fb0d4", { x, y, z: -0.212, rx: Math.PI / 2 }, 10);
    }
    const head = face({ skin: SKIN.tan, r: 0.15, smile: 0 });
    for (const side of [-1, 1]) {
      head.add(ellipsoid(0.075, 0.032, 0.035), "#2a211c", { x: side * 0.05, y: -0.055, z: 0.145, rz: side * -0.3 });
    }
    head.lathe([[0.21, 0.05], [0.21, 0.065], [0.17, 0.08], [0.165, 0.13], [0.12, 0.2], [0, 0.235]], "#ffc928", { y: 0.03, rx: -0.14 });
    head.ring(0.165, 0.026, "#ffdf73", { y: 0.1, ry: Math.PI / 2, rx: -0.14 }, Math.PI);
    kit.join(head, { y: 0.655, rx: LOOK_UP });
  },

  esnaf(kit, color) {
    shoes(kit, "#4a3a30", 0.08);
    limb(kit, 0.05, 0.12, "#5a6470", -0.075, 0.09);
    limb(kit, 0.05, 0.12, "#5a6470", 0.075, 0.09);
    kit.lathe([[0, 0.17], [0.16, 0.18], [0.185, 0.28], [0.175, 0.42], [0.11, 0.51], [0, 0.52]], "#6b4a35");
    kit.box(0.1, 0.12, 0.04, WHITE, { y: 0.39, z: 0.125, rx: -0.3 });
    // The apron: seat colour from the chest to the shoes.
    kit.lathe([[0.185, 0.13], [0.2, 0.2], [0.2, 0.32], [0.185, 0.4]], color);
    kit.box(0.2, 0.13, 0.03, color, { y: 0.32, z: 0.165, rx: -0.1 });
    kit.box(0.13, 0.06, 0.02, mix(color, INK, 0.2), { y: 0.21, z: 0.195 });
    limb(kit, 0.047, 0.17, WHITE, -0.21, 0.31, 0.02, -0.12);
    kit.ball(0.05, SKIN.olive, { x: -0.215, y: 0.27, z: 0.05 });
    limb(kit, 0.047, 0.13, WHITE, 0.19, 0.43, 0.02, -1.1, 0.5);
    kit.ball(0.05, SKIN.olive, { x: 0.29, y: 0.475, z: 0.09 });
    kit.cylinder(0.14, 0.12, 0.016, "#dfe6ea", { x: 0.3, y: 0.52, z: 0.1 }, 28);
    kit.lathe([[0, 0], [0.05, 0], [0.062, 0.035], [0.042, 0.085], [0.066, 0.17], [0, 0.17]], "#c4391d", { x: 0.3, y: 0.545, z: 0.1 });
    kit.cylinder(0.09, 0.07, 0.012, WHITE, { x: 0.3, y: 0.535, z: 0.1 }, 20);
    const head = face({ skin: SKIN.olive, r: 0.155, smile: 0.8, brow: "#3a2a22" });
    head.add(ellipsoid(0.165, 0.12, 0.15), "#3a2a22", { y: 0.075, z: -0.045 });
    head.add(ellipsoid(0.12, 0.05, 0.06), "#3a2a22", { y: 0.135, z: 0.07 });
    head.cylinder(0.015, 0.015, 0.2, "#ffc928", { x: -0.165, y: 0.03, z: -0.09, rx: Math.PI / 2 - 0.25 }, 8);
    head.cone(0.015, 0.04, "#f3d2ab", { x: -0.165, y: -0.02, z: 0.104, rx: Math.PI / 2 - 0.25 }, 8);
    kit.join(head, { y: 0.655, rx: LOOK_UP });
  },

  girisimci(kit, color) {
    shoes(kit, "#ffffff", 0.06, 1.15);
    limb(kit, 0.036, 0.29, "#46586b", -0.05, 0.1);
    limb(kit, 0.036, 0.29, "#46586b", 0.05, 0.1);
    kit.lathe([[0, 0.36], [0.1, 0.36], [0.115, 0.5], [0.12, 0.6], [0.07, 0.66], [0, 0.67]], color);
    kit.box(0.09, 0.25, 0.03, "#d5dbe0", { y: 0.375, z: 0.098, rx: 0.04 });
    kit.ring(0.078, 0.032, "#d5dbe0", { y: 0.645, rx: Math.PI / 2 - 0.2 });
    for (const side of [-1, 1]) {
      kit.cylinder(0.006, 0.006, 0.09, "#8b98a3", { x: side * 0.025, y: 0.5, z: 0.125 }, 6);
    }
    limb(kit, 0.036, 0.25, color, -0.155, 0.37, 0, -0.12);
    kit.ball(0.04, SKIN.fair, { x: -0.16, y: 0.34, z: 0.01 });
    limb(kit, 0.036, 0.18, color, 0.16, 0.44, 0, 0.14);
    limb(kit, 0.034, 0.12, color, 0.165, 0.43, 0, 0, 1.4);
    kit.ball(0.04, SKIN.fair, { x: 0.165, y: 0.42, z: 0.13 });
    kit.box(0.03, 0.2, 0.28, "#c3ccd3", { x: 0.205, y: 0.35, z: 0.03, rx: -0.12 });
    kit.ball(0.028, "#ffffff", { x: 0.222, y: 0.46, z: 0.03 });
    const head = face({ skin: SKIN.fair, r: 0.145, smile: 0.9, brow: "#b4622f" });
    for (const side of [-1, 1]) {
      head.ring(0.072, 0.014, INK, { x: side * 0.075, y: 0.03, z: 0.15 });
    }
    head.box(0.03, 0.014, 0.014, INK, { y: 0.03, z: 0.155 });
    head.add(ellipsoid(0.155, 0.1, 0.145), "#b4622f", { y: 0.09, z: -0.04 });
    for (const [x, z, lean] of [[-0.07, 0.02, 0.5], [0, 0.05, 0.1], [0.07, 0.0, -0.4], [0.02, -0.07, -0.1]]) {
      head.cone(0.05, 0.12, "#c5703a", { x, y: 0.14, z, rz: lean, rx: 0.35 }, 10);
    }
    kit.join(head, { y: 0.81, rx: LOOK_UP });
  },

  emlakci(kit, color) {
    shoes(kit, "#c93f5c", 0.055, 0.85);
    limb(kit, 0.032, 0.17, SKIN.fair, -0.05, 0.09);
    limb(kit, 0.032, 0.17, SKIN.fair, 0.05, 0.09);
    kit.lathe([[0, 0.2], [0.105, 0.2], [0.14, 0.31], [0.1, 0.39], [0, 0.39]], "#2c3a44");
    kit.lathe([[0, 0.33], [0.16, 0.33], [0.105, 0.42], [0.145, 0.52], [0.085, 0.58], [0, 0.59]], color);
    kit.cone(0.055, 0.14, WHITE, { y: 0.57, z: 0.115, rx: Math.PI }, 3);
    limb(kit, 0.04, 0.16, color, -0.17, 0.5, 0, 2.6);
    limb(kit, 0.036, 0.12, color, -0.25, 0.37, 0, -0.9, 0.4);
    kit.ball(0.04, SKIN.fair, { x: -0.13, y: 0.37, z: 0.09 });
    limb(kit, 0.04, 0.12, color, 0.16, 0.42, 0.03, -0.35, 0.3);
    kit.ball(0.046, SKIN.fair, { x: 0.215, y: 0.55, z: 0.09 });
    // The key rests on her shoulder: bit in front, bow high behind her.
    const key = new Kit()
      .cylinder(0.028, 0.028, 0.5, GOLD, {}, 14)
      .ring(0.1, 0.034, GOLD, { y: 0.58 })
      .box(0.1, 0.045, 0.045, GOLD, { x: 0.06, y: 0.02 })
      .box(0.075, 0.045, 0.045, GOLD, { x: 0.05, y: 0.1 });
    kit.join(key, { x: 0.23, y: 0.47, z: 0.2, rx: -0.75, rz: -0.12 });
    const head = face({ skin: SKIN.fair, r: 0.15, smile: 0.85, brow: "#54301f" });
    head.add(ellipsoid(0.165, 0.13, 0.155), "#54301f", { y: 0.055, z: -0.045 });
    head.ball(0.095, "#54301f", { y: 0.22, z: -0.05 });
    head.ring(0.055, 0.016, color, { y: 0.155, z: -0.045, rx: Math.PI / 2 });
    for (const side of [-1, 1]) {
      head.ball(0.026, GOLD, { x: side * 0.16, y: -0.06, z: 0.02 });
    }
    kit.join(head, { y: 0.72, rx: LOOK_UP });
  },

  mudur(kit, color) {
    shoes(kit, "#1f2429", 0.06, 0.95);
    // The coat falls straight from the shoulders and hides the legs.
    kit.lathe([[0, 0.12], [0.2, 0.12], [0.165, 0.32], [0.135, 0.45], [0.15, 0.53], [0.085, 0.6], [0, 0.61]], color);
    kit.box(0.022, 0.4, 0.02, mix(color, "#ffffff", 0.35), { y: 0.13, z: 0.185, rx: -0.13 });
    kit.ring(0.115, 0.04, "#e7d8c2", { y: 0.565, rx: Math.PI / 2 - 0.15 });
    for (const y of [0.28, 0.36, 0.44]) {
      kit.ball(0.017, GOLD, { x: 0.045, y, z: 0.172 - (y - 0.28) * 0.18 });
    }
    limb(kit, 0.045, 0.2, color, 0.185, 0.35, 0, 0.12);
    kit.ball(0.042, SKIN.olive, { x: 0.19, y: 0.31, z: 0.02 });
    limb(kit, 0.045, 0.16, color, -0.17, 0.4, 0.0, -0.3);
    limb(kit, 0.042, 0.1, color, -0.19, 0.4, 0, 0, 1.3);
    // A bag almost as big as she is.
    kit.box(0.13, 0.2, 0.26, "#d9463f", { x: 0.255, y: 0.11, z: 0.03 });
    kit.box(0.136, 0.05, 0.265, "#a8322f", { x: 0.255, y: 0.25, z: 0.03 });
    kit.ball(0.024, GOLD, { x: 0.255, y: 0.235, z: 0.166 });
    kit.ring(0.075, 0.014, "#a8322f", { x: 0.245, y: 0.29, z: 0.03, ry: Math.PI / 2 }, Math.PI);
    const hair = "#d99a3c";
    const head = face({ skin: SKIN.olive, r: 0.145, smile: 0, eyes: false });
    head.add(ellipsoid(0.2, 0.17, 0.17), hair, { y: 0.075, z: -0.07 });
    for (const side of [-1, 1]) {
      head.ball(0.105, hair, { x: side * 0.165, y: -0.01, z: -0.045 });
      head.ball(0.08, hair, { x: side * 0.17, y: -0.13, z: -0.035 });
      head.add(ellipsoid(0.072, 0.062, 0.028), "#14191d", { x: side * 0.073, y: 0.035, z: 0.138 });
    }
    head.add(ellipsoid(0.13, 0.055, 0.07), hair, { x: 0.03, y: 0.15, z: 0.075 });
    head.box(0.05, 0.02, 0.02, "#14191d", { y: 0.04, z: 0.155 });
    head.add(ellipsoid(0.042, 0.022, 0.022), "#cf2f45", { y: -0.075, z: 0.135 });
    kit.join(head, { y: 0.735, rx: LOOK_UP });
  },

  // The only one who rides: a white scooter, a box of orders behind a helmet as big as the rider.
  kurye(kit) {
    const [dark, jacket, box] = ["#1b1b1d", "#1a1c20", "#06c167"];
    for (const z of [0.2, -0.185]) {
      kit.ring(0.06, 0.028, dark, { y: 0.14, z, ry: Math.PI / 2 });
      kit.ball(0.04, "#c3c8d0", { y: 0.14, z });
    }
    kit.box(0.11, 0.03, 0.24, WHITE, { y: 0.14 });
    kit.add(ellipsoid(0.085, 0.085, 0.15), WHITE, { y: 0.245, z: -0.13 });
    kit.add(ellipsoid(0.07, 0.025, 0.11), dark, { y: 0.335, z: -0.09 });
    kit.box(0.16, 0.22, 0.03, WHITE, { y: 0.15, z: 0.125, rx: -0.22 });
    kit.cylinder(0.022, 0.022, 0.2, WHITE, { y: 0.3, z: 0.165, rx: -0.25 }, 12);
    kit.ball(0.05, WHITE, { y: 0.49, z: 0.13 });
    kit.ball(0.03, "#ffe9a6", { y: 0.46, z: 0.175 });
    kit.cylinder(0.014, 0.014, 0.3, dark, { x: 0.15, y: 0.5, z: 0.125, rz: Math.PI / 2 }, 10);
    kit.box(0.2, 0.16, 0.17, box, { y: 0.36, z: -0.27 });
    kit.box(0.21, 0.03, 0.18, jacket, { y: 0.52, z: -0.27 });
    kit.add(ellipsoid(0.07, 0.085, 0.06), jacket, { y: 0.42, z: -0.045 });
    for (const side of [-1, 1]) {
      limb(kit, 0.03, 0.16, jacket, side * 0.085, 0.455, -0.03, 0, 1.25);
      kit.ball(0.034, dark, { x: side * 0.1, y: 0.505, z: 0.125 });
      limb(kit, 0.036, 0.12, "#2b3140", side * 0.06, 0.33, -0.07, 0, 1.4);
      limb(kit, 0.032, 0.13, "#2b3140", side * 0.06, 0.2, 0.05);
      kit.add(ellipsoid(0.03, 0.022, 0.05), WHITE, { x: side * 0.06, y: 0.185, z: 0.075 });
    }
    kit.ball(0.145, WHITE, { y: 0.6, z: -0.03 });
    kit.add(ellipsoid(0.105, 0.05, 0.04), dark, { y: 0.6, z: 0.095 });
    kit.box(0.03, 0.012, 0.16, box, { y: 0.737, z: -0.11 });
  },

  // The dragon: a chunky black toy with folded wings, a long tail and green eyes, on the seat's colour.
  ejderha(kit) {
    const [hide, soft, wing, eye, glow] = ["#1c1f26", "#2a2f3a", "#14171c", "#9be564", "#59b7ff"];
    // Four stubby legs and paws on the base.
    for (const z of [0.085, -0.075]) {
      for (const side of [-1, 1]) {
        kit.cylinder(0.04, 0.052, 0.1, hide, { x: side * 0.1, y: 0.05, z }, 12);
        kit.add(ellipsoid(0.062, 0.03, 0.078), hide, { x: side * 0.1, y: 0.066, z: z + 0.022 });
      }
    }
    // Body and soft belly.
    kit.add(ellipsoid(0.155, 0.135, 0.235), hide, { y: 0.205, z: -0.025 });
    kit.add(ellipsoid(0.105, 0.09, 0.17), soft, { y: 0.175, z: 0.035 });
    // Tail sweeping back and up, with its fin and a glow.
    kit.cone(0.062, 0.32, hide, { y: 0.175, z: -0.2, rx: -Math.PI / 2 + 0.28 }, 14);
    kit.add(ellipsoid(0.075, 0.085, 0.022), hide, { y: 0.33, z: -0.5, rx: -0.3 });
    kit.add(ellipsoid(0.035, 0.045, 0.014), glow, { y: 0.33, z: -0.475, rx: -0.3 });
    // Folded wings and ears behind the shoulders.
    for (const side of [-1, 1]) {
      kit.add(ellipsoid(0.04, 0.17, 0.13), wing, { x: side * 0.16, y: 0.42, z: -0.11, rz: side * -0.45, rx: -0.3 });
      kit.cone(0.035, 0.16, hide, { x: side * 0.1, y: 0.44, z: 0.045, rx: -0.25, rz: side * -0.38 }, 10);
    }
    // Big head, snout, bright eyes and a small brow mark.
    kit.add(ellipsoid(0.16, 0.135, 0.16), hide, { y: 0.385, z: 0.135 });
    kit.add(ellipsoid(0.105, 0.082, 0.105), hide, { y: 0.345, z: 0.255 });
    kit.add(ellipsoid(0.03, 0.05, 0.016), glow, { y: 0.47, z: 0.175, rx: -0.5 });
    for (const side of [-1, 1]) {
      kit.ball(0.04, eye, { x: side * 0.08, y: 0.403, z: 0.232 });
      kit.add(ellipsoid(0.014, 0.036, 0.014), INK, { x: side * 0.08, y: 0.403, z: 0.267 });
      kit.add(ellipsoid(0.05, 0.035, 0.06), soft, { x: side * 0.16, y: 0.36, z: 0.11 });
      kit.ball(0.012, INK, { x: side * 0.035, y: 0.36, z: 0.345 });
    }
    // A few spines down the back of the neck.
    for (const [y, z] of [[0.32, 0.02], [0.3, -0.07], [0.275, -0.15]] as const) {
      kit.cone(0.028, 0.075, wing, { y, z, rx: -0.45 }, 8);
    }
  },
};

export const PAWN_BASE = 0.215;

export function character(pawn: number): BufferGeometry {
  const { id, color } = TURKIYE_PAWNS[pawn];
  const kit = new Kit();
  kit.cylinder(PAWN_BASE, PAWN_BASE, 0.018, CREAM, {}, 36);
  kit.cylinder(PAWN_BASE - 0.02, PAWN_BASE - 0.012, 0.035, color, { y: 0.018 }, 36);
  CHARACTERS[id](kit, color);
  return kit.build();
}
