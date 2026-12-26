// The eight animated players: model and clips of each in one GLB, made in Blender.
import {
  type AnimationAction,
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  Mesh,
  type Object3D,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { TURKIYE_PAWNS } from "@shared/turkiye";
import ejderha from "@/assets/turkiye/ejderha.glb?url";
import emlakci from "@/assets/turkiye/emlakci.glb?url";
import esnaf from "@/assets/turkiye/esnaf.glb?url";
import girisimci from "@/assets/turkiye/girisimci.glb?url";
import kurye from "@/assets/turkiye/kurye.glb?url";
import mudur from "@/assets/turkiye/mudur.glb?url";
import muteahhit from "@/assets/turkiye/muteahhit.glb?url";
import patron from "@/assets/turkiye/patron.glb?url";
import { clamp, easeInOut } from "../motion";
import type { Figure, FigureClip, LoadFigures } from "./types";

const MODELS: Record<(typeof TURKIYE_PAWNS)[number]["id"], string> = {
  patron, muteahhit, esnaf, girisimci, emlakci, mudur, kurye, ejderha,
};

/** Board units per unit of a model drawn about a person's size. */
const FIGURE_SCALE = 0.98;
/** How far the people come down so that all eight stand at a like size. */
const PERSON = 0.86;
/** How much bigger than drawn each figure stands. The dragon is a low, long
 *  creature on all fours, so it grows to stand beside the people. */
const SIZES: Record<(typeof TURKIYE_PAWNS)[number]["id"], number> = {
  patron: PERSON, muteahhit: PERSON, esnaf: PERSON, girisimci: PERSON,
  emlakci: PERSON, mudur: PERSON, kurye: PERSON, ejderha: 2,
};

/** These go on until something else takes over. */
const LOOPS: ReadonlySet<FigureClip> = new Set<FigureClip>(["idle", "walk", "stuck", "fly", "win"]);

/** Seconds in which one clip passes into the next. */
const FADE = 0.18;

/** The part of each clip that says most when nothing moves. */
const STILL: Record<FigureClip, number> = {
  idle: 0, walk: 0, wave: 0.5, throw: 0.3, cheer: 0.45, sad: 0.5, stuck: 0.25, fly: 0.5, win: 0.4, lose: 1,
  takeoff: 0.7, land: 0.3,
};

class Player implements Figure {
  public readonly object: Object3D;
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<FigureClip, AnimationAction[]>();
  private now: AnimationAction | null = null;
  /** Clips on their way out, with the share each had when the new one began. */
  private leaving: { action: AnimationAction; share: number }[] = [];
  private fade = 1;
  /** Settles the promise of the clip that plays. */
  private settle: (() => void) | null = null;
  /** The bone of a stand that is part of its model (the dragon's), and how
   *  much it is turned back so that the stand keeps the people's size. */
  private stand: Object3D | null = null;
  private readonly standSize: number;
  /** Where in the world the stand stays while the figure is away from it. */
  private left: Vector3 | null = null;
  public readonly wings?: Figure["wings"];

  public constructor(private readonly model: GLTF, private readonly seat: number) {
    const { id } = TURKIYE_PAWNS[seat]!;
    const drawn = (clip: FigureClip): number | undefined => model.animations.find(({ name }) => name === clip)?.duration;
    const [takeoff, beat, land] = [drawn("takeoff"), drawn("fly"), drawn("land")];
    if (takeoff !== undefined && beat !== undefined && land !== undefined) {
      this.wings = { takeoff, beat, land };
    }
    this.object = model.scene;
    this.object.scale.setScalar(FIGURE_SCALE * SIZES[id]);
    this.standSize = PERSON / SIZES[id];
    this.mixer = new AnimationMixer(this.object);
    this.object.traverse((part) => {
      if (part instanceof SkinnedMesh) {
        // Measuring it would go through every point; it only has to hold every clip.
        part.boundingSphere = new Sphere(new Vector3(0, 0.55, 0), 1.2);
      }
      if (part instanceof SkinnedMesh && part.material.name === "taban") {
        this.stand = part.skeleton.bones.find((bone) => bone.name === "base") ?? null;
        // It may stand far from the figure, outside the sphere above.
        part.frustumCulled = false;
      }
    });
    this.keepStand();
  }

  /** After the clip has posed the bones: the stand stays with the people, flat,
   *  and where it was left. Its bone hangs unturned and unmoved under the model,
   *  so it only turns and goes back. */
  private keepStand(): void {
    const { stand, left } = this;
    if (stand === null) {
      return;
    }
    stand.scale.setScalar(this.standSize);
    stand.rotation.set(0, 0, -this.object.rotation.z);
    stand.position.set(0, 0, 0);
    if (left !== null) {
      this.object.updateWorldMatrix(true, false);
      this.object.worldToLocal(stand.position.copy(left));
    }
  }

  public lean(angle: number): void {
    this.object.rotation.z = angle;
    this.keepStand();
  }

  public leave(at: Vector3 | null): void {
    this.left = at;
    this.keepStand();
  }

  public play(clip: FigureClip, options?: { loop?: boolean }): Promise<void> {
    this.end();
    const loop = options?.loop ?? LOOPS.has(clip);
    const going = this.now;
    if (!loop || going?.getClip().name !== clip) {
      const next = this.spare(clip);
      const first = going === null;
      if (going !== null) {
        this.leaving.push({ action: going, share: 0 });
        for (const old of this.leaving) {
          old.share = old.action.getEffectiveWeight();
        }
      }
      this.fade = first ? 1 : 0;
      next.reset().setLoop(loop ? LoopRepeat : LoopOnce, Infinity).play();
      next.clampWhenFinished = true;
      next.setEffectiveWeight(first ? 1 : 0);
      if (first) {
        // Those who share a tile must not breathe as one.
        next.time = ((this.seat * 0.37) % 1) * next.getClip().duration;
      }
      this.now = next;
    }
    return new Promise((resolve) => {
      this.settle = resolve;
    });
  }

  public update(seconds: number): void {
    const { now } = this;
    if (now === null) {
      return;
    }
    if (this.fade < 1) {
      this.fade = clamp(this.fade + seconds / FADE, 0, 1);
      const left = 1 - easeInOut(this.fade);
      for (const { action, share } of this.leaving) {
        action.setEffectiveWeight(share * left);
      }
      now.setEffectiveWeight(1 - left);
      if (this.fade === 1) {
        this.leaving.forEach(({ action }) => action.stop());
        this.leaving = [];
      }
    }
    this.mixer.update(seconds);
    this.keepStand();
    if (now.loop === LoopOnce && now.time >= now.getClip().duration) {
      this.end();
    }
  }

  public still(clip: FigureClip): void {
    this.end();
    this.mixer.stopAllAction();
    this.leaving = [];
    this.fade = 1;
    const action = this.spare(clip).reset().play();
    action.setEffectiveWeight(1);
    action.time = STILL[clip] * action.getClip().duration;
    this.mixer.update(0);
    this.keepStand();
    this.now = action;
  }

  public dispose(): void {
    this.end();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
    this.object.traverse((part) => {
      if (part instanceof SkinnedMesh) {
        part.skeleton.dispose();
      }
      if (part instanceof Mesh) {
        part.geometry.dispose();
        part.material.dispose();
      }
    });
  }

  /** The stand takes the colour of the seat it is at. */
  public paint(color: string): void {
    this.object.traverse((part) => {
      if (part instanceof Mesh && (part.material.name === "stand" || part.material.name === "taban")) {
        part.material.color.set(color);
      }
    });
  }

  private end(): void {
    this.settle?.();
    this.settle = null;
  }

  /** A clip asked for again while it still shows passes into its own beginning:
   *  that takes a second copy of it. */
  private spare(clip: FigureClip): AnimationAction {
    const own = this.actions.get(clip) ?? [];
    this.actions.set(clip, own);
    let action = own.find((one) => one !== this.now && !this.leaving.some((old) => old.action === one));
    if (action === undefined) {
      const drawn = this.model.animations.find(({ name }) => name === clip);
      if (drawn === undefined) {
        throw new Error(`figure ${String(this.seat)} has no clip ${clip}`);
      }
      action = this.mixer.clipAction(own.length === 0 ? drawn : drawn.clone());
      own.push(action);
    }
    return action;
  }
}

export const loadFigures: LoadFigures = async () => {
  const loader = new GLTFLoader();
  const models = await Promise.all(TURKIYE_PAWNS.map(({ id }) => loader.loadAsync(MODELS[id])));
  return models.map((model, seat) => new Player(model, seat));
};
