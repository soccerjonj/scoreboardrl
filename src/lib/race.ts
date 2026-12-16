/** This week between friends: who gained the most MMR, won the most, or played the most. */
import { startOfWeek } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { fromSeatOf } from "@/lib/fetchGames";
import type { GGame } from "@/lib/gameView";

export type RaceMetric = "mmr" | "wins" | "games";
export type RaceLine = { userId: string; mmr: number | null; wins: number; games: number };
type Seat = { user_id: string; mmr_change: number | null; games: Pick<GGame, "id" | "result" | "created_by" | "game_players"> & { game_type: string } };

/** Mondays at 4am, so Sunday night counts as one night. */
export const raceStart = (now = new Date()) => {
  const shifted = new Date(now.getTime() - 4 * 3600_000);
  const start = startOfWeek(shifted, { weekStartsOn: 1 });
  start.setHours(4, 0, 0, 0);
  return start;
};

export function tallyRace(seats: Seat[], userIds: string[]): RaceLine[] {
  const lines = new Map(userIds.map((userId) => [userId, { userId, mmr: null, wins: 0, games: 0 } as RaceLine]));
  for (const s of seats) {
    const line = lines.get(s.user_id);
    if (!line) continue;
    line.games++;
    if (fromSeatOf(s.games, s.user_id).result === "win") line.wins++;
    if (s.games.game_type === "competitive" && s.mmr_change != null) line.mmr = (line.mmr ?? 0) + s.mmr_change;
  }
  return [...lines.values()];
}

/** Whoever has nothing to show goes last, then best first. */
export const raceOrder = (lines: RaceLine[], by: RaceMetric) =>
  [...lines].sort((a, b) => (b[by] ?? -Infinity) - (a[by] ?? -Infinity) || b.games - a.games);

export async function loadRace(userIds: string[]): Promise<RaceLine[]> {
  const { data, error } = await supabase.from("game_players")
    .select("user_id, mmr_change, games!inner(id, result, created_by, game_type, played_at, game_players(user_id, team, goals))")
    .in("user_id", userIds).eq("submission_status", "approved").gte("games.played_at", raceStart().toISOString()).limit(1000);
  if (error) throw error;
  return tallyRace((data ?? []) as unknown as Seat[], userIds);
}
