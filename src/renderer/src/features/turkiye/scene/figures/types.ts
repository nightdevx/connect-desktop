// What the board needs from the six animated players. Models and clips are made
// in Blender; the board only places, turns and directs them.

import type { Object3D } from "three";

export type FigureClip = "idle" | "walk" | "cheer" | "sad" | "stuck" | "wave" | "win" | "lose";

export interface Figure {
  /** Feet at y=0, facing +Z, about 1 unit tall, standing on its base in the seat colour. */
  object: Object3D;
  /** Fades over to the clip. Resolves when a clip that does not loop has ended,
   *  or as soon as another one takes over. idle, walk, stuck and win loop by default. */
  play: (clip: FigureClip, options?: { loop?: boolean }) => Promise<void>;
  /** Moves the animation on; the board calls it with the time since its last frame. */
  update: (seconds: number) => void;
  /** One still, sensible pose for people who switched animations off. */
  still: (clip: FigureClip) => void;
  dispose: () => void;
}

/** One figure per seat, in the order of TURKIYE_PAWNS. */
export type LoadFigures = (seats: number) => Promise<Figure[]>;
