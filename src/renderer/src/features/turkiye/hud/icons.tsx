import emlakci from "@/assets/turkiye/emlakci.webp";
import esnaf from "@/assets/turkiye/esnaf.webp";
import girisimci from "@/assets/turkiye/girisimci.webp";
import mudur from "@/assets/turkiye/mudur.webp";
import muteahhit from "@/assets/turkiye/muteahhit.webp";
import patron from "@/assets/turkiye/patron.webp";
import { useContext } from "react";
import { OWN_FIGURE } from "@shared/picture-urls";
import { pawnOf } from "./helpers";
import { OwnSeat } from "./own-seat";

/** Head and shoulders of the figures on the board, on a transparent ground. */
const PORTRAITS: Record<ReturnType<typeof pawnOf>["id"], string> = {
  patron, muteahhit, esnaf, girisimci, emlakci, mudur,
};

export function PawnMark({ seat, size = 24 }: { seat: number; size?: number }) {
  const own = useContext(OwnSeat);
  return (
    <img
      className="tth-pawn"
      src={seat === own ? OWN_FIGURE.portrait : PORTRAITS[pawnOf(seat).id]}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  );
}

/** The pawn on its seat colour: the short way to say "who". */
export function SeatBadge({ seat, size = 24 }: { seat: number; size?: number }) {
  return (
    <span
      className="tth-badge"
      style={{ width: size, height: size, background: pawnOf(seat).color }}
    >
      <PawnMark seat={seat} size={size} />
    </span>
  );
}

const LINES = {
  close: "M6 6l12 12M18 6 6 18",
  swap: "M4 8.500h14M14 4.500l4 4-4 4M20 15.500H6M10 11.500l-4 4 4 4",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  back: "M14.500 5.500 8 12l6.500 6.500",
  help: "M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.700h.01",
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
