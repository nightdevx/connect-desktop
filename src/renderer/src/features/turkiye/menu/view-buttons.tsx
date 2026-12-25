export type TurkiyeLook = "overview" | "top" | "seat";

const LOOKS: { id: TurkiyeLook; name: string; icon: string }[] = [
  { id: "overview", name: "Genel", icon: "M7.500 6h9L21 18H3L7.500 6ZM9.800 10h4.400l1.400 4H8.400l1.400-4Z" },
  { id: "top", name: "Üstten", icon: "M4 5h16v14H4V5ZM8.500 9.500h7v5h-7v-5Z" },
  {
    id: "seat",
    name: "Piyonum",
    icon: "M12 3.500a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600ZM10.500 10c-.2 3.600-1.300 5.800-3 7.500h9c-1.700-1.700-2.800-3.900-3-7.500M6 20.500h12",
  },
];

/** The views of the board. `look` is the one that is on, null once the board has
 *  been turned by hand; the audience has no pawn to look at. */
export function ViewButtons({
  look,
  pawn,
  onLook,
}: {
  look: TurkiyeLook | null;
  pawn: boolean;
  onLook: (look: TurkiyeLook) => void;
}) {
  return (
    <div className="ttm-views" role="group" aria-label="Görünüm">
      {LOOKS.filter(({ id }) => pawn || id !== "seat").map(({ id, name, icon }) => (
        <button key={id} type="button" aria-pressed={look === id} onClick={() => onLook(id)}>
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <path d={icon} />
          </svg>
          {name}
        </button>
      ))}
    </div>
  );
}
