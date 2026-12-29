import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AudioMutedOutlined,
  AudioOutlined,
  CloseOutlined,
  CustomerServiceOutlined,
  ExportOutlined,
  ImportOutlined,
  LogoutOutlined,
  MenuOutlined,
  MutedOutlined,
  SoundOutlined,
} from "@ant-design/icons";
import { isTableFinished } from "@shared/minigames";
import { TURKIYE_PAWNS, type TurkiyeBoard, type TurkiyeDeck } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { closeTurkiye, setTurkiyeDressed, takeTurkiyeJoin, useTurkiyeView } from "@/store/turkiye-view";
import { useUiStore } from "@/store/ui-store";
import { asText } from "./as-text";
import { useCarried } from "./carried";
import type { SceneFocus, SceneQuality, TurkiyeCue, TurkiyePanelProps, TurkiyeScene } from "./contract";
import { gameShown, onGameShownChange, takeIn, takeOut, useGameKeys, useGameWindow } from "./game-window";
import { HowTo } from "./hud/how-to";
import { Confirm } from "./hud/parts";
import { SeatPawns } from "./hud/seat-pawns";
import { TurkiyeHud } from "./hud/turkiye-hud";
import { TurkiyeLobby } from "./lobby/turkiye-lobby";
import { TurkiyePick } from "./lobby/turkiye-pick";
import { SoundLevelControl } from "./menu/sound-level-control";
import { StartScreen } from "./menu/start-screen";
import { ViewButtons, type TurkiyeLook } from "./menu/view-buttons";
import { createPlayback, type Playback } from "./playback";
import { press } from "./press";
import { TurkiyeResult } from "./result/turkiye-result";
import { createSoarSender, type SoarFlight } from "./soar-sender";
import { useTurkiyeSounds } from "./sounds";
import { readTheme, saveTheme, type TurkiyeTheme } from "./theme";
import { typesInto } from "./typing";
import { useTurkiyeTable } from "./use-turkiye-table";
import { isMyTurkiyeTurn, multiplayerService, useGameActivityByUser } from "@/features/minigames";

/** The app's own microphone and deafen state; null outside a voice room. */
export interface TurkiyeVoice {
  micEnabled: boolean;
  /** A moderator mute stands. */
  micLocked: boolean;
  headphoneEnabled: boolean;
  onToggleMic: () => void;
  onToggleHeadphone: () => void;
}

const QUALITY_KEY = "ct.turkiye.quality";
const ERROR_MS = 6000;
const WHOLE_BOARD: { look: TurkiyeLook | null; aside: boolean } = { look: "overview", aside: false };
/** Between a panel on the left and the line of figures: a raised arm needs it. */
const AIR = 24;
/** Pointer travel, in CSS pixels, with which the scene turns the board. */
const DRAG = 5;
/** Everybody stands on the first corner behind the start screen. */
const CAST = [...TURKIYE_PAWNS.keys()];

/** The board nobody has played on yet: it takes away what the last game left. */
const FRESH: TurkiyeBoard = {
  phase: "roll",
  seats: CAST.map((pawn) => ({
    pawn, team: 0, pos: 0, money: 0, stuck: false, freeCards: 0, bankrupt: false, left: false,
    away: false, online: true, vote: false, ready: false, worth: 0,
  })),
  tiles: TURKIYE_RULES.tiles.map(() => ({ owner: -1, level: 0, mortgaged: false })),
  dice: [],
  doubles: 0,
  round: 0,
  roundLimit: 0,
  pot: 0,
  remainingMs: 0,
  paused: false,
  auction: null,
  debt: null,
  trade: null,
  tradeVote: { needed: 0, open: false, pending: false },
  events: [],
};

function readQuality(): SceneQuality {
  const stored = localStorage.getItem(QUALITY_KEY);
  return stored === "high" || stored === "low" ? stored : "auto";
}

export function TurkiyeShell({
  currentUserId,
  voice,
}: {
  currentUserId: string;
  voice: TurkiyeVoice | null;
}) {
  const win = useGameWindow();
  const behind = useTurkiyeView(({ place }) => place === "behind");
  const game = useTurkiyeTable(currentUserId);
  const { act, join, loading, dismissError, error } = game;
  /** The start screen is up although this account sits at a table. */
  const [home, setHome] = useState(false);
  /** The table to sit down at once the list is there: only the list says whether
   *  a game elsewhere would be lost for it. */
  const joining = useTurkiyeView((state) => state.joining);
  const [asked, setAsked] = useState(joining);
  const here = useGameActivityByUser().get(currentUserId);
  /** Opened for a table that is still on its way: not the start screen first. */
  const [arriving, setArriving] = useState(
    () =>
      asked !== null ||
      useUiStore.getState().watchedTableId !== null ||
      (here?.game === "turkiye" && here.role === "playing"),
  );
  // Asked for from the app while the game was up already.
  if (joining && joining !== asked) {
    setAsked(joining);
    setArriving(true);
    setHome(false);
  }
  // Until the seat there is given, the table watched or left for it is not drawn once more.
  const away = home || asked !== null || (arriving && game.busy);
  const table = away ? null : game.table;
  const mySeat = away ? -1 : game.mySeat;
  const rootRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [menu, setMenu] = useState(false);
  /** Which stage of which table the rules are open at: they close with it. */
  const [rulesAt, setRulesAt] = useState("");
  const [offline, setOffline] = useState(false);
  const busy = game.busy || offline;

  // --- the way in and out ----------------------------------------------------
  if (arriving && (table || !(loading || game.busy || asked))) setArriving(false);
  const atStart = !table && !arriving;
  // Nothing to go on with: only a table is kept behind the app.
  const over = behind && atStart && !game.table && !loading;
  useEffect(() => {
    if (over) closeTurkiye();
  }, [over]);
  // Whoever comes back comes back to the table.
  const [wasBehind, setWasBehind] = useState(behind);
  if (wasBehind !== behind) {
    setWasBehind(behind);
    setHome(false);
  }

  useEffect(() => {
    if (loading || !asked) return;
    takeTurkiyeJoin();
    setAsked(null);
    join(asked);
  }, [loading, asked, join]);

  /** Said when a table goes without this account having left it. */
  const [closed, setClosed] = useState(false);
  const leaving = useRef(false);
  const tableId = table?.id ?? "";
  useEffect(() => {
    if (!tableId) return;
    leaving.current = false;
    return () => {
      setClosed(!leaving.current);
      if (leaving.current) setTurkiyeDressed("");
      setConfirming(false);
      setMenu(false);
    };
  }, [tableId]);
  useEffect(() => {
    if (error) leaving.current = false;
  }, [error]);

  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!error && !closed && !stuck) return;
    const timer = window.setTimeout(() => {
      dismissError();
      setClosed(false);
      setStuck(false);
    }, ERROR_MS);
    return () => window.clearTimeout(timer);
  }, [error, closed, stuck, dismissError]);

  /** To a table, from the start screen. */
  const enter = (go: () => void): void => {
    setHome(false);
    setClosed(false);
    go();
  };
  const leave = (): void => {
    setConfirming(false);
    leaving.current = true;
    // The server's leave names no table: from the audience it would end this
    // account's own game somewhere else.
    if (mySeat < 0) {
      setHome(true);
      game.stopWatching();
    } else {
      game.leave();
    }
  };
  const askToLeave = (): void => {
    // Nobody misses a table where nobody else has sat down.
    if (mySeat < 0 || (table && !table.started && table.players.length < 2)) leave();
    else setConfirming(true);
  };

  // --- the characters --------------------------------------------------------
  // One this version does not know plays as the first.
  // The board of a table that is only watched comes a moment after the table.
  const pawnKey =
    (table?.turkiye?.seats ?? table?.players)
      ?.map(({ pawn = 0 }) => (TURKIYE_PAWNS[pawn] ? pawn : 0))
      .join() ?? "";
  const pawns = useMemo(() => (pawnKey ? pawnKey.split(",").map(Number) : []), [pawnKey]);
  const held = pawns[mySeat] ?? 0;
  const waiting = table ? !table.started : false;
  const stage = `${tableId}:${waiting}`;
  const rules = rulesAt === stage;
  const setRules = (on: boolean): void => setRulesAt(on ? stage : "");
  const dressed = useTurkiyeView((state) => state.dressed) === tableId;
  /** Back on the character screen from the lobby. */
  const [changing, setChanging] = useState(false);
  const choosing = waiting && mySeat >= 0 && (!dressed || changing);
  const [browsed, setBrowsed] = useCarried<{ tableId: string; pawn: number } | null>("browsed", null);
  const shown = browsed?.tableId === tableId ? browsed.pawn : held;
  /** On the character screen the figure being looked at stands there alone. */
  const onStage = useMemo(
    () => (!tableId ? CAST : choosing ? [shown] : pawns),
    [tableId, choosing, shown, pawns],
  );
  const show = (pawn: number): void => {
    setBrowsed({ tableId, pawn });
  };
  const change = (on: boolean): void => {
    if (!on) setTurkiyeDressed(tableId);
    setChanging(on);
    setBrowsed(null);
    // The button that was pressed goes with its screen.
    rootRef.current?.focus();
  };

  // --- the scene -------------------------------------------------------------
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [scene, setScene] = useState<TurkiyeScene | null>(null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [quality, setQuality] = useState(readQuality);
  const [theme, setTheme] = useState(readTheme);
  const [reducedMotion] = useState(() => win.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const sceneRef = useRef<TurkiyeScene | null>(null);
  const soarOut = useRef<(flight: SoarFlight) => void>(() => undefined);
  const sounds = useTurkiyeSounds();
  const { play: playSound } = sounds;
  /** Only the viewer is told whose turn it is. */
  const onCue = useEffectEvent((cue: TurkiyeCue, seat: number) => {
    if (cue !== "turn" || seat === mySeat) playSound(cue);
  });
  const qualityRef = useRef(quality);
  const [selectedTile, selectTile] = useState<number | null>(null);
  const [reveal, setReveal] = useState<{ card: string; seat: number } | null>(null);
  const [view, setView] = useState<{ tableId: string; board: TurkiyeBoard; settled: boolean } | null>(null);

  /** Set only while the deck asks for a draw and nothing is on its way. */
  const deckDraw = useRef<(() => void) | null>(null);

  /** A broken scene must not take the screens over it down. */
  const onScene = useCallback((call: (live: TurkiyeScene) => void) => {
    if (!sceneRef.current) return;
    try {
      call(sceneRef.current);
    } catch (failure) {
      console.warn("turkiye: scene call failed", asText(failure));
    }
  }, []);

  useEffect(() => {
    if (!canvas) return;
    let cancelled = false;
    let made: TurkiyeScene | null = null;
    void import("./scene")
      .then(({ createTurkiyeScene }) => {
        if (cancelled) return;
        made = createTurkiyeScene({
          canvas,
          quality: qualityRef.current,
          reducedMotion,
          onTile: selectTile,
          onDeck: () => {
            // Spent at once: a double click must not send a second draw.
            const draw = deckDraw.current;
            deckDraw.current = null;
            draw?.();
          },
          onCue: (cue, seat) => onCue(cue, seat),
          onLost: setSceneFailed,
          onSoar: (flight) => soarOut.current(flight),
        });
        sceneRef.current = made;
        setScene(made);
        setSceneFailed(false);
      })
      .catch((failure) => {
        console.warn("turkiye: no 3D scene", asText(failure));
        if (!cancelled) setSceneFailed(true);
      });
    return () => {
      cancelled = true;
      sceneRef.current = null;
      setScene(null);
      try {
        made?.dispose();
      } catch (failure) {
        console.warn("turkiye: scene dispose failed", asText(failure));
      }
    };
  }, [canvas, reducedMotion]);

  // --- playback --------------------------------------------------------------
  const playback = useRef<Playback | null>(null);
  /** Where the pieces stand, for a scene that is made later. */
  const placed = useRef<TurkiyeBoard | null>(null);
  useLayoutEffect(() => {
    if (!tableId) return;
    const made = createPlayback({
      play: (event) => sceneRef.current?.play(event) ?? Promise.resolve(),
      skip: () => onScene((live) => live.skip()),
      show: (board, settled) => setView({ tableId, board, settled }),
      place: (board) => {
        placed.current = board;
        onScene((live) => live.setBoard(board));
      },
      reveal: setReveal,
      hidden: () => !gameShown(win),
    });
    playback.current = made;
    return () => {
      made.dispose();
      playback.current = null;
      placed.current = null;
      setView(null);
      setReveal(null);
      selectTile(null);
      // The scene stays for the next table: nothing of this one may play on.
      onScene((live) => {
        live.skip();
        live.highlight([]);
      });
    };
  }, [tableId, onScene, win]);

  const live = table?.turkiye;
  useLayoutEffect(() => {
    if (live) playback.current?.push(live);
  }, [live, tableId]);

  const board = view?.tableId === tableId ? view.board : null;
  const settled = board !== null && view !== null && view.settled;

  // What happened while the socket was down is not replayed.
  useEffect(
    () =>
      multiplayerService.onLobbyStreamEvent((event) => {
        if (event.type !== "stream-status") return;
        setOffline(event.status === "closed");
        if (event.status === "closed") playback.current?.resync();
      }),
    [],
  );

  useEffect(() => {
    const sync = (): void => {
      const shown = gameShown(win);
      onScene((current) => current.setActive(shown));
      if (!shown) playback.current?.jump();
    };
    sync();
    return onGameShownChange(win, sync);
  }, [scene, onScene, win]);

  const covered = useRef<Parameters<TurkiyeScene["cover"]>>([0, 0]);
  const cover = useCallback(
    (...room: Parameters<TurkiyeScene["cover"]>) => {
      covered.current = room;
      onScene((current) => current.cover(...room));
    },
    [onScene],
  );

  const outlined = useRef<number[]>([]);
  const highlight = useCallback(
    (tiles: number[]) => {
      outlined.current = tiles;
      onScene((current) => current.highlight(tiles));
    },
    [onScene],
  );

  // A new scene knows nothing yet; before the start, players come and go.
  useEffect(() => {
    onScene((current) => {
      current.seat(onStage);
      current.setBoard(placed.current ?? FRESH);
      current.cover(...covered.current);
      current.highlight(outlined.current);
    });
  }, [scene, onStage, onScene]);

  const finished = table ? isTableFinished(table) : false;
  const ended = finished && settled;
  // The server names the winner of a walkover without an event to play. A side
  // wins together, without those who went broke or have left since.
  const champion = ended ? board.seats[table?.winner ?? -1] : undefined;
  const starKey = champion
    ? board!.seats
        .flatMap((seat, index) =>
          (seat === champion || (seat.team > 0 && seat.team === champion.team)) && !seat.bankrupt && !seat.left
            ? [index]
            : [],
        )
        .join()
    : "";
  const stars = useMemo(() => (starKey ? starKey.split(",").map(Number) : []), [starKey]);
  useEffect(() => {
    onScene((current) => current.crown(stars));
  }, [scene, stars, onScene]);

  // Behind the start screen and in the lobby everybody lines up on the first
  // corner, right of the panel; the figure being chosen stands there alone, over
  // the row of faces. So do those who have won, beside the result.
  const corner = !tableId ? "menu" : choosing ? "pick" : waiting ? "start" : stars.length > 0 ? "win" : null;
  useEffect(() => {
    if (!corner) return;
    const makeRoom = (): void => {
      const root = rootRef.current;
      const panel = root?.querySelector(".ttm > *, .tth-lobby-main, .tt-result-panel");
      const faces = root?.querySelector<HTMLElement>(".tth-pick-row");
      cover(
        panel ? -panel.getBoundingClientRect().right - AIR : 0,
        // Not its rect, it is still sliding in; its offset does not count its own zoom.
        root && faces ? root.clientHeight - faces.offsetTop * faces.currentCSSZoom : 0,
      );
    };
    makeRoom();
    onScene((current) => current.focus(corner === "win" ? { kind: corner, seats: stars } : { kind: corner }));
    win.addEventListener("resize", makeRoom);
    return () => {
      win.removeEventListener("resize", makeRoom);
      cover(0, 0);
      onScene((current) => current.focus({ kind: "overview" }));
    };
  }, [scene, corner, stars, atStart, onScene, cover, win]);

  const invited: TurkiyeDeck | null =
    board && settled && board.phase === "draw" && mySeat >= 0 && table?.turn === mySeat
      ? TURKIYE_RULES.tiles[board.seats[mySeat]?.pos ?? 0]?.deck || null
      : null;
  useEffect(() => {
    onScene((current) => current.invite(invited));
  }, [scene, invited, onScene]);
  const onDeck = useCallback((draw: (() => void) | null): void => {
    deckDraw.current = draw;
  }, []);

  /** The view that is on; a game begins with the whole board. `aside`: the camera
   *  glances at a place or a player and comes back to it. */
  const [turned, setTurned] = useCarried<{ tableId: string; look: TurkiyeLook | null; aside: boolean } | null>(
    "view",
    null,
  );
  const { look, aside } = turned?.tableId === tableId ? turned : WHOLE_BOARD;
  // So does the next one at this table; only the lock stays.
  if (waiting && turned && turned.look !== "follow") setTurned(null);
  const focus = useCallback(
    (target: SceneFocus) => {
      const next =
        target.kind === "top" || ((target.kind === "overview" || target.kind === "seat") && !target.glance)
          ? target.kind
          : null;
      setTurned((now) => {
        if (next) return { tableId, look: next, aside: false };
        const glances = target.kind !== "back";
        const { look, aside } = now?.tableId === tableId ? now : WHOLE_BOARD;
        return aside === glances ? now : { tableId, look, aside: glances };
      });
      onScene((current) => current.focus(target));
    },
    [tableId, onScene, setTurned],
  );
  /** What the screens over the scene ask of the camera; the lock is not opened by
   *  it. Always the same function: with a new one they would ask once more. */
  const lookRef = useRef(look);
  useLayoutEffect(() => {
    lookRef.current = look;
  }, [look]);
  const glance = useCallback(
    (target: SceneFocus): void => {
      if (lookRef.current !== "follow") focus(target);
    },
    [focus],
  );
  // The scene shows the whole board when it is new or comes from another corner,
  // and there is no going back to a view turned by hand.
  const showLook = useEffectEvent(() => {
    if (look === "top" || look === null) focus({ kind: look ?? "overview" });
  });
  useEffect(() => {
    if (scene && !corner) showLook();
  }, [scene, corner]);
  // Everybody trades with the whole map before them; after it the HUD asks for
  // the view from before.
  const trading = board?.phase === "trade";
  const showMap = useEffectEvent(() => {
    if (look === "follow") return;
    focus(look === "overview" || look === "top" ? { kind: "back" } : { kind: "overview", glance: true });
  });
  useEffect(() => {
    if (trading) showMap();
  }, [trading]);
  const turnByHand = (): void => {
    // What is moved while waiting does not count: the game begins with the whole
    // board. Nor does it during a glance, and the lock is not opened by it.
    if (look && look !== "follow" && !corner && !aside) setTurned({ tableId, look: null, aside: false });
  };
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  // "Piyonum" stays with the pawn after a move.
  const myTile = settled ? (board.seats[mySeat]?.pos ?? -1) : -1;
  useEffect(() => {
    if (look !== "seat" || aside || trading || myTile < 0) return;
    onScene((current) => current.focus({ kind: "seat", seat: mySeat }));
  }, [scene, look, aside, trading, myTile, mySeat, onScene]);
  const viewRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback((): void => {
    setMenu(false);
    viewRef.current?.querySelector("button")?.focus();
  }, []);
  const revealDone = useCallback(() => playback.current?.dismissCard(), []);

  const chooseQuality = (next: SceneQuality): void => {
    qualityRef.current = next;
    setQuality(next);
    localStorage.setItem(QUALITY_KEY, next);
    onScene((current) => current.setQuality(next));
  };

  const chooseTheme = (next: TurkiyeTheme): void => {
    setTheme(next);
    saveTheme(next);
  };

  // --- keyboard and focus ----------------------------------------------------
  useEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (behind || !root || !parent) return;
    // Keep the keyboard out of the app underneath, including what mounts while
    // the game is open. The call card stays usable.
    const covered = new Set<Element>();
    const cover = (): void => {
      for (const element of parent.children) {
        if (element === root || element.matches(".ct-call-dock") || element.hasAttribute("inert")) continue;
        element.setAttribute("inert", "");
        covered.add(element);
      }
    };
    cover();
    const watcher = new MutationObserver(cover);
    watcher.observe(parent, { childList: true });
    // The start screen has already given it to its first button.
    if (!root.contains(root.ownerDocument.activeElement)) root.focus();
    return () => {
      watcher.disconnect();
      covered.forEach((element) => element.removeAttribute("inert"));
    };
  }, [behind]);

  // One step back: what is open, then the screens before the start.
  useGameKeys(
    (event) => {
      // An open dialog closes itself.
      if (event.key !== "Escape" || win.document.querySelector("dialog[open]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (menu) closeMenu();
      else if (rules) setRules(false);
      else if (selectedTile !== null) selectTile(null);
      else if (choosing && dressed) change(false);
      else askToLeave();
    },
    menu || rules || selectedTile !== null || waiting,
    true,
  );

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: PointerEvent): void => {
      if (!viewRef.current?.contains(event.target as Node)) setMenu(false);
    };
    win.addEventListener("pointerdown", onPointer, true);
    return () => win.removeEventListener("pointerdown", onPointer, true);
  }, [menu, win]);

  // --- drawing ---------------------------------------------------------------
  const running = Boolean(table?.started) && !finished;
  // The table hears of the flight, and what the others fly is shown here.
  useEffect(() => {
    if (!tableId) return;
    soarOut.current = createSoarSender((flight) => multiplayerService.soar({ tableId, ...flight }));
    const unsubscribe = multiplayerService.onLobbyStreamEvent((event) => {
      if (event.type !== "minigame-soar" || event.tableId !== tableId || event.seat === mySeat) return;
      onScene((current) => current.lead(event.seat, event.on, event.x, event.z));
    });
    return () => {
      soarOut.current = () => undefined;
      unsubscribe();
    };
  }, [tableId, mySeat, onScene]);
  // While the others play, the player of a figure with wings may fly it about: F
  // takes it up and brings it home, and it follows the pointer while that is pressed.
  const idle = running && mySeat >= 0 && table?.turn !== mySeat;
  useEffect(() => {
    if (!idle && mySeat >= 0) onScene((current) => current.soar(mySeat, false));
  }, [scene, idle, mySeat, onScene]);
  // Heard in the window the game is in, which need not be the app's.
  useGameKeys((event) => {
    if (event.code !== "KeyF" || event.repeat || typesInto(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    onScene((current) => current.soar(mySeat));
  }, idle);
  // Whose turn it is belongs to the story too: the next player must not light up
  // while the last one's piece is still on its way.
  const turn = settled ? undefined : board?.events.filter((event) => event.kind === "turn").at(-1)?.seat;
  const panel: TurkiyePanelProps | null =
    table && board
      ? {
          table: turn === undefined ? table : { ...table, turn },
          board,
          settled,
          mySeat,
          deadline: game.deadline,
          busy,
          act,
          selectedTile,
          selectTile,
        }
      : null;

  // The lock goes with whoever plays; a trade and the end need the whole board.
  const locked = look === "follow" && !corner;
  const followed = trading || ended ? -1 : (turn ?? table?.turn ?? -1);
  useEffect(() => {
    if (!locked) return;
    onScene((current) => current.focus(followed < 0 ? { kind: "overview" } : { kind: "follow", seat: followed }));
  }, [scene, locked, followed, onScene]);
  const micOn = voice !== null && voice.micEnabled && !voice.micLocked;
  const micLabel = micOn ? "Mikrofonu kapat" : "Mikrofonu aç";
  const soundLabel = voice?.headphoneEnabled ? "Sesi kapat" : "Sesi aç";
  const gameSoundLabel = sounds.on ? "Oyun seslerini kapat" : "Oyun seslerini aç";
  const outside = win !== window;
  const moveLabel = outside ? "Oyunu Connect penceresine geri al" : "Oyunu ayrı pencereye al";
  // The taskbar says whose turn it is while another window is in front.
  const called = game.table !== null && isMyTurkiyeTurn(game.table, currentUserId);
  useEffect(() => {
    if (outside) win.document.title = called ? "Sıra sende - Türkiye Turu" : "Türkiye Turu";
  }, [win, outside, called]);

  return (
    <div
      ref={rootRef}
      className="tt-root tt-shell"
      data-tt-theme={theme}
      data-behind={behind || undefined}
      inert={behind}
      role="dialog"
      aria-label="Türkiye Turu"
      tabIndex={-1}
    >
      {/* One scene for as long as the window is up, whatever table is on it. */}
      <canvas
        ref={setCanvas}
        className="tt-shell-canvas"
        data-on={scene ? "" : undefined}
        aria-hidden="true"
        onWheel={turnByHand}
        onPointerDown={(event) => {
          pressedAt.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          const from = pressedAt.current;
          // Left turns it, right slides it.
          if (from && event.buttons & 3 && Math.hypot(event.clientX - from.x, event.clientY - from.y) >= DRAG) {
            turnByHand();
          }
        }}
      />

      <SeatPawns value={{ pawns }}>
        {table && choosing ? (
          <TurkiyePick
            table={table}
            mySeat={mySeat}
            pawns={pawns}
            shown={shown}
            busy={busy}
            onShow={show}
            onPick={game.pick}
            onDone={() => change(false)}
          />
        ) : table && !table.started ? (
          <TurkiyeLobby
            table={table}
            mySeat={mySeat}
            busy={busy}
            isHost={table.hostUserId === currentUserId}
            onConfigure={game.configure}
            onTeam={game.team}
            onStart={game.start}
            onChange={() => change(true)}
            rules={rules}
            onRules={setRules}
          />
        ) : panel ? (
          ended ? (
            <TurkiyeResult {...panel} onRestart={game.restart} onLeave={leave} />
          ) : (
            <TurkiyeHud
              {...panel}
              reveal={reveal}
              onRevealDone={revealDone}
              focus={glance}
              onDeck={onDeck}
              cover={cover}
              highlight={highlight}
              rules={rules}
            />
          )
        ) : atStart ? (
          <StartScreen
            tables={game.others}
            loading={loading}
            busy={busy}
            elsewhere={game.elsewhere}
            seat={game.table && game.mySeat >= 0 ? { myTurn: isMyTurkiyeTurn(game.table, currentUserId) } : null}
            quality={quality}
            onQuality={chooseQuality}
            theme={theme}
            onTheme={chooseTheme}
            sounds={sounds}
            onReturn={() => enter(() => undefined)}
            onOpen={() => enter(game.open)}
            onJoin={(id) => enter(() => join(id))}
            onWatch={(id) => enter(() => game.watch(id))}
            onExit={closeTurkiye}
          />
        ) : (
          <div className="tt-shell-empty">
            <p role="status">Masa hazırlanıyor</p>
          </div>
        )}
      </SeatPawns>

      {scene && panel && table?.started && !ended ? (
        <ViewButtons
          look={aside ? null : look}
          pawn={mySeat >= 0 && !panel.board.seats[mySeat]?.bankrupt}
          onLook={(next) => {
            if (next !== "follow") focus(next === "seat" ? { kind: "seat", seat: mySeat } : { kind: next });
            else if (look === next) focus({ kind: "overview" });
            else setTurned({ tableId, look: next, aside: false });
          }}
        />
      ) : null}

      <div className="tt-shell-strip" role="toolbar" aria-label="Oyun penceresi">
        {voice ? (
          <>
            <button
              type="button"
              className={`tt-shell-button is-icon${micOn ? "" : " is-bad"}`}
              aria-label={micLabel}
              title={voice.micLocked ? "Yetkili susturdu" : micLabel}
              {...press(voice.micLocked, voice.onToggleMic)}
            >
              {micOn ? <AudioOutlined /> : <AudioMutedOutlined />}
            </button>
            <button
              type="button"
              className={`tt-shell-button is-icon${voice.headphoneEnabled ? "" : " is-bad"}`}
              aria-label={soundLabel}
              title={soundLabel}
              onClick={voice.onToggleHeadphone}
            >
              <CustomerServiceOutlined />
            </button>
          </>
        ) : null}
        {atStart ? null : (
          <button
            type="button"
            className={`tt-shell-button is-icon${sounds.on ? "" : " is-bad"}`}
            aria-label={gameSoundLabel}
            title={gameSoundLabel}
            onClick={sounds.toggle}
          >
            {sounds.on ? <SoundOutlined /> : <MutedOutlined />}
          </button>
        )}
        {/* The start screen has these among its own buttons. */}
        {atStart ? null : (
            <div className="tt-shell-view" ref={viewRef}>
              <button
                type="button"
                className="tt-shell-button is-short"
                title="Menü"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <MenuOutlined /> <b>Menü</b>
              </button>
              {menu ? (
                <div className="tt-shell-menu" role="group" aria-label="Menü">
                  <label>
                    Görüntü kalitesi
                    <select
                      className="tt-shell-button"
                      value={quality}
                      onChange={(event) => chooseQuality(event.target.value as SceneQuality)}
                    >
                      <option value="auto">Otomatik</option>
                      <option value="high">Yüksek</option>
                      <option value="low">Düşük</option>
                    </select>
                  </label>
                  <label>
                    Görünüm
                    <select
                      className="tt-shell-button"
                      value={theme}
                      onChange={(event) => chooseTheme(event.target.value as TurkiyeTheme)}
                    >
                      <option value="light">Açık</option>
                      <option value="dark">Koyu</option>
                    </select>
                  </label>
                  <SoundLevelControl sounds={sounds} />
                  {table?.started ? (
                    <button
                      type="button"
                      className="tt-shell-button"
                      onClick={() => {
                        closeMenu();
                        setRules(true);
                      }}
                    >
                      Nasıl oynanır
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
        )}
        <button
          type="button"
          className="tt-shell-button is-short"
          aria-label={moveLabel}
          title={moveLabel}
          onClick={outside ? takeIn : () => setStuck(!takeOut())}
        >
          {outside ? <ImportOutlined /> : <ExportOutlined />} <b>{outside ? "Connect'e al" : "Ayrı pencere"}</b>
        </button>
        {/* The result screen has its own way out. */}
        {ended ? null : mySeat >= 0 ? (
          <button type="button" className="tt-shell-button is-short" title="Masadan ayrıl" onClick={askToLeave}>
            <LogoutOutlined /> <b>Masadan ayrıl</b>
          </button>
        ) : table ? (
          <button type="button" className="tt-shell-button is-short" title="İzlemeyi bırak" onClick={leave}>
            <LogoutOutlined /> <b>İzlemeyi bırak</b>
          </button>
        ) : null}
      </div>

      {rules && table?.started ? (
        <div className="tth-hud">
          <HowTo className="tth-panel" onClose={() => setRules(false)} />
        </div>
      ) : null}

      <div className="tt-shell-notes">
        {offline ? <p role="alert">Bağlantı koptu, yeniden bağlanılıyor.</p> : null}
        {sceneFailed ? <p role="alert">3B sahne açılamadı. Oyuna buradaki ekranlardan devam edebilirsin.</p> : null}
        {stuck ? <p role="alert">Ayrı pencere açılamadı. Oyun burada devam ediyor.</p> : null}
        {error ? (
          <p role="alert" className="is-error">
            {error}
            <button type="button" className="tt-shell-button is-icon" aria-label="Uyarıyı kapat" onClick={dismissError}>
              <CloseOutlined />
            </button>
          </p>
        ) : closed && !table ? ( // Over the next table it would be about that one.
          <p role="status">Masa kapandı.</p>
        ) : null}
      </div>

      {confirming ? (
        <Confirm
          label="Masadan ayrıl"
          text={
            running
              ? "Oyun sürüyor. Ayrılırsan bu oyuna geri dönemezsin."
              : "Masadan ayrılmak istiyor musun?"
          }
          yes="Ayrıl"
          off={offline}
          onYes={leave}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </div>
  );
}
