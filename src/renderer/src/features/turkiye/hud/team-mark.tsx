import { TURKIYE_TEAMS } from "@shared/turkiye";

/** A crescent for Ay and a star for Yıldız, in the colour of the text around it. */
const SHAPES: Record<number, string> = {
  1: "M15.6 3.2a9 9 0 1 0 5.2 13.1 7.4 7.4 0 0 1-5.2-13.1Z",
  2: "m12 2.4 2.8 6.1 6.7.7-5 4.5 1.4 6.5L12 16.9l-5.9 3.3 1.4-6.5-5-4.5 6.7-.7L12 2.4Z",
};

export const teamName = (team: number): string => TURKIYE_TEAMS.find(({ id }) => id === team)?.name ?? "";

/** The emblem of a team; nothing for somebody who plays alone. Decoration: say
 *  the name of the team beside it or in the label of what it sits in. */
export function TeamMark({ team, size = 18 }: { team: number; size?: number }) {
  const shape = SHAPES[team];
  return shape ? (
    <svg className="tt-team" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={shape} />
    </svg>
  ) : null;
}
