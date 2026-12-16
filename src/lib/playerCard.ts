/**
 * The Player Card: one season of somebody's games, drawn as a card. Pure
 * functions, tested in playerCard.test.ts. Uses the stats engine throughout so
 * the card and the Stats screen can't disagree.
 */
import { isStandardGame } from "@/lib/gameModes";
import { rankValue, tierName } from "@/lib/rankNames";
import { seasonAt, type Season } from "@/lib/seasons";
import { playstyle, records, summarize, type Playstyle, type Row } from "@/lib/statsEngine";
import { ROUND_ORDER, type RoundKey } from "@/lib/tournamentProgress";

export type CardRank = { mode: string; tier: string; division: string | null; mmr: number | null };
export type TournamentRun = { id: string; status: string; outcome: string | null; current_round: string };

/** Ranked games and Soccar tournaments; anything at all if that's all there is. */
export function cardRows(rows: Row[]): Row[] {
  const standard = rows.filter((r) => isStandardGame({ ...r.game, game_type: r.game.game_type ?? "competitive" }));
  return standard.length ? standard : rows;
}

export type SeasonCard = { number: number; title: string; rows: Row[] };

/** One per season played, newest first. `number` is 0 for games older than any season we know. */
export function seasonCards(rows: Row[], seasons: Season[]): SeasonCard[] {
  const cards = new Map<number, SeasonCard>();
  for (const r of rows) {
    const s = seasonAt(seasons, r.at);
    const number = s?.number ?? 0;
    if (!cards.has(number)) cards.set(number, { number, title: s?.name ?? "Earlier games", rows: [] });
    cards.get(number)!.rows.push(r);
  }
  return [...cards.values()].sort((a, b) => b.number - a.number);
}

type RankedLine = { rank_tier?: string | null; rank_division?: string | null };
const lineRank = (r: Row) => r.me as RankedLine;
const ranked = (tier?: string | null) => !!tier && tier !== "unranked";

function mainMode(rows: Row[]): string | null {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.game.game_mode, (n.get(r.game.game_mode) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * The rank on the card: the playlist they play most that season. This season's
 * comes from their saved ranks, a past one from the games themselves.
 */
export function cardRank(rows: Row[], current: CardRank[] | null): (CardRank & { peak: number | null }) | null {
  const competitive = rows.filter((r) => (r.game.game_type ?? "competitive") === "competitive");
  const mode = mainMode(competitive) ?? mainMode(rows);
  const inMode = (m: string) => competitive.filter((r) => r.game.game_mode === m);
  const peakOf = (m: string, now: number | null) => {
    const best = Math.max(0, ...inMode(m).map((r) => r.me.mmr ?? 0));
    return best > (now ?? 0) ? best : null;
  };
  if (current) {
    const known = current.filter((r) => ranked(r.tier));
    const rank = known.find((r) => r.mode === mode) ?? known.sort((a, b) => rankValue(b.tier, b.division) - rankValue(a.tier, a.division))[0];
    return rank ? { ...rank, peak: peakOf(rank.mode, rank.mmr) } : null;
  }
  if (!mode) return null;
  const last = inMode(mode).filter((r) => ranked(lineRank(r).rank_tier)).at(-1);
  if (!last) return null;
  const mmr = inMode(mode).filter((r) => r.me.mmr).at(-1)?.me.mmr ?? null;
  return { mode, tier: lineRank(last).rank_tier!, division: lineRank(last).rank_division ?? null, mmr, peak: peakOf(mode, mmr) };
}

export const CARD_BARS = 40;
/** Games before the card is fully drawn. */
export const CARD_FULL = 10;
export const STYLE_GAMES = 5;
const VERSUS_GAMES = 3;

export type Versus = { key: "goals" | "assists" | "saves" | "shots"; mine: number; theirs: number };

/** Per game, next to the average opponent in the same games. */
export function versusOpponents(rows: Row[]): Versus[] | null {
  // Quick manual entries leave the other team at zero, which would flatter you.
  const full = rows.filter((r) => r.opps.some((p) => p.score > 0));
  if (full.length < VERSUS_GAMES) return null;
  const opps = full.flatMap((r) => r.opps);
  return (["goals", "assists", "saves", "shots"] as const).map((key) => ({
    key,
    mine: full.reduce((s, r) => s + r.me[key], 0) / full.length,
    theirs: opps.reduce((s, p) => s + p[key], 0) / opps.length,
  }));
}

export type CardStats = {
  games: number;
  wins: number;
  losses: number;
  best: number;
  mvpRate: number;
  bars: Array<{ id: string; height: number; win: boolean; mvp: boolean }>;
  versus: Versus[] | null;
  /** Null until there are enough team games, or for 1v1 players. */
  style: Playstyle | null;
  teamGames: number;
  /** What they do most of for their team. */
  share: { key: "goals" | "assists" | "saves"; of: number } | null;
};

export function cardStats(rows: Row[]): CardStats {
  const s = summarize(rows);
  const shown = rows.slice(-CARD_BARS);
  const top = Math.max(1, ...shown.map((r) => r.me.score));
  const teamGames = rows.filter((r) => r.teamSize > 1).length;
  const enough = teamGames >= STYLE_GAMES && s.share;
  const key = (["goals", "assists", "saves"] as const).reduce((a, b) => ((s.share?.[b] ?? 0) > (s.share?.[a] ?? 0) ? b : a));
  return {
    games: s.games,
    wins: s.wins,
    losses: s.games - s.wins,
    best: Math.max(0, ...rows.map((r) => r.me.score)),
    mvpRate: s.mvpRate,
    bars: shown.map((r) => ({ id: r.game.id, height: Math.max(0.09, r.me.score / top), win: r.win, mvp: r.me.is_mvp })),
    versus: versusOpponents(rows),
    style: enough ? playstyle(s.share, 1 / s.avgTeamSize) : null,
    teamGames,
    share: enough ? { key, of: s.share![key] } : null,
  };
}

// ── Trophies ────────────────────────────────────────────────────────────────

export type Trophy = {
  id: string;
  value: string;
  label: string;
  at: number | null;
  /** The game it was earned in. */
  gameId?: string;
  tier?: string;
};

const MILESTONES = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
const ROUND_SHORT: Record<RoundKey, string> = { round_1: "R1", round_2: "R2", quarter_final: "QF", semi_final: "SF", final: "Final" };
const ROUND_REACH: Record<RoundKey, string> = {
  round_1: "round 1", round_2: "round 2", quarter_final: "the quarter-finals", semi_final: "the semi-finals", final: "the final",
};
const furthest = (runs: TournamentRun[]) => Math.max(-1, ...runs.map((t) => ROUND_ORDER.indexOf(t.current_round as RoundKey)));

/**
 * Earned once, kept forever. `rows` are the games that count for records and
 * `every` is everything logged, both oldest first.
 */
export function trophies(rows: Row[], every: Row[], ranks: CardRank[], runs: TournamentRun[]): Trophy[] {
  const out: Trophy[] = [];
  const won = runs.filter((t) => t.outcome === "winner").length;
  const reached = furthest(runs);
  if (won) out.push({ id: "won", value: String(won), label: won === 1 ? "tournament won" : "tournaments won", at: null });
  else if (reached >= 2) out.push({ id: "run", value: ROUND_SHORT[ROUND_ORDER[reached]], label: "best tournament run", at: null });

  const best = new Map(records(rows).map((r) => [r.label, r]));
  const add = (label: string, id: string, text: string, min: number) => {
    const r = best.get(label);
    if (r && r.value >= min) out.push({ id, value: r.value.toLocaleString("en-US"), label: text, at: r.at ?? null, gameId: r.gameId });
  };
  add("Most goals", "goals", "goals in a game", 2);
  add("Highest score", "score", "points in a game", 1);
  add("Most saves", "saves", "saves in a game", 2);
  add("Win streak", "streak", "wins in a row", 3);
  add("Most assists", "assists", "assists in a game", 2);

  const milestone = MILESTONES.filter((m) => every.length >= m).at(-1);
  if (milestone) out.push({ id: "games", value: milestone.toLocaleString("en-US"), label: "games logged", at: every[milestone - 1].at });

  const top = [
    ...ranks.map((r) => ({ tier: r.tier, division: r.division, at: null as number | null })),
    ...every.map((r) => ({ tier: lineRank(r).rank_tier ?? "", division: lineRank(r).rank_division ?? null, at: r.at as number | null })),
  ].filter((r) => ranked(r.tier)).sort((a, b) => rankValue(b.tier) - rankValue(a.tier) || (a.at ?? Infinity) - (b.at ?? Infinity))[0];
  if (top) out.push({ id: "rank", value: tierName(top.tier), label: "highest rank", at: top.at, tier: top.tier });
  return out;
}

/** The closest thing to aim for. */
export function nextTrophy(every: Row[], runs: TournamentRun[]): string | null {
  const reached = furthest(runs);
  if (reached >= 0 && !runs.some((t) => t.outcome === "winner")) {
    const next = ROUND_ORDER[reached + 1];
    return next
      ? `reach ${ROUND_REACH[next]} of a tournament. Your best run is ${ROUND_REACH[ROUND_ORDER[reached]]}.`
      : "win a tournament. You've made the final.";
  }
  const milestone = MILESTONES.find((m) => m > every.length);
  return milestone ? `log ${milestone.toLocaleString("en-US")} games. You're at ${every.length.toLocaleString("en-US")}.` : null;
}
