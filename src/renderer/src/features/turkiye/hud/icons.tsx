import type { CSSProperties, ReactNode } from "react";

import { pawnOf, seatInk } from "./helpers";

/** Six busts in two colours: the mark itself, and the seat colour behind it for
 *  everything drawn on top ("cut"). A cut outline keeps overlapping parts apart. */
const PAWNS: Record<string, ReactNode> = {
  patron: (
    <>
      <path d="M1.500 24c0-4.600 4.200-6.500 10.500-6.500s10.500 1.900 10.500 6.500Z" />
      <path className="cut" d="M10.300 18.200h3.400l-.9 1.700 1.500 2.300L12 24l-2.300-1.800 1.500-2.300Z" />
      <ellipse className="edge" cx="12" cy="14" rx="7.600" ry="4.600" />
      <circle cx="12" cy="8.700" r="6.900" />
      <path className="line" d="M8.200 6.700c.6-.5 1.500-.6 2.200-.3M15.800 6.700c-.6-.5-1.500-.6-2.200-.3M8.700 11.800c1.900 1.700 4.700 1.700 6.600 0M8.300 15.900c2.200 1.200 5.200 1.200 7.400 0" />
      <path className="dot" d="M9.400 8.900h.01M14.600 8.900h.01" />
    </>
  ),
  muteahhit: (
    <>
      <path d="M3 24c0-4.300 3.300-6 9-6s9 1.700 9 6Z" />
      <path className="line" d="M8 18.700l1.600 5.300M16 18.700 14.400 24" />
      <circle className="edge" cx="12" cy="12.500" r="6" />
      <path className="line" d="M9.500 15.500c1.500 1.200 3.500 1.200 5 0" />
      <path className="dot" d="M9.700 12.700h.01M14.300 12.700h.01" />
      <path className="edge" d="M4.500 9.500C4.500 4 7.600 1 12 1s7.500 3 7.500 8.500h1.400a1.200 1.200 0 0 1 0 2.400H3.100a1.200 1.200 0 0 1 0-2.400Z" />
      <path className="line" d="M9.700 3v4.500M14.300 3v4.500" />
    </>
  ),
  esnaf: (
    <>
      <path className="edge" d="M3 24c0-4.300 3.300-6 9-6s9 1.700 9 6Z" />
      <path className="line" d="M7.300 18.700V24M16.700 18.700V24M7.300 21.800h9.400" />
      <circle className="edge" cx="5.300" cy="10" r="2" />
      <circle className="edge" cx="18.700" cy="10" r="2" />
      <ellipse className="edge" cx="12" cy="9.800" rx="6.500" ry="7.600" />
      <path className="dot" d="M9.500 8.500h.01M14.500 8.500h.01" />
      <path className="cut" d="M12 11.600c1.700-1.200 3.600-.6 5.400 1.200-1.800 1.900-3.900 1.900-5.400.7-1.500 1.200-3.600 1.200-5.400-.7 1.800-1.800 3.700-2.400 5.400-1.200Z" />
      <path className="edge" d="M15.700 8.600 21 1.700l2.200 1.700-5.300 6.900-2.700.9Z" />
    </>
  ),
  girisimci: (
    <>
      <path d="M2.500 24c0-5 3.500-7.500 9.500-7.500s9.500 2.500 9.500 7.500Z" />
      <path className="line" d="M6.300 18.200c1 2.300 3 3.300 5.700 3.300s4.700-1 5.700-3.300M10 21.600V24M14 21.600V24" />
      <path className="edge" d="M5.800 11C4.300 5.500 7 2.300 11 2.600c1-1.700 3.400-2.300 5.300-1.300-.8.300-1.300.8-1.500 1.500 3 1 4.400 3.900 3.400 8.200 0 4.200-2.500 7.300-6.200 7.300S5.800 15.200 5.800 11Z" />
      <path className="line" d="M10 16c1.300.9 2.700.9 4 0" />
      <circle className="edge" cx="7.800" cy="10.500" r="3.800" />
      <circle className="edge" cx="16.200" cy="10.500" r="3.800" />
      <path className="dot" d="M8.500 10.700h.01M15.500 10.700h.01" />
    </>
  ),
  emlakci: (
    <>
      <path d="M2.500 24c0-4.300 2.900-6 8-6s8 1.700 8 6Z" />
      <path className="line" d="M7.700 18.500l2.800 3.700 2.800-3.700" />
      <circle cx="10.500" cy="3.700" r="3.200" />
      <path className="edge" d="M10.500 5.300c4 0 6.300 2.600 6.300 6.300s-2.500 6.900-6.300 6.900-6.300-3.200-6.300-6.900 2.300-6.300 6.300-6.300Z" />
      <path className="line" d="M4.900 11c3.200-.2 5.300-1.200 6.600-3 .8 1.600 2.300 2.700 4.600 3M8.700 15.300c1.100.9 2.500.9 3.600 0" />
      <path className="dot" d="M8.200 12.800h.01M12.800 12.800h.01" />
      <path className="edge" fillRule="evenodd" d="M20 7.300a3.500 3.500 0 0 1 1.200 6.800V22h-4v-2.200h1.600v-1.300h-1.600v-2h1.600v-2.400A3.500 3.500 0 0 1 20 7.300Zm0 2.200a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600Z" />
    </>
  ),
  mudur: (
    <>
      <path d="M12 .8c2.300 0 4 .9 5 2.300 2.600.3 4.200 2.200 4 4.600 1.800 1.500 2.100 4 .8 5.900.4 2.700-1.500 4.700-4.200 4.700H6.400c-2.700 0-4.600-2-4.200-4.700-1.300-1.900-1-4.400.8-5.900-.2-2.400 1.400-4.300 4-4.600 1-1.400 2.700-2.300 5-2.300Z" />
      <path className="edge" d="M3.500 24c0-3.600 3-5 8.500-5s8.500 1.400 8.500 5Z" />
      <path className="edge" d="M12 5.800c3.500 0 5.600 2.300 5.600 6 0 4.200-2.400 7.300-5.600 7.300s-5.600-3.100-5.600-7.300c0-3.700 2.100-6 5.600-6Z" />
      <path className="cut" d="M5.300 8.700h13.400v1.800c0 2.200-1.200 3.400-3.200 3.400-1.900 0-2.900-1.200-3.100-3h-.8c-.2 1.800-1.200 3-3.100 3-2 0-3.200-1.200-3.200-3.400Z" />
      <path className="cut" d="M9.900 16l1.300-.6.8.3.8-.3 1.300.6c-1 1.500-3.200 1.500-4.200 0Z" />
    </>
  ),
};

export function PawnMark({ seat, size = 24, cut }: { seat: number; size?: number; cut?: string }) {
  // Dark marks on the orange seat would turn the face into a shadow, so there
  // the face stays white and the drawing on it goes dark.
  const inked = cut === undefined && seatInk(seat) !== "#fff";
  return (
    <svg
      className="tth-pawn"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      style={
        {
          "--tth-cut": cut ?? (inked ? seatInk(seat) : pawnOf(seat).color),
          color: inked ? "#fff" : undefined,
        } as CSSProperties
      }
    >
      {PAWNS[pawnOf(seat).id]}
    </svg>
  );
}

/** The pawn on its seat colour: the short way to say "who". */
export function SeatBadge({ seat, size = 24 }: { seat: number; size?: number }) {
  return (
    <span
      className="tth-badge"
      style={{ width: size, height: size, background: pawnOf(seat).color, color: seatInk(seat) }}
    >
      <PawnMark seat={seat} size={Math.round(size * 0.92)} />
    </span>
  );
}

const LINES = {
  close: "M6 6l12 12M18 6 6 18",
  swap: "M4 8.500h14M14 4.500l4 4-4 4M20 15.500H6M10 11.500l-4 4 4 4",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  back: "M14.500 5.500 8 12l6.500 6.500",
  help: "M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.700h.01",
  door: "M14 4H6v16h8M11 12h9M16.500 8.500 20 12l-3.500 3.500",
} as const;

export function Icon({ name, size = 20 }: { name: keyof typeof LINES; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        d={LINES[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 1-4 houses or one hotel, as they stand on the board. */
export function Houses({ level }: { level: number }) {
  if (level === 0) return null;
  const hotel = level === 5;
  return (
    <span className="tth-houses" role="img" aria-label={hotel ? "Otel" : `${level} ev`}>
      {Array.from({ length: hotel ? 1 : level }, (_, index) => (
        <svg key={index} viewBox="0 0 12 12" width={hotel ? 16 : 12} height={hotel ? 16 : 12}>
          <path
            d={hotel ? "M2 1h8v10H7V8H5v3H2V1Zm2 2v1.200h1.300V3H4Zm2.700 0v1.200H8V3H6.700Z" : "M6 1l5 4.500H9.800V11H2.200V5.500H1L6 1Z"}
            fill="currentColor"
            fillRule="evenodd"
          />
        </svg>
      ))}
    </span>
  );
}
