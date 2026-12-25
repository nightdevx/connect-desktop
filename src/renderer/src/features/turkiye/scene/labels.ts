// Text that faces the camera and keeps its size on screen whatever the zoom.
import { type PerspectiveCamera, Sprite, SpriteMaterial } from "three";
import { canvasTexture } from "./board";
import { canvas2d, setFont, writeLine } from "./palette";

/** Drawn at twice the size and scaled down: crisp at any device ratio. */
const OVERSAMPLE = 2;

export interface Viewport {
  width: number;
  height: number;
}

export class ScreenLabel {
  public readonly sprite: Sprite;
  public width = 1;
  public height = 1;

  public constructor() {
    this.sprite = new Sprite(
      new SpriteMaterial({
        sizeAttenuation: false,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        transparent: true,
      }),
    );
    this.sprite.renderOrder = 10;
  }

  public paint(canvas: HTMLCanvasElement, scale: number): void {
    this.sprite.material.map?.dispose();
    this.sprite.material.map = canvasTexture(canvas);
    this.sprite.material.needsUpdate = true;
    this.width = canvas.width / scale;
    this.height = canvas.height / scale;
  }

  /** Moves the label off its anchor by whole CSS pixels (y up). */
  public place(camera: PerspectiveCamera, view: Viewport, dx: number, dy: number): void {
    const unit = (2 * Math.tan((camera.fov * Math.PI) / 360)) / view.height;
    this.sprite.scale.set(this.width * unit, this.height * unit, 1);
    this.sprite.center.set(0.5 - dx / this.width, 0.5 - dy / this.height);
  }

  public dispose(): void {
    this.sprite.removeFromParent();
    this.sprite.material.map?.dispose();
    this.sprite.material.dispose();
    // All sprites share one geometry, which would otherwise remember this renderer.
    this.sprite.geometry.dispose();
  }
}

/** "+₺200" over a pawn. */
export function amountTag(text: string, gain: boolean, px: number): HTMLCanvasElement {
  const font = px * OVERSAMPLE;
  const [, probe] = canvas2d(1, 1);
  setFont(probe, font);
  const w = probe.measureText(text).width + font * 0.8;
  const h = font * 1.35;
  const [canvas, g] = canvas2d(w, h);
  g.fillStyle = gain ? "#1f7a4d" : "#b3362c";
  g.beginPath();
  g.roundRect(0, 0, w, h, h / 2);
  g.fill();
  g.fillStyle = "#ffffff";
  writeLine(g, text, w / 2, h * 0.5, w, font);
  return canvas;
}

export const LABEL_SCALE = OVERSAMPLE;
