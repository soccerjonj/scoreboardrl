import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchUserGames } from "@/lib/fetchGames";
import { tournamentIdOf, type GGame } from "@/lib/gameView";
import type { CardRank, TournamentRun } from "@/lib/playerCard";

export type PlayerInfo = { name: string | null; username: string | null; avatarUrl: string | null; bio: string | null; car: string | null };
export type PlayerProfile = {
  userId: string;
  info: PlayerInfo;
  ranks: CardRank[];
  /** Newest first. */
  games: GGame[];
  tournaments: TournamentRun[];
};

const RUN = "id, status, outcome, current_round";

async function loadRuns(userId: string, games: GGame[]): Promise<TournamentRun[]> {
  const [joined, owned] = await Promise.all([
    supabase.from("tournament_participants").select(`tournaments!inner(${RUN})`).eq("user_id", userId).eq("status", "joined"),
    supabase.from("tournaments").select(RUN).eq("user_id", userId),
  ]);
  const runs = new Map<string, TournamentRun>();
  for (const r of (joined.data ?? []) as unknown as Array<{ tournaments: TournamentRun | null }>) if (r.tournaments) runs.set(r.tournaments.id, r.tournaments);
  for (const t of (owned.data ?? []) as TournamentRun[]) runs.set(t.id, t);
  // A teammate may have started the run without inviting them.
  const played = [...new Set(games.map(tournamentIdOf))].filter((id): id is string => !!id && !runs.has(id)).slice(0, 200); // ids go in the URL
  if (played.length) {
    const { data } = await supabase.from("tournaments").select(RUN).in("id", played);
    for (const t of (data ?? []) as TournamentRun[]) runs.set(t.id, t);
  }
  return [...runs.values()];
}

/** Everything a profile shows, for you or anyone else. */
export function usePlayerProfile(userId: string | undefined) {
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let gone = false;
    setState("loading");
    (async () => {
      const [person, ranks, games] = await Promise.all([
        supabase.from("profiles").select("username, rl_account_name, avatar_url, bio, favorite_car").eq("user_id", userId).maybeSingle(),
        supabase.from("ranks").select("game_mode, rank_tier, rank_division, mmr").eq("user_id", userId).eq("game_type", "competitive"),
        fetchUserGames(userId, 2000),
      ]);
      if (person.error) throw person.error;
      if (ranks.error) throw ranks.error;
      if (!person.data) { if (!gone) setState("missing"); return; }
      const tournaments = await loadRuns(userId, games).catch(() => []);
      if (gone) return;
      const p = person.data;
      setProfile({
        userId,
        info: { name: p.rl_account_name, username: p.username, avatarUrl: p.avatar_url, bio: p.bio, car: p.favorite_car },
        ranks: (ranks.data ?? []).map((r) => ({ mode: r.game_mode, tier: r.rank_tier, division: r.rank_division, mmr: r.mmr })),
        games,
        tournaments,
      });
      setState("ready");
    })().catch(() => { if (!gone) setState("failed"); });
    return () => { gone = true; };
  }, [userId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { profile: profile?.userId === userId ? profile : null, state, retry, setProfile };
}
