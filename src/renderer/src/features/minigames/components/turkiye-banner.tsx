import { isTableOpen } from "@shared/minigames";
import emlakci from "@/assets/turkiye/emlakci.webp";
import esnaf from "@/assets/turkiye/esnaf.webp";
import girisimci from "@/assets/turkiye/girisimci.webp";
import logo from "@/assets/turkiye/logo.svg";
import mudur from "@/assets/turkiye/mudur.webp";
import muteahhit from "@/assets/turkiye/muteahhit.webp";
import patron from "@/assets/turkiye/patron.webp";
import { openTurkiye } from "@/store/turkiye-view";
import { isMyTurkiyeTurn } from "../turkiye-turn";
import { useDisabledGames } from "../use-game-activity";
import { useMultiplayerTables } from "../use-multiplayer-tables";

const FACES = [mudur, girisimci, patron, emlakci, muteahhit, esnaf];

/**
 * Türkiye Turu's way in: a game with its own window, so it is a cover at the top
 * of the games page rather than one card among the others.
 *
 * `compact` is the game pages' version, shown only to somebody at a table: the
 * window was made small and the game is still going.
 */
export function TurkiyeBanner({ currentUserId, compact = false }: { currentUserId: string; compact?: boolean }) {
  const { allTables, myTable, watching, stopWatching } = useMultiplayerTables("turkiye", currentUserId);
  const disabled = useDisabledGames().includes("turkiye");
  const mine = myTable?.game === "turkiye" ? myTable : null;
  const current = mine ?? (watching?.game === "turkiye" ? watching : null);
  const open = allTables.filter((table) => table.game === "turkiye" && isTableOpen(table)).length;
  const back = mine && isMyTurkiyeTurn(mine, currentUserId) ? "Sıra sende, masaya dön" : "Masaya dön";

  const enter = (): void => {
    if (mine) stopWatching();
    openTurkiye();
  };

  if (compact) {
    return current ? (
      <button type="button" className="tt-root tt-entry-chip" onClick={enter}>
        <strong>Türkiye Turu</strong>
        <span>{back}</span>
      </button>
    ) : null;
  }

  if (disabled && !mine) {
    return null;
  }

  return (
    <section className="tt-root tt-entry" aria-label="Türkiye Turu">
      <h2>
        <img src={logo} alt="Türkiye Turu" draggable={false} />
      </h2>
      <div className="tt-entry-play">
        <p>Şehirleri topla, ev dik, kira al.</p>
        <button type="button" onClick={enter}>
          {current ? back : "Oyna"}
        </button>
        {!current && open > 0 ? <span>{open} masa açık</span> : null}
      </div>
      <div className="tt-entry-faces" aria-hidden="true">
        {FACES.map((face) => (
          <img key={face} src={face} alt="" draggable={false} />
        ))}
      </div>
    </section>
  );
}
