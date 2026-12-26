// How the players pose behind the start screen: a wedge that opens away from the
// camera, its point on the first corner, so that every face shows.
import { type PawnSlot, tileRect } from "./layout";

// The seventh, the courier, is the shortest: he parks in front of the point, where the board still has room.
// The eighth, the dragon, crouches beside him in front, on the side away from the panel.
const SPOTS = [[-0.25, 0.2], [0.25, 0.2], [-0.66, -0.2], [0.7, -0.18], [-1.04, -0.66], [1.13, -0.6], [0, 0.6], [0.56, 0.88]];

/** Square to a camera turned by `turn`. */
export function menuSlot(_count: number, index: number, turn: number): PawnSlot {
  const { x, z } = tileRect(0);
  const [across, near] = SPOTS[index % SPOTS.length];
  return {
    x: x + 0.08 + Math.cos(turn) * across + Math.sin(turn) * near,
    z: z - 0.06 - Math.sin(turn) * across + Math.cos(turn) * near,
    scale: 1.06,
  };
}
