import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard } from "@shared/turkiye";
import { TURKIYE_TEAMS } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

export interface Standing {
  seat: number;
  /** "" while in the game. */
  out: "" | "iflas etti" | "ayrıldı";
  worth: number;
  money: number;
  places: number;
  regions: number;
  houses: number;
  hotels: number;
}

/** The server's winner first, then by worth and cash; those out come last. */
export function ranking(table: MinigameTable, board: TurkiyeBoard): Standing[] {
  return board.seats
    .map((seat, index): Standing => {
      const owned = board.tiles.filter((tile) => tile.owner === index);
      return {
        seat: index,
        out: table.players[index]?.left ? "ayrıldı" : seat.bankrupt ? "iflas etti" : "",
        worth: seat.worth,
        money: seat.money,
        places: owned.length,
        regions: TURKIYE_RULES.regions.filter((region) =>
          TURKIYE_RULES.tiles.every(
            (tile) => tile.region !== region.id || board.tiles[tile.id]?.owner === index,
          ),
        ).length,
        houses: owned.reduce((sum, tile) => sum + (tile.level < 5 ? tile.level : 0), 0),
        hotels: owned.filter((tile) => tile.level === 5).length,
      };
    })
    .sort(
      (a, b) =>
        Number(b.seat === table.winner) - Number(a.seat === table.winner) ||
        Number(!!a.out) - Number(!!b.out) ||
        b.worth - a.worth ||
        b.money - a.money,
    );
}

export interface SideStanding extends Omit<Standing, "seat" | "out"> {
  team: number;
  name: string;
  /** Its players, the richest first. */
  rows: Standing[];
}

/** The two sides of a game with teams, the winners first; none without teams. */
export function sides(table: MinigameTable, board: TurkiyeBoard): SideStanding[] {
  const rows = ranking(table, board);
  const total = (players: Standing[], key: "worth" | "money" | "places" | "houses" | "hotels"): number =>
    players.reduce((sum, row) => sum + row[key], 0);
  return TURKIYE_TEAMS.map(({ id, name }): SideStanding => {
    const own = rows.filter((row) => board.seats[row.seat]!.team === id);
    return {
      team: id,
      name,
      rows: own,
      worth: total(own, "worth"),
      money: total(own, "money"),
      places: total(own, "places"),
      houses: total(own, "houses"),
      hotels: total(own, "hotels"),
      // Two team-mates may hold one together.
      regions: TURKIYE_RULES.regions.filter((region) =>
        TURKIYE_RULES.tiles.every(
          (tile) => tile.region !== region.id || board.seats[board.tiles[tile.id]!.owner]?.team === id,
        ),
      ).length,
    };
  })
    .filter((side) => side.rows.length > 0)
    .sort((a, b) => {
      const won = (side: SideStanding) => Number(side.rows.some(({ seat }) => seat === table.winner));
      return won(b) - won(a) || b.worth - a.worth || b.money - a.money;
    });
}

/** Whether the rounds ran out with more than one side still in the game. */
export function ranOut(board: TurkiyeBoard): boolean {
  // Worth, not `left`: somebody leaving this screen must not rewrite how it ended.
  const standing = board.seats.flatMap((seat, index) =>
    seat.bankrupt || seat.worth <= 0 ? [] : [seat.team > 0 ? `team ${seat.team}` : index],
  );
  return (
    board.roundLimit > 0 &&
    board.round >= board.roundLimit &&
    // The last one at the table wins without this event.
    board.events.some((event) => event.kind === "over") &&
    new Set(standing).size > 1
  );
}
