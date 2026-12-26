// What the board needs from the eight animated players: models and clips are made
// in Blender; the board only places, turns and directs them.

import type { Object3D, Vector3 } from "three";

/** takeoff and land: only a figure with `wings` has them. */
export type FigureClip =
  | "idle" | "walk" | "wave" | "throw" | "cheer" | "sad" | "stuck" | "fly" | "win" | "lose" | "takeoff" | "land";

export interface Figure {
  /** Feet at y=0, facing +Z, about 1 unit tall, standing on its base in the seat colour. */
  object: Object3D;
  /** Fades over to the clip. Resolves when a clip that does not loop has ended,
   *  or as soon as another one takes over. idle, walk, stuck, fly and win loop by default. */
  play: (clip: FigureClip, options?: { loop?: boolean }) => Promise<void>;
  /** Moves the animation on; the board calls it with the time since its last frame. */
  update: (seconds: number) => void;
  /** One still, sensible pose for people who switched animations off. */
  still: (clip: FigureClip) => void;
  /** Paints the stand in the colour of the pawn, where the model leaves it to the game. */
  paint?: (color: string) => void;
  /** Only where the model has a takeoff and a land that meet its fly: the seconds
   *  its takeoff, one beat of its fly and its land are drawn. Such a figure goes
   *  a long way by air. */
  wings?: { takeoff: number; beat: number; land: number };
  /** Rolls it about the way it faces, in radians, positive to its right; its
   *  stand stays flat. By air it leans into a turn. */
  lean?: (angle: number) => void;
  /** Its stand stays at this place of the world while the figure flies off;
   *  null: under it again. */
  leave?: (at: Vector3 | null) => void;
  dispose: () => void;
}

/** All of them, in the order of TURKIYE_PAWNS. */
export type LoadFigures = () => Promise<Figure[]>;
