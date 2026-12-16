/**
 * The one place that decides where a tournament stands. Logging a game,
 * correcting a result and deleting a game all go through here, so the bracket
 * always follows from the games that are actually saved.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type RoundKey = "round_1" | "round_2" | "quarter_final" | "semi_final" | "final";
type Tournament = Database["public"]["Tables"]["tournaments"]["Row"];

export const ROUND_ORDER: RoundKey[] = ["round_1", "round_2", "quarter_final", "semi_final", "final"];
const BO3_ROUNDS: RoundKey[] = ["semi_final", "final"];
export const isBo3 = (round: RoundKey) => BO3_ROUNDS.includes(round);

/** A run nobody has touched for this long is over, whatever the row says. */
export const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export function isStale(startedAt: string | null | undefined, gameTimes: string[] = [], now = Date.now()): boolean {
  const last = Math.max(...[startedAt ?? "", ...gameTimes].map((t) => Date.parse(t)).filter((t) => !Number.isNaN(t)));
  return Number.isFinite(last) && now - last > STALE_AFTER_MS;
}

export type LinkGameResult =
  | { action: "advanced"; nextRound: RoundKey }
  | { action: "eliminated"; round: RoundKey }
  | { action: "bo3_continue"; wins: number; losses: number; round: RoundKey }
  | { action: "champion" };

type Standing = { current_round: RoundKey; status: "active" | "completed"; outcome: "winner" | "eliminated" | null };

/** Where a run stands once `round` has these results, if nothing later was played. */
export function standingAfter(round: RoundKey, results: string[]): { standing: Standing; result: LinkGameResult } {
  const wins = results.filter((r) => r === "win").length;
  const losses = results.filter((r) => r === "loss").length;
  const needed = isBo3(round) ? 2 : 1;
  if (wins >= needed) {
    const next = ROUND_ORDER[ROUND_ORDER.indexOf(round) + 1];
    return next
      ? { standing: { current_round: next, status: "active", outcome: null }, result: { action: "advanced", nextRound: next } }
      : { standing: { current_round: round, status: "completed", outcome: "winner" }, result: { action: "champion" } };
  }
  if (losses >= needed) return { standing: { current_round: round, status: "completed", outcome: "eliminated" }, result: { action: "eliminated", round } };
  return { standing: { current_round: round, status: "active", outcome: null }, result: { action: "bo3_continue", wins, losses, round } };
}

export const LATER_ROUND_PLAYED = "A later round is already logged, so this result can't be changed.";

/** True if any game is logged in a round after this one. */
export const hasLaterRound = (links: Array<{ round: string }>, round: RoundKey) =>
  links.some((l) => ROUND_ORDER.indexOf(l.round as RoundKey) > ROUND_ORDER.indexOf(round));

/**
 * Re-reads a round's games from the server and moves the tournament to match.
 * `reopen: false` is for old games: a run that ended long ago stays ended.
 */
export async function settleRound(tournamentId: string, round: RoundKey, { reopen = true } = {}): Promise<{ tournament: Tournament; result: LinkGameResult }> {
  const [t, links] = await Promise.all([
    supabase.from("tournaments").select("*").eq("id", tournamentId).single(),
    supabase.from("tournament_games").select("*").eq("tournament_id", tournamentId),
  ]);
  if (t.error) throw t.error;
  if (links.error) throw links.error;

  const ids = links.data.filter((l) => l.round === round).map((l) => l.game_id);
  const played = ids.length ? await supabase.from("games").select("id, result").in("id", ids) : { data: [], error: null };
  if (played.error) throw played.error;
  const { standing, result } = standingAfter(round, (played.data ?? []).map((g) => g.result));

  if (hasLaterRound(links.data, round)) {
    if (result.action === "advanced") return { tournament: t.data, result };
    throw new Error(LATER_ROUND_PLAYED);
  }
  const same = t.data.current_round === standing.current_round && t.data.status === standing.status && t.data.outcome === standing.outcome;
  if (same || (!reopen && standing.status === "active")) return { tournament: t.data, result };

  // A blocked update comes back as zero rows, not as an error.
  const { data, error } = await supabase.from("tournaments").update(standing).eq("id", tournamentId).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("The tournament couldn't be updated.");
  return { tournament: { ...t.data, ...standing }, result };
}

/**
 * Call before deleting a game. Returns what to run once it's gone: it puts the
 * bracket back to that round so the game can be logged again. Older runs, runs
 * with later rounds played, and runs ended by hand afterwards are left alone.
 */
export async function bracketUndoFor(gameId: string): Promise<(() => Promise<void>) | null> {
  const { data: link } = await supabase.from("tournament_games").select("*").eq("game_id", gameId).maybeSingle();
  if (!link) return null;
  const round = link.round as RoundKey;
  const [{ data: t }, { data: links }] = await Promise.all([
    supabase.from("tournaments").select("*").eq("id", link.tournament_id).maybeSingle(),
    supabase.from("tournament_games").select("*").eq("tournament_id", link.tournament_id),
  ]);
  if (!t || !links || hasLaterRound(links, round)) return null;
  if (isStale(t.created_at, links.map((l) => l.created_at))) return null;
  if (t.status !== "active" && t.current_round !== round) return null;
  return async () => { await settleRound(t.id, round); };
}
