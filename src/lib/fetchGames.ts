import { supabase } from "@/integrations/supabase/client";
import type { GGame } from "@/lib/gameView";

export const GAME_COLUMNS =
  "id, played_at, game_mode, game_type, tournament_type, result, created_at, created_by, division_change, screenshot_url, tournament_games(tournament_id), game_players (id, user_id, player_name, team, score, goals, assists, saves, shots, is_mvp, contribution_score, mmr, mmr_change, submission_status, submitted_by, created_at, game_id)";

/**
 * Every game the user logged or is linked to, newest first.
 *
 * Linked games come through an embed rather than `id.in.(…)`: the id list goes
 * in the URL, and the API rejects it at a few hundred games.
 */
export async function fetchUserGames<T extends GGame = GGame>(userId: string, limit = 500): Promise<T[]> {
  const [created, linked] = await Promise.all([
    supabase.from("games").select(GAME_COLUMNS).eq("created_by", userId).order("played_at", { ascending: false }).limit(limit),
    supabase.from("game_players").select(`games!inner(${GAME_COLUMNS})`).eq("user_id", userId)
      .neq("games.created_by", userId).order("games(played_at)", { ascending: false }).limit(limit),
  ]);
  if (created.error) throw created.error;
  if (linked.error) throw linked.error;
  const all = [
    ...((created.data ?? []) as unknown as T[]),
    ...((linked.data ?? []) as unknown as Array<{ games: T }>).map((r) => r.games),
  ];
  return [...new Map(all.map((g) => [g.id, g])).values()]
    .sort((a, b) => new Date(b.played_at).getTime() - new Date(a.played_at).getTime())
    .slice(0, limit);
}
