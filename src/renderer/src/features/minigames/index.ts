// Single-player games: the two panels the workspace shell mounts, and nothing
// else.
//
// No service, no hook, no wire types -- unlike free-games, this page talks to
// nothing. Every game runs in the renderer, the rules live in minigames-logic
// and the only state that outlives a session is a personal best in
// localStorage. Adding a networked game later means adding a service here; it
// does not mean changing anything below.
export { MINIGAMES, ALL_MINIGAMES, findMinigame } from "./minigames-catalog";
// Türkiye Turu draws its own window over the same table list.
export { useMultiplayerTables } from "./use-multiplayer-tables";
export { multiplayerService, type TableSettings } from "./multiplayer-service";
export { tableArrivedAt } from "./table-sync";
export { isMyTurkiyeTurn, sitsElsewhere } from "./turkiye-turn";
export { MinigamesMainPanel } from "./components/minigames-main-panel";
export { MinigamesSidebarPanel } from "./components/minigames-sidebar-panel";
export {
  useGameActivitySync,
  useGameActivityByUser,
  useDisabledGames,
  joinMinigameTable,
  type GameActivity,
} from "./use-game-activity";
export {
  GameActivityBadge,
  gameActivityLabel,
  minigameLabel,
} from "./components/game-activity-badge";
