import type { ReactNode } from "react";

import { pawnOf, seatInk } from "./helpers";

/** One flat shape each; holes are cut with even-odd so any seat colour shows. */
const PAWNS: Record<string, ReactNode> = {
  cay: (
    <path d="M7 2.5h10c0 3.2-1.9 4.6-1.9 6.8 0 2.700 2.100 4 2.100 6.600 0 1.500-.6 2.600-1.500 3.600H8.300c-.9-1-1.500-2.100-1.500-3.600 0-2.600 2.100-3.900 2.100-6.600C8.900 7.100 7 5.700 7 2.500Zm1.900 1.600c.3 1.100 1 2 1.400 3h3.400c.4-1 1.100-1.900 1.400-3H8.900ZM4 20.500h16c-.6 1.100-1.700 1.600-3 1.600H7c-1.300 0-2.400-.5-3-1.600Z" />
  ),
  simit: (
    <path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 6.300a3.700 3.700 0 1 0 0 7.400 3.700 3.700 0 0 0 0-7.400Zm-1.200-4.100 1.900.5-.3 1.100-1.900-.5.3-1.100Zm6 2 1.200 1.500-.9.700-1.200-1.500.9-.7Zm2.200 5.300.1 1.900-1.200.1-.1-1.900 1.200-.1Zm-2.700 5.500.8.800-1.300 1.400-.9-.8 1.400-1.400Zm-6 2 1.900.4-.2 1.200-1.900-.5.2-1.100Zm-4-3.800 1 1.600-1 .7-1-1.700 1-.6ZM4.900 9.800l1.100.3-.4 1.900-1.200-.3.500-1.900Zm2.700-4.200.8.900L7 7.800l-.8-.9 1.400-1.300Z" />
  ),
  tramvay: (
    <path d="M8 1.500h8V3h-3.200v1.500H16a3 3 0 0 1 3 3V16a3 3 0 0 1-2 2.800l1.700 2.700h-2.300L15 19H9l-1.400 2.500H5.300L7 18.800A3 3 0 0 1 5 16V7.500a3 3 0 0 1 3-3h3.200V3H8V1.500ZM7.200 7.700v4.600h9.600V7.700H7.200Zm1.600 6.600a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600Zm6.400 0a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600Z" />
  ),
  nazar: (
    <path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 3.200a6.800 6.800 0 1 0 0 13.600 6.800 6.800 0 0 0 0-13.600Zm0 2a4.800 4.800 0 1 1 0 9.600 4.800 4.800 0 0 1 0-9.600Zm0 2.600a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400Z" />
  ),
  kedi: (
    <path d="M4 3.200 8.700 6a10.300 10.300 0 0 1 6.600 0L20 3.200c.6 2.700.7 5 .3 7 .5 1 .7 2 .7 3.100 0 4.500-4 7.700-9 7.700s-9-3.200-9-7.700c0-1.100.2-2.100.7-3.100-.4-2-.3-4.300.3-7Zm4.300 8.300a1.400 1.700 0 1 0 0 3.400 1.400 1.700 0 0 0 0-3.400Zm7.400 0a1.400 1.700 0 1 0 0 3.400 1.400 1.700 0 0 0 0-3.400ZM10.400 16l1.600 1.700 1.600-1.700h-3.200Z" />
  ),
  cezve: (
    <path d="M3 7h11.500l-.8 3.200 7.700-4.600 1.100 1.900-8.900 5.300c.8 1.100 1.200 2.300 1.200 3.700 0 1.900-.7 3.400-2 4.500H5.300a5.700 5.700 0 0 1-2-4.500c0-2 .9-3.500 1.900-5L3 7Zm3.500 2 .7 2.200h4.400l.6-2.200H6.500ZM6 2.500h1.600c0 1.100.8 1.300.8 2.500h-1.600C6.800 4 6 3.700 6 2.500Zm3.700 0h1.600c0 1.100.8 1.300.8 2.500h-1.600c0-1-.8-1.300-.8-2.500Z" />
  ),
};

export function PawnMark({ seat, size = 24 }: { seat: number; size?: number }) {
  return (
    <svg className="tth-pawn" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <g fill="currentColor" fillRule="evenodd">
        {PAWNS[pawnOf(seat).id]}
      </g>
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
      <PawnMark seat={seat} size={Math.round(size * 0.72)} />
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
