// The two dice show the same number: light, sparks and the word over the tray.
import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from "three";
import { canvasTexture } from "./board";
import type { CameraRig } from "./camera";
import { LABEL_SCALE, ScreenLabel, type Viewport } from "./labels";
import { clamp, easeInOut, easeOut, lerp, pop, steady } from "./motion";
import { PALETTE, canvas2d, setFont } from "./palette";

/** How long all of it is on screen, and after how much of that the game goes on. */
export const DOUBLE_MS = 1600;
export const DOUBLE_HOLD = 1340;

const SPARKS = 72;
/** CSS pixels the word keeps clear of: the view buttons, the players, the dock. */
const EDGE = { side: 72, top: 96, bottom: 150 };
const SIGN = { blue: "#0b4ea2", deep: "#083b7c", red: "#b3261e", dark: "#7d1510", paper: "#fffaf0", go: "#ffc928" };

function star(): ShapeGeometry {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const reach = i % 2 === 0 ? 0.15 : 0.068;
    return new Vector2(Math.cos(angle) * reach, Math.sin(angle) * reach);
  });
  return new ShapeGeometry(new Shape(points));
}

/** A soft picture that lies on the water; `stops` run from its middle outwards. */
function light(stops: [number, string][]): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const [canvas, g] = canvas2d(256, 256);
  const fill = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([at, color]) => fill.addColorStop(at, color));
  g.fillStyle = fill;
  g.fillRect(0, 0, 256, 256);
  const mesh = new Mesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      map: canvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.visible = false;
  return mesh;
}

/** A small road sign: blue with yellow letters for luck, red for Trafik. */
function sign(text: string, warning: boolean, px: number): HTMLCanvasElement {
  const font = px * LABEL_SCALE;
  const [, probe] = canvas2d(1, 1);
  setFont(probe, font);
  const rim = font * 0.09;
  const w = probe.measureText(text).width + font * 0.95;
  const h = font * 1.5;
  const shadow = font * 0.12;
  const [canvas, g] = canvas2d(w, h + shadow);
  const plate = (inset: number, y: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(inset, y + inset, w - inset * 2, h - inset * 2, font * 0.3 - inset * 0.8);
    g.fill();
  };
  plate(0, shadow, warning ? SIGN.dark : SIGN.deep);
  plate(0, 0, warning ? SIGN.red : SIGN.blue);
  plate(rim, 0, SIGN.paper);
  plate(rim * 1.75, 0, warning ? SIGN.red : SIGN.blue);
  setFont(g, font);
  g.textAlign = "center";
  g.fillStyle = warning ? SIGN.paper : SIGN.go;
  // Ç hangs below the line and ! stands above it: this centres the capitals.
  g.fillText(text, w / 2, h * 0.5 + font * 0.34);
  return canvas;
}

export class DoublesView {
  public readonly group = new Group();
  private readonly sparks: InstancedMesh;
  private readonly halo = light([[0, "rgb(255 190 50 / 0.5)"], [0.3, "rgb(255 190 50 / 0.6)"], [0.42, "rgb(255 204 70 / 0.95)"], [0.7, "rgb(255 190 50 / 0.32)"], [1, "rgb(255 180 40 / 0)"]]);
  private readonly rings = [0, 1].map(() =>
    light([[0.62, "rgb(255 201 40 / 0)"], [0.86, "rgb(255 201 40 / 0.9)"], [0.91, "rgb(255 244 205 / 1)"], [0.95, "rgb(255 201 40 / 0.9)"], [1, "rgb(255 201 40 / 0)"]]));
  private readonly matrix = new Matrix4();

  public constructor(private readonly at: Vector3) {
    this.sparks = new InstancedMesh(star(), new MeshBasicMaterial({ toneMapped: false }), SPARKS);
    const colors = [PALETTE.gold, "#fff3c4", PALETTE.gold, "#ffffff"];
    for (let i = 0; i < SPARKS; i += 1) {
      this.sparks.setColorAt(i, new Color(colors[i % colors.length]));
    }
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    for (const mesh of [this.halo, ...this.rings]) {
      mesh.position.copy(at).setY(0.13);
    }
    this.group.add(this.halo, ...this.rings, this.sparks);
  }

  /** The `count`th double in a row; `t` runs through DOUBLE_MS. `calm` leaves
   *  only the light and the word. */
  public show(count: number, calm: boolean, rig: CameraRig, view: Viewport): (t: number) => void {
    const warning = count >= 3;
    const word = this.word(count, rig, view, calm);
    const burst = calm || warning ? 0 : count === 1 ? 44 : SPARKS;
    this.halo.material.color.set(warning ? "#ff5a3a" : "#ffffff");
    return (t) => {
      const ms = t * DOUBLE_MS;
      const over = t === 1;
      word(ms, over);
      this.halo.visible = !over;
      this.halo.material.opacity = clamp(ms / 120, 0, 1) * clamp((DOUBLE_MS - ms) / 500, 0, 1);
      this.halo.scale.setScalar(warning ? 2.6 : 3.2);
      this.rings.forEach((ring, i) => {
        const own = clamp((ms - 60 - i * 260) / 620, 0, 1);
        ring.visible = burst > 0 && i < count && own > 0 && own < 1;
        ring.scale.setScalar(lerp(1.2, 4.6, easeOut(own)));
        ring.material.opacity = 1 - own;
      });
      this.sparks.visible = burst > 0 && !over;
      if (this.sparks.visible) {
        this.fly(ms, burst, rig.camera);
      }
    };
  }

  private fly(ms: number, burst: number, camera: PerspectiveCamera): void {
    const at = new Vector3();
    const turn = new Quaternion();
    const roll = new Quaternion();
    const size = new Vector3();
    const ahead = new Vector3(0, 0, 1);
    for (let i = 0; i < SPARKS; i += 1) {
      const own = i < burst ? clamp((ms - 70 - steady(i + 4) * 170) / (820 + steady(i + 8) * 420), 0, 1) : 0;
      const angle = (i * 2.4) + steady(i);
      const reach = 0.25 + (0.5 + steady(i + 30) * 1.7) * easeOut(own);
      at.set(
        this.at.x + Math.cos(angle) * reach,
        0.3 + 4 * own * (1.08 - own) * (0.7 + 1.5 * steady(i + 60)),
        this.at.z + Math.sin(angle) * reach,
      );
      // They always face the players: a star seen from its edge is nothing.
      turn.copy(camera.quaternion).multiply(roll.setFromAxisAngle(ahead, own * 5 + i));
      size.setScalar(own <= 0 || own >= 1 ? 0.0001 : (0.6 + steady(i + 12) * 0.9) * clamp((1 - own) * 3, 0, 1));
      this.sparks.setMatrixAt(i, this.matrix.compose(at, turn, size));
    }
    this.sparks.instanceMatrix.needsUpdate = true;
  }

  private word(
    count: number, { camera, room }: CameraRig, view: Viewport, calm: boolean,
  ): (ms: number, over: boolean) => void {
    const warning = count >= 3;
    const label = new ScreenLabel();
    const px = clamp(view.height * (warning ? 0.066 : 0.094), 42, 132);
    const text = warning ? "3. çift! Trafik’e" : count === 2 ? "2. çift!" : "Çift!";
    label.paint(sign(text, warning, px), LABEL_SCALE);
    label.sprite.renderOrder = 30;
    label.sprite.frustumCulled = false;
    this.group.add(label.sprite);
    const spot = new Vector3();
    return (ms, over) => {
      if (over) {
        label.dispose();
        return;
      }
      // Right above the tray, or as near to it as the picture allows.
      spot.set(this.at.x, 0.95, this.at.z - 0.6).applyMatrix4(camera.matrixWorldInverse);
      const behind = spot.z > -0.5;
      spot.applyMatrix4(camera.projectionMatrix);
      const [w, h] = [label.width / 2, label.height / 2];
      const x = clamp(
        (behind ? 0.5 : (spot.x + 1) / 2) * view.width,
        EDGE.side + w,
        view.width - Math.max(EDGE.side, room.right + 12) - w,
      );
      const y = clamp(
        (behind ? 0.5 : (1 - spot.y) / 2) * view.height - h,
        EDGE.top + h,
        view.height - Math.max(EDGE.bottom, room.bottom + 12) - h,
      );
      label.sprite.position.set((x / view.width) * 2 - 1, 1 - (y / view.height) * 2, 0.5).unproject(camera);
      label.place(camera, view, 0, 0);
      const grow = calm ? 1 : pop(clamp((ms - 40) / 300, 0, 1));
      const leave = easeInOut(clamp((ms - DOUBLE_HOLD) / (DOUBLE_MS - DOUBLE_HOLD), 0, 1));
      label.sprite.scale.multiplyScalar(Math.max(0.001, grow * (calm ? 1 : 1 - leave * 0.25)));
      label.sprite.material.opacity = clamp((ms - (calm ? 0 : 40)) / 90, 0, 1) * (1 - leave);
      if (!calm) {
        // Warning signs shake; the other one swings in and comes to rest.
        const rest = clamp(1 - ms / 620, 0, 1);
        label.sprite.material.rotation = (warning ? Math.sin(ms * 0.045) * 0.06 : Math.sin(ms * 0.016) * 0.14) * rest;
      }
    };
  }
}
