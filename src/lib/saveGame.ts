/** Writing one game and its players, however it was entered. */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { screenshotsEnabled } from "@/lib/appConfig";
import { calculateContributionScores } from "@/lib/carryScore";
import { STANDARD_MODES } from "@/lib/gameModes";
import { compressImageForStorage } from "@/lib/imageCompress";
import type { ParsedRank } from "@/lib/parsedRank";
import { uploadScoreboard } from "@/lib/storage";

type Enums = Database["public"]["Enums"];

export type PlayerStat = {
  name: string;
  team: "blue" | "orange";
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  damage: number;
  is_mvp: boolean;
  mmr?: number | null;
  mmr_change?: number | null;
  rank_tier?: string | null;
  rank_division?: string | null;
};

export type GameToSave = {
  userId: string;
  /** Your row's name, or null when you weren't playing. */
  me: string | null;
  gameMode: Enums["game_mode"];
  gameType: Enums["game_type"];
  result: "win" | "loss";
  divisionChange: string;
  tournamentType?: string | null;
  playedAt: string;
  players: PlayerStat[];
  photo: File | null;
  viaPhoto: boolean;
  /** Your rank after the game, from the large text under the scoreboard. */
  newRank: ParsedRank | null;
  /** Accounts behind the names on the board. */
  linked: Array<{ user_id: string; rl_account_name: string | null; account_name?: string | null }>;
  friendIds: Set<string>;
  /** People this match already counts for through somebody else's copy. */
  alreadyCounted?: Set<string | null | undefined>;
};

/** `pending` people are asked whether they played; the rest are just told. */
export type ToNotify = { userId: string; pending: boolean };

const norm = (v: string) => v.trim().toLowerCase();
export const isRankedSoccar = (mode: string, type: string) => type === "competitive" && (STANDARD_MODES as readonly string[]).includes(mode);

export async function loadFriendIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted")
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
  return new Set((data ?? []).map((f) => (f.sender_id === userId ? f.receiver_id : f.sender_id)));
}

export async function saveGame(g: GameToSave): Promise<{ id: string; notify: ToNotify[]; photoSkipped: boolean }> {
  const ranked = isRankedSoccar(g.gameMode, g.gameType);

  // The photo is only kept for reference, so trouble storing it never blocks the game.
  let screenshotUrl: string | null = null;
  let photoSkipped = false;
  if (g.photo && (await screenshotsEnabled())) {
    try {
      const blob = await compressImageForStorage(g.photo);
      screenshotUrl = await uploadScoreboard(g.userId, blob, blob.type === "image/jpeg" ? "jpg" : g.photo.name.split(".").pop() || "jpg");
    } catch (e) {
      console.warn("Photo not stored (saving the game without it):", e);
      photoSkipped = true;
    }
  }

  const { data: game, error } = await supabase
    .from("games")
    .insert({
      created_by: g.userId,
      game_mode: g.gameMode,
      game_type: g.gameType,
      result: g.result,
      division_change: ranked ? g.divisionChange : null,
      screenshot_url: screenshotUrl,
      logged_via_photo: g.viaPhoto,
      tournament_type: g.tournamentType ?? null,
      played_at: g.playedAt,
    })
    .select()
    .single();
  if (error) throw error;

  const idOf = new Map(g.linked.filter((p) => p.rl_account_name).map((p) => [norm(p.rl_account_name!), p.user_id]));
  // A linked teammate goes in under their account's spelling, not the photo's misreading of it.
  const spelling = new Map(g.linked.filter((p) => p.rl_account_name).map((p) => [norm(p.rl_account_name!), p.account_name ?? p.rl_account_name!]));
  const contribution = calculateContributionScores(g.players);
  const dropshot = g.gameMode === "dropshot_3v3";
  const rows = g.players.map((p) => {
    const mine = !!g.me && norm(p.name) === norm(g.me);
    const other = idOf.get(norm(p.name));
    const userId = mine ? g.userId : other && other !== g.userId && !g.alreadyCounted?.has(other) ? other : null;
    // For your own row, the large text beats the tiny badge: the database sets your rank from this row.
    const rank = mine && ranked && g.newRank ? g.newRank : p;
    return {
      game_id: game.id,
      player_name: userId && userId !== g.userId ? spelling.get(norm(p.name)) ?? p.name : p.name,
      team: p.team,
      score: p.score,
      goals: p.goals,
      assists: p.assists,
      saves: p.saves,
      shots: dropshot ? 0 : p.shots,
      damage: dropshot ? p.damage : null,
      is_mvp: p.is_mvp,
      contribution_score: contribution.get(norm(p.name)) ?? 1,
      mmr: p.mmr ?? null,
      mmr_change: p.mmr_change ?? null,
      rank_tier: (rank.rank_tier as Enums["rank_tier"] | null) ?? null,
      rank_division: (rank.rank_division as Enums["rank_division"] | null) ?? null,
      user_id: userId,
      submitted_by: g.userId,
      submission_status: (!userId || userId === g.userId || g.friendIds.has(userId) ? "approved" : "pending") as "approved" | "pending",
    };
  });
  const { error: playersError } = await supabase.from("game_players").insert(rows);
  if (playersError) {
    // Otherwise every retry leaves another empty game in your record.
    await supabase.from("games").delete().eq("id", game.id);
    throw playersError;
  }
  return {
    id: game.id,
    notify: rows.filter((r) => r.user_id && r.user_id !== g.userId).map((r) => ({ userId: r.user_id!, pending: r.submission_status === "pending" })),
    photoSkipped,
  };
}
