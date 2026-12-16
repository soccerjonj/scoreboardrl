/** Spotting a game that's already logged, so it never counts twice. */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { GGame } from "@/lib/gameView";

type GameMode = Database["public"]["Enums"]["game_mode"];

export type BoardLine = { score: number; goals: number; assists: number; saves: number; shots: number };
type NamedLine = BoardLine & { name: string };

const STATS = ["score", "goals", "assists", "saves", "shots"] as const;
const differences = (a: BoardLine, b: BoardLine) => STATS.filter((k) => a[k] !== b[k]).length;

/**
 * True when two scoreboards are the same match: every player's numbers line up,
 * give or take a digit the photo reader saw differently. Names are ignored,
 * since those get misread too. Boards that are mostly zeros (quick manual
 * entries) look alike without being the same game, so they never match.
 */
export function sameScoreboard(a: BoardLine[], b: BoardLine[]): boolean {
  if (a.length !== b.length || a.filter((p) => p.score > 0).length < 2) return false;
  const left = [...b];
  let off = 0;
  for (const line of a) {
    const i = left.reduce((best, p, j) => (differences(line, p) < differences(line, left[best]) ? j : best), 0);
    off += differences(line, left[i]);
    left.splice(i, 1);
  }
  return off <= Math.floor((a.length * STATS.length) / 10);
}

/** Same names and roughly the same numbers: one match typed in by two people. */
export function roughlySameBoard(a: NamedLine[], b: NamedLine[]): boolean {
  if (a.length !== b.length) return false;
  const byName = (x: NamedLine, y: NamedLine) => x.name.localeCompare(y.name);
  const key = (ps: NamedLine[]) => ps.map((p) => ({ ...p, name: p.name.trim().toLowerCase() })).sort(byName);
  const [left, right] = [key(a), key(b)];
  return left.every((p, i) => p.name === right[i].name
    && STATS.every((k) => Math.abs(p[k] - right[i][k]) <= Math.max(1, Math.round(p[k] * 0.15))));
}

const COLUMNS = "id, played_at, game_mode, game_type, result, created_by, game_players(id, user_id, player_name, team, score, goals, assists, saves, shots, is_mvp, submission_status)";
const TEAMMATE_WINDOW_MS = 10 * 60 * 1000;

/**
 * The saved copy of this scoreboard, if there is one: any game you're already
 * in, however long ago, or one a teammate logged around the same time.
 */
export async function findLoggedGame({ userId, me, players, gameMode, playedAt, teammateIds, windowMs = TEAMMATE_WINDOW_MS }: {
  userId: string;
  /** Your line on this scoreboard; null when you weren't playing. */
  me: BoardLine | null;
  players: NamedLine[];
  gameMode: string;
  playedAt: string;
  teammateIds: string[];
  /** How far from `playedAt` to look through teammates' games. */
  windowMs?: number;
}): Promise<GGame | null> {
  // Your exact score narrows years of games down to a handful.
  const mine = me
    ? supabase.from("game_players").select(`games!inner(${COLUMNS})`).eq("user_id", userId).eq("score", me.score).limit(50)
    : supabase.from("games").select(COLUMNS).eq("created_by", userId).order("played_at", { ascending: false }).limit(50);
  const at = Date.parse(playedAt);
  const theirs = teammateIds.length
    ? supabase.from("games").select(COLUMNS).in("created_by", teammateIds).eq("game_mode", gameMode as GameMode)
        .gte("played_at", new Date(at - windowMs).toISOString())
        .lte("played_at", new Date(at + windowMs).toISOString())
    : null;
  const [a, b] = await Promise.all([mine, theirs]);

  const rows = (a.data ?? []) as unknown[];
  const own = (me ? rows.map((r) => (r as { games: GGame }).games) : rows) as GGame[];
  const named = (g: GGame) => g.game_players.map((p) => ({ ...p, name: p.player_name }));
  return own.find((g) => sameScoreboard(players, g.game_players))
    ?? ((b?.data ?? []) as unknown as GGame[]).find((g) => sameScoreboard(players, g.game_players) || roughlySameBoard(players, named(g)))
    ?? null;
}
