// A stand-in for the table server: enough of window.desktopApi to open, join,
// refuse, leave and come back in a headless preview, and for nothing else.
import type { LobbyStreamEvent } from "@shared/desktop-api-types";
import type { MinigameTable } from "@shared/minigames";
import { TURKIYE_PAWNS, type TurkiyePhase, type TurkiyeSeat } from "@shared/turkiye";
import { sampleBoard, tradeMove } from "./sample";

type Play = Parameters<typeof window.desktopApi.playMinigame>[0];

export const ME = "ben";
const NAMES = ["Ayşe", "Emre", "Can", "Zeynep", "Burak", "İpek", "Mert", "Deniz", "Asya", "Kerem"];
const LONG = ["Abdurrahman_Şıkoğlu", "Müzeyyen Çağlayan-Karadenizlioğlu", "xX_GeceKuşu_Xx"];

export interface FakeOptions {
  tables: number;
  long: boolean;
  /** "seated": this account sits at a running table; "waiting": at an open one;
   *  "elsewhere": in a game of chess; "over": at one that has ended. */
  me: string;
  /** Where a game that has begun stands. */
  phase?: TurkiyePhase;
}

export function installFakeServer({ tables: count, long, me, phase = "roll" }: FakeOptions) {
  const tables = new Map<string, MinigameTable>();
  const listeners = new Set<(event: LobbyStreamEvent) => void>();
  let next = 1;

  const seatsOf = (table: MinigameTable, pawns: number[]): void => {
    const [blank] = sampleBoard("roll", 1).seats as [TurkiyeSeat];
    table.turkiye!.seats = table.players.map((player, index) => ({
      ...blank, pos: 0, money: 1500, worth: 1500, freeCards: 0, vote: false, pawn: pawns[index]!, team: player.team ?? 0,
    }));
  };
  const freePawn = (taken: number[]): number => [...TURKIYE_PAWNS.keys()].find((pawn) => !taken.includes(pawn))!;
  const pawnsOf = (table: MinigameTable): number[] => table.turkiye!.seats.map(({ pawn }) => pawn);

  const make = (host: string, hostName: string): MinigameTable => {
    const id = `masa${next}`;
    const at = new Date(Date.UTC(2026, 11, 25, 18, next)).toISOString();
    next += 1;
    const table: MinigameTable = {
      id, game: "turkiye", hostUserId: host, players: [{ userId: host, username: hostName }], spectators: [],
      options: { handSize: 0, maxSeats: 6, mode: "hizli", teams: false },
      turn: 0, started: false, winner: null, draw: false,
      turkiye: { ...sampleBoard("roll", 1), tiles: sampleBoard("roll", 1).tiles.map((tile) => ({ ...tile, owner: -1, level: 0 })) },
      createdAt: at, updatedAt: at, rev: 1,
    };
    seatsOf(table, [(next * 5) % 6]);
    tables.set(id, table);
    return table;
  };
  const sit = (table: MinigameTable, userId: string, username: string): void => {
    const pawns = pawnsOf(table);
    const size = (team: number) => table.players.filter((player) => player.team === team).length;
    table.players.push({ userId, username, team: table.options?.teams ? (size(1) <= size(2) ? 1 : 2) : undefined });
    seatsOf(table, [...pawns, freePawn(pawns)]);
  };
  const begin = (table: MinigameTable): void => {
    const { seats } = table.turkiye!;
    const board = sampleBoard(phase, table.players.length);
    table.started = true;
    table.turkiye = {
      ...board,
      roundLimit: table.options?.mode === "klasik" ? 60 : table.options?.mode === "sinirsiz" ? 0 : 25,
      seats: board.seats.map((seat, index) => ({
        ...seat, away: false, bankrupt: false, online: true, pawn: seats[index]!.pawn, team: table.players[index]!.team ?? 0,
      })),
      remainingMs: 60_000,
    };
  };

  for (let index = 0; index < count; index += 1) {
    const name = (at: number) => (long && at % 2 === 0 ? LONG[at % LONG.length]! : NAMES[at % NAMES.length]!);
    const table = make(`k${index}`, name(index));
    table.options = {
      handSize: 0, maxSeats: [6, 4, 2, 6, 5][index % 5]!,
      mode: (["klasik", "hizli", "sinirsiz"] as const)[index % 3], teams: index % 4 === 0,
    };
    if (table.options.teams) table.players[0]!.team = 1;
    for (let more = 0; more < [2, 1, 1, 4, 0][index % 5]!; more += 1) sit(table, `k${index}-${more}`, name(index + more + 3));
    if (index % 3 === 2) begin(table);
  }
  if (me === "elsewhere" || me === "over") {
    tables.set("satranc", {
      id: "satranc", game: "chess", hostUserId: ME, spectators: [],
      players: [{ userId: ME, username: "Ben" }, { userId: "k-s", username: "Emre" }],
      turn: 0, started: true, winner: me === "over" ? 0 : null, draw: false,
      createdAt: new Date(Date.UTC(2026, 11, 25, 17)).toISOString(), updatedAt: new Date(Date.UTC(2026, 11, 25, 17)).toISOString(), rev: 1,
    });
  } else if (me) {
    const mine = make(me === "guest" ? "k-ev" : ME, me === "guest" ? "Ayşe" : "Ben");
    for (const [index, name] of ["Emre", "Zeynep"].entries()) sit(mine, `k-m${index}`, long ? LONG[index]! : name);
    if (me === "guest") sit(mine, ME, "Ben");
    if (me === "seated") begin(mine);
  }

  const emit = (event: LobbyStreamEvent): void => listeners.forEach((listener) => listener(event));
  /** The table as this viewer is sent it: the board only at a table of theirs. */
  const sent = (table: MinigameTable): MinigameTable => {
    const copy = structuredClone(table);
    if (!copy.turkiye) return copy;
    copy.players.forEach((player, seat) => (player.pawn = copy.turkiye!.seats[seat]!.pawn));
    if (![...copy.players, ...copy.spectators!].some(({ userId }) => userId === ME)) delete copy.turkiye;
    return copy;
  };
  const publish = (id: string): void => {
    const table = tables.get(id);
    if (table) table.rev = (table.rev ?? 0) + 1;
    const copy = table ? sent(table) : null;
    emit({ type: "minigame-table", tableId: id, table: copy } as LobbyStreamEvent);
  };
  const refuse = (message: string) => ({ ok: false as const, error: { code: "REFUSED", message, statusCode: 409 } });
  const myTable = () => [...tables.values()].find((table) => table.players.some((p) => p.userId === ME && !p.left));

  /** Opening and joining take a player away from a table of another game. */
  const standUp = (): void => {
    const table = myTable();
    if (!table || table.game === "turkiye") return;
    const at = table.players.findIndex(({ userId }) => userId === ME);
    table.players[at]!.left = true;
    table.winner ??= 1 - at;
    publish(table.id);
  };

  const play = (payload: Play) => {
    if (payload.action === "open" || payload.action === "join") standUp();
    const mine = myTable();
    const table = payload.tableId ? tables.get(payload.tableId) : mine;
    if (payload.action === "unwatch") {
      if (table) table.spectators = table.spectators!.filter(({ userId }) => userId !== ME);
      return { ok: true as const, data: { table: null } };
    }
    if (payload.action === "open") {
      if (mine) return refuse("Zaten bir masadasın. Önce o masadan kalk.");
      const made = make(ME, "Ben");
      publish(made.id);
      return { ok: true as const, data: { table: sent(made) } };
    }
    if (!table) return refuse("Bu masa artık yok.");
    const at = table.players.findIndex(({ userId }) => userId === ME);
    switch (payload.action) {
      case "join":
        if (mine) return refuse("Zaten bir masadasın. Önce o masadan kalk.");
        if (table.started || table.players.length >= table.options!.maxSeats) return refuse("Masa doldu, başka bir masa seç.");
        sit(table, ME, "Ben");
        break;
      case "leave":
        if (table.started) table.players[at]!.left = true;
        else {
          const pawns = pawnsOf(table).filter((_, seat) => seat !== at);
          table.players.splice(at, 1);
          if (table.players.length === 0) tables.delete(table.id);
          else seatsOf(table, pawns);
        }
        publish(table.id);
        return { ok: true as const, data: { table: null } };
      case "configure": {
        const { mode, teams, maxSeats } = payload as Play & { mode?: "hizli"; teams?: boolean; maxSeats?: number };
        if (teams && new URLSearchParams(location.search).has("old")) {
          return refuse("Emre'nin uygulaması takımları bilmiyor. Uygulamasını güncellesin.");
        }
        table.options = {
          ...table.options!, mode: mode ?? table.options!.mode, teams: teams ?? table.options!.teams,
          maxSeats: maxSeats ?? table.options!.maxSeats,
        };
        if (teams !== undefined) table.players.forEach((player, seat) => (player.team = teams ? (seat % 2) + 1 : undefined));
        break;
      }
      case "pick":
        table.turkiye!.seats[at]!.pawn = (payload as { pawn?: number }).pawn!;
        break;
      case "team":
        table.players[at]!.team = (payload as { team?: number }).team!;
        break;
      case "start":
        begin(table);
        break;
      case "move":
        if (table.turkiye!.trade) table.turkiye = tradeMove(table.turkiye!, at, payload.move!);
        break;
      case "watch":
        table.spectators!.push({ userId: ME, username: "Ben" });
        break;
      default:
        break;
    }
    publish(table.id);
    return { ok: true as const, data: { table: sent(table) } };
  };

  const late = <T,>(value: T): Promise<T> => new Promise((resolve) => window.setTimeout(() => resolve(value), 60));
  const api = {
    listMinigameTables: () =>
      late({ ok: true as const, data: { tables: [...tables.values()].map(sent), disabledGames: [] } }),
    playMinigame: (payload: Play) => late(0).then(() => play(payload)),
    onLobbyStreamEvent: (listener: (event: LobbyStreamEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  window.desktopApi = new Proxy(api, {
    // Everything else the app may ask for answers with nothing.
    get: (known, key) => Reflect.get(known, key) ?? (() => Promise.resolve({ ok: false })),
  }) as unknown as typeof window.desktopApi;

  return {
    tables,
    publish,
    /** Somebody else sits down, starts, or takes the table away. */
    fill: (id: string) => {
      const table = tables.get(id)!;
      while (table.players.length < table.options!.maxSeats) sit(table, `x${table.players.length}`, NAMES[table.players.length]!);
      publish(id);
    },
    fillQuietly: (id: string) => {
      const table = tables.get(id)!;
      while (table.players.length < table.options!.maxSeats) sit(table, `x${table.players.length}`, NAMES[table.players.length]!);
    },
    /** Somebody else's move in the trade round of a table. */
    trade: (id: string, seat: number, move: string) => {
      const table = tables.get(id)!;
      table.turkiye = tradeMove(table.turkiye!, seat, move);
      publish(id);
    },
    start: (id: string) => {
      begin(tables.get(id)!);
      publish(id);
    },
    drop: (id: string) => {
      tables.delete(id);
      publish(id);
    },
  };
}
