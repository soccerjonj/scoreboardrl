import { supabase } from "@/integrations/supabase/client";
import type { GGame } from "@/lib/gameView";

export const GAME_COLUMNS =
  "id, played_at, game_mode, game_type, tournament_type, result, created_at, created_by, division_change, screenshot_url, tournament_games(tournament_id, round, game_number), game_players (id, user_id, player_name, team, score, goals, assists, saves, shots, is_mvp, contribution_score, mmr, mmr_change, rank_tier, rank_division, submission_status, submitted_by, created_at, game_id)";

/** The API returns at most this many rows per request. */
const PAGE = 1000;

/**
 * `games.result` is stored from the uploader's side. This returns the game with
 * the result as `userId` saw it, so an opponent's win isn't counted as theirs.
 */
export function fromSeatOf<T extends Pick<GGame, "result" | "created_by" | "game_players">>(game: T, userId: string): T {
  if (!game.created_by || game.created_by === userId) return game;
  const players = game.game_players ?? [];
  const team = players.find((p) => p.user_id === userId)?.team;
  if (!team) return game;
  const uploaderTeam = players.find((p) => p.user_id === game.created_by)?.team;
  if (uploaderTeam) {
    if (uploaderTeam === team || (game.result !== "win" && game.result !== "loss")) return game;
    return { ...game, result: game.result === "win" ? "loss" : "win" };
  }
  // The uploader wasn't playing, so go by goals. A tie (a forfeit) stays as logged.
  const goals = (mine: boolean) => players.reduce((sum, p) => sum + ((p.team === team) === mine ? p.goals ?? 0 : 0), 0);
  const diff = goals(true) - goals(false);
  return diff === 0 ? game : { ...game, result: diff > 0 ? "win" : "loss" };
}

type Page = PromiseLike<{ data: unknown; error: unknown }>;

async function pages<T>(limit: number, query: (from: number, to: number) => Page): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < limit; from += PAGE) {
    const to = Math.min(from + PAGE, limit) - 1;
    const { data, error } = await query(from, to);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < to - from + 1) break;
  }
  return out;
}

/**
 * Every game the user logged or accepted being in, newest first, with results
 * from their side. Games somebody tagged them in don't count until accepted.
 *
 * Linked games come through an embed rather than `id.in.(…)`: the id list goes
 * in the URL, and the API rejects it at a few hundred games.
 */
export async function fetchUserGames<T extends GGame = GGame>(userId: string, limit = 500): Promise<T[]> {
  const [created, linked] = await Promise.all([
    pages<T>(limit, (from, to) =>
      supabase.from("games").select(GAME_COLUMNS).eq("created_by", userId)
        .order("played_at", { ascending: false }).order("id").range(from, to)),
    pages<{ games: T }>(limit, (from, to) =>
      supabase.from("game_players").select(`games!inner(${GAME_COLUMNS})`).eq("user_id", userId).eq("submission_status", "approved")
        .neq("games.created_by", userId).order("games(played_at)", { ascending: false }).order("id").range(from, to)),
  ]);
  const all = [...created, ...linked.map((r) => r.games)];
  return [...new Map(all.map((g) => [g.id, fromSeatOf(g, userId)])).values()]
    .sort((a, b) => new Date(b.played_at).getTime() - new Date(a.played_at).getTime())
    .slice(0, limit);
}

/** One game, for opening a tag from a notification before it's accepted. */
export async function fetchGame<T extends GGame = GGame>(id: string, userId: string): Promise<T | null> {
  const { data, error } = await supabase.from("games").select(GAME_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? fromSeatOf(data as unknown as T, userId) : null;
}
