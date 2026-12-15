import { supabase } from "@/integrations/supabase/client";
import type { GGame } from "@/lib/gameView";

export const GAME_COLUMNS =
  "id, played_at, game_mode, game_type, tournament_type, result, created_at, created_by, division_change, screenshot_url, tournament_games(tournament_id), game_players (id, user_id, player_name, team, score, goals, assists, saves, shots, is_mvp, contribution_score, mmr, mmr_change, submission_status, submitted_by, created_at, game_id)";

/** Every game the user logged or is linked to, newest first. */
export async function fetchUserGames<T extends GGame = GGame>(userId: string, limit = 500): Promise<T[]> {
  const { data: linked, error: linkErr } = await supabase.from("game_players").select("game_id").eq("user_id", userId);
  if (linkErr) throw linkErr;
  const ids = Array.from(new Set((linked ?? []).map((r) => r.game_id)));
  const q = supabase.from("games").select(GAME_COLUMNS);
  const { data, error } = await (ids.length ? q.or(`created_by.eq.${userId},id.in.(${ids.join(",")})`) : q.eq("created_by", userId))
    .order("played_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as T[];
}
