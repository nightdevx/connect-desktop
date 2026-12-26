import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  LatheGeometry,
  Matrix4,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export interface Place {
  x?: number;
  /** The BOTTOM of the part. */
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  /** How much bigger than made. */
  size?: number;
}

const matrix = (at: Place): Matrix4 =>
  new Matrix4()
    .makeRotationFromEuler(new Euler(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0))
    .scale(new Vector3().setScalar(at.size ?? 1))
    .setPosition(at.x ?? 0, at.y ?? 0, at.z ?? 0);

/** Collects coloured parts and bakes them into one geometry: one model, one draw. */
export class Kit {
  private readonly parts: BufferGeometry[] = [];

  /** Takes over `source` and frees it. */
  public add(source: BufferGeometry, color: string, at: Place = {}, faceted = false): this {
    const part = source.index === null ? source : source.toNonIndexed();
    if (part !== source) {
      source.dispose();
    }
    part.deleteAttribute("uv");
    if (faceted) {
      part.computeVertexNormals();
    }
    part.applyMatrix4(matrix(at));
    const { r, g, b } = new Color(color);
    const colors = new Float32Array(part.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) {
      colors.set([r, g, b], i);
    }
    part.setAttribute("color", new BufferAttribute(colors, 3));
    this.parts.push(part);
    return this;
  }

  public box(w: number, h: number, d: number, color: string, at?: Place): this {
    return this.add(new BoxGeometry(w, h, d).translate(0, h / 2, 0), color, at);
  }

  public cylinder(top: number, bottom: number, h: number, color: string, at?: Place, segments = 24): this {
    return this.add(new CylinderGeometry(top, bottom, h, segments).translate(0, h / 2, 0), color, at);
  }

  public cone(r: number, h: number, color: string, at?: Place, segments = 24, faceted = false): this {
    return this.add(new ConeGeometry(r, h, segments).translate(0, h / 2, 0), color, at, faceted);
  }

  public ball(r: number, color: string, at?: Place, squash = 1): this {
    return this.add(new SphereGeometry(r, 18, 12).scale(1, squash, 1), color, at);
  }

  public ring(r: number, tube: number, color: string, at?: Place, arc = Math.PI * 2): this {
    return this.add(new TorusGeometry(r, tube, 10, 28, arc), color, at);
  }

  public lathe(profile: [number, number][], color: string, at?: Place): this {
    return this.add(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 28), color, at);
  }

  /** Gable roof whose ridge runs along z. */
  public roof(w: number, h: number, d: number, color: string, at: Place = {}): this {
    const cone = new CylinderGeometry(1, 1, d, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI);
    // A three-sided prism; stretch its triangle to the asked width and height.
    cone.computeBoundingBox();
    const box = cone.boundingBox;
    if (box !== null) {
      cone.translate(0, -box.min.y, 0);
      cone.scale(w / (box.max.x - box.min.x), h / (box.max.y - box.min.y), 1);
    }
    return this.add(cone, color, at, true);
  }

  /** Takes over the parts of another kit, moved as a whole. */
  public join(kit: Kit, at: Place): this {
    const move = matrix(at);
    this.parts.push(...kit.parts.map((part) => part.applyMatrix4(move)));
    return this;
  }

  public build(): BufferGeometry {
    const merged = mergeGeometries(this.parts);
    for (const part of this.parts) {
      part.dispose();
    }
    return merged;
  }
}
