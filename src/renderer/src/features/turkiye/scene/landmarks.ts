// What stands on the four transport and the two energy places.
import { Group } from "three";
import type { Shared } from "./board";

export class LandmarksView {
  public readonly group = new Group();

  public constructor(shared: Shared) {
    void shared;
  }

  /** Called every frame while the board is on screen and motion is allowed. */
  public move(seconds: number): void {
    void seconds;
  }
}
