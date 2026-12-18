import { supabase } from "@/integrations/supabase/client";
import type { CardRank } from "@/lib/playerCard";
import { teamSizeOf, type EPlayer, type Row } from "@/lib/statsEngine";

/** score, goals, assists, saves, shots */
type Line = [number, number, number, number, number];
export type PublicGame = {
  mode: string;
  type: string;
  win: boolean;
  mvp: boolean;
  mmr: number | null;
  me: Line;
  /** Each side added together, so no other player can be picked out. */
  mates: Line;
  opps: Line;
  opp_count: number;
};
/** All a signed-out visitor gets. Must match supabase/migrations/20261216000000_public_card.sql. */
export type PublicCard = {
  name: string;
  avatar_url: string | null;
  bio: string | null;
  car: string | null;
  season: { number: number; name: string } | null;
  ranks: CardRank[];
  /** Oldest first. */
  games: PublicGame[];
};

/** Null when there's no such player, or they keep their stats to signed-in players. */
export async function fetchPublicCard(userId: string): Promise<PublicCard | null> {
  // Not in the generated types until they're regenerated from the live database.
  const call = supabase.rpc as unknown as (fn: string, args: object) => PromiseLike<{ data: PublicCard | null; error: Error | null }>;
  const { data, error } = await call.call(supabase, "public_card", { player: userId });
  if (error) throw error;
  return data;
}

const player = (team: string, [score, goals, assists, saves, shots]: Line, share = 1): EPlayer => ({
  user_id: null, player_name: "", team, is_mvp: false,
  score: score / share, goals: goals / share, assists: assists / share, saves: saves / share, shots: shots / share,
});

/** The same rows the rest of the app works from, so the card's sums are the same sums. */
export function publicRows(games: PublicGame[]): Row[] {
  return games.map((g, i) => {
    const teamSize = teamSizeOf(g.mode);
    return {
      game: { id: String(i), played_at: "", game_mode: g.mode, game_type: g.type, result: g.win ? "win" : "loss", game_players: [] },
      me: { ...player("blue", g.me), is_mvp: g.mvp, mmr: g.mmr },
      mates: teamSize > 1 ? [player("blue", g.mates)] : [],
      opps: Array.from({ length: g.opp_count }, () => player("orange", g.opps, g.opp_count)),
      win: g.win,
      goalsFor: g.me[1] + g.mates[1],
      goalsAgainst: g.opps[1],
      teamSize,
      at: i, // order is all we're told
    };
  });
}
