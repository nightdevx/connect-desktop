import { ExportOutlined } from "@ant-design/icons";
import { isMyTurkiyeTurn, useGameActivityByUser, useMultiplayerTables } from "@/features/minigames";
import { closeTurkiye, hideTurkiye, openTurkiye, useTurkiyeView } from "@/store/turkiye-view";

/** The switch in the title bar between the app and the game, there while there
 *  is a game to switch to. */
export function TurkiyeTabs({ currentUserId }: { currentUserId: string }) {
  const open = useTurkiyeView(({ place }) => place !== "closed");
  const atTable = useGameActivityByUser().get(currentUserId)?.game === "turkiye";
  // The full list of tables is read only for whoever has a game.
  return open || atTable ? <Switch currentUserId={currentUserId} /> : null;
}

function Switch({ currentUserId }: { currentUserId: string }) {
  const place = useTurkiyeView((state) => state.place);
  const { myTable, watching, stopWatching } = useMultiplayerTables("turkiye", currentUserId);
  const mine = myTable?.game === "turkiye" ? myTable : null;
  const hasTable = mine !== null || watching?.game === "turkiye";

  if (place === "closed" && !hasTable) {
    return null;
  }

  const inGame = place === "here";
  const inWindow = place === "window";
  // With the game in front, the game itself says so.
  const myTurn = !inGame && mine !== null && isMyTurkiyeTurn(mine, currentUserId);

  const toApp = (): void => {
    if (!inGame) return;
    // The start screen has nothing to keep.
    if (hasTable) hideTurkiye();
    else closeTurkiye();
  };
  const toGame = (): void => {
    if (mine) stopWatching();
    openTurkiye();
  };

  return (
    <div className="ct-turkiye-tabs" role="group" aria-label="Connect ile oyun arasında geçiş">
      <button type="button" className="ct-turkiye-tab" aria-pressed={!inGame} onClick={toApp}>
        Connect
      </button>
      <button
        type="button"
        className="ct-turkiye-tab"
        aria-pressed={inGame}
        title={inWindow ? "Ayrı pencerede, öne getir" : undefined}
        onClick={toGame}
      >
        Türkiye Turu
        {inWindow ? <ExportOutlined aria-hidden="true" /> : null}
        {myTurn ? <strong>Sıra sende</strong> : null}
      </button>
    </div>
  );
}
