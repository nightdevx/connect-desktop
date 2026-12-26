export type TurkiyeLook = "overview" | "top" | "seat" | "follow";

const LOCK = "M5.500 11h13v9.500h-13V11ZM12 14.500v2.500";

const LOOKS: { id: TurkiyeLook; name: string; icon: string; on?: string; title?: string }[] = [
  { id: "overview", name: "Genel", icon: "M7.500 6h9L21 18H3L7.500 6ZM9.800 10h4.400l1.400 4H8.400l1.400-4Z" },
  { id: "top", name: "Üstten", icon: "M4 5h16v14H4V5ZM8.500 9.500h7v5h-7v-5Z" },
  {
    id: "seat",
    name: "Piyonum",
    icon: "M12 3.500a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600ZM10.500 10c-.2 3.600-1.300 5.800-3 7.500h9c-1.700-1.700-2.800-3.900-3-7.500M6 20.500h12",
  },
  {
    id: "follow",
    name: "Takip",
    icon: `${LOCK}M8 11V7.500a4 4 0 0 1 7.600-1.800`,
    on: `${LOCK}M8 11V7.500a4 4 0 0 1 8 0V11`,
    title: "Kamera oynayan oyuncuda kalır",
  },
];

/** The views of the board. `look` is the one that is on, null once the board has
 *  been turned by hand; the audience has no pawn to look at. The last one is a
 *  lock: it stays on until it is pressed again or another view is chosen. */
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
      {LOOKS.filter(({ id }) => pawn || id !== "seat").map(({ id, name, icon, on = icon, title }) => (
        <button key={id} type="button" title={title} aria-pressed={look === id} onClick={() => onLook(id)}>
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <path d={look === id ? on : icon} />
          </svg>
          {name}
        </button>
      ))}
    </div>
  );
}
