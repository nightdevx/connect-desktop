import type { LoadFigures } from "./figures/types";

/** The one place that decides who stands on the board. Without a loader the
 *  simple pawns of characters.ts stay. */
export const loadFigures: LoadFigures | null = null;
