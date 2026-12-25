import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard } from "@shared/turkiye";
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
