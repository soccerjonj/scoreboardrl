/**
 * Stats engine — pure functions that turn a user's logged games into the
 * breakdowns shown on the Stats screen. No React, no Supabase: everything
 * here is deterministic and unit-tested (statsEngine.test.ts).
 *
 * Vocabulary
 *  • "row"    — one game seen from the user's seat: their line, teammates,
 *               opponents and the score.
 *  • "target" — a person to find in a game (user id and/or in-game names).
 *  • "share"  — a player's fraction of their team's total for a stat.
 */
import { buildTarget, matchesTarget, normalizeName, type PlayerMatchTarget } from "@/lib/playerMatch";
import { sessionNumbers } from "@/lib/session";
import { modeName } from "@/lib/gameView";

export type EPlayer = {
  user_id?: string | null;
  player_name: string;
  team: string;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  is_mvp: boolean;
  mmr?: number | null;
  mmr_change?: number | null;
};

export type EGame = {
  id: string;
  played_at: string;
  game_mode: string;
  game_type?: string | null;
  tournament_type?: string | null;
  result: string;
  game_players: EPlayer[];
};

export type Row = {
  game: EGame;
  me: EPlayer;
  mates: EPlayer[];
  opps: EPlayer[];
  win: boolean;
  goalsFor: number;
  goalsAgainst: number;
  teamSize: number;
  at: number;
};

export type StatKey = "score" | "goals" | "assists" | "saves" | "shots";
export const STAT_KEYS: StatKey[] = ["score", "goals", "assists", "saves", "shots"];
export const SHARE_KEYS = ["goals", "assists", "saves", "shots"] as const;
export type ShareKey = (typeof SHARE_KEYS)[number];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const rate = (w: number, n: number) => (n ? w / n : 0);

export type Tally = { wins: number; games: number };

/**
 * How far apart two win rates are, in standard errors (two-proportion z).
 * Around 2 is unlikely to be luck for a single comparison; picking the biggest
 * of many needs more.
 */
export function gapZ(a: Tally, b: Tally): number {
  if (!a.games || !b.games) return 0;
  const p = (a.wins + b.wins) / (a.games + b.games);
  const se = Math.sqrt(p * (1 - p) * (1 / a.games + 1 / b.games));
  return se ? (a.wins / a.games - b.wins / b.games) / se : 0;
}

export const teamSizeOf = (mode: string): number =>
  mode === "1v1" ? 1 : mode.startsWith("2v2") || mode.endsWith("_2v2") ? 2 : mode === "4v4" ? 4 : 3;

/** Build rows for every game the target appears in, oldest first. */
export function toRows(games: EGame[], target: PlayerMatchTarget): Row[] {
  const rows: Row[] = [];
  for (const game of games) {
    if (game.result !== "win" && game.result !== "loss") continue;
    const me = game.game_players.find((p) => matchesTarget(p, target));
    if (!me) continue;
    const mates = game.game_players.filter((p) => p !== me && p.team === me.team);
    const opps = game.game_players.filter((p) => p.team !== me.team);
    rows.push({
      game,
      me,
      mates,
      opps,
      win: game.result === "win",
      goalsFor: me.goals + sum(mates.map((p) => p.goals)),
      goalsAgainst: sum(opps.map((p) => p.goals)),
      teamSize: teamSizeOf(game.game_mode),
      at: new Date(game.played_at).getTime(),
    });
  }
  return rows.sort((a, b) => a.at - b.at);
}

// ── Summary ────────────────────────────────────────────────────────────────

export type Summary = {
  games: number;
  wins: number;
  winRate: number;
  perGame: Record<StatKey, number>;
  mvpRate: number;
  shotAccuracy: number;
  /** Fraction of team totals (team games only). null when no team games. */
  share: Record<ShareKey, number> | null;
  avgTeamSize: number;
};

export function summarize(rows: Row[]): Summary {
  const n = rows.length;
  const perGame = Object.fromEntries(STAT_KEYS.map((k) => [k, avg(rows.map((r) => r.me[k]))])) as Record<StatKey, number>;
  const shots = sum(rows.map((r) => r.me.shots));
  const team = rows.filter((r) => r.teamSize > 1);
  let share: Summary["share"] = null;
  if (team.length) {
    share = Object.fromEntries(
      SHARE_KEYS.map((k) => {
        const mine = sum(team.map((r) => r.me[k]));
        const all = sum(team.map((r) => r.me[k] + sum(r.mates.map((m) => m[k]))));
        return [k, all ? mine / all : 1 / avg(team.map((r) => r.teamSize))];
      })
    ) as Record<ShareKey, number>;
  }
  return {
    games: n,
    wins: rows.filter((r) => r.win).length,
    winRate: rate(rows.filter((r) => r.win).length, n),
    perGame,
    mvpRate: rate(rows.filter((r) => r.me.is_mvp).length, n),
    shotAccuracy: shots ? sum(rows.map((r) => r.me.goals)) / shots : 0,
    share,
    avgTeamSize: team.length ? avg(team.map((r) => r.teamSize)) : 1,
  };
}

// ── Playstyle ──────────────────────────────────────────────────────────────

export type Playstyle = "Striker" | "Playmaker" | "Anchor" | "Sharpshooter" | "All-rounder" | "Carry" | "Solo";

/** Label a player from their share of team stats. `even` = 1 / team size. */
export function playstyle(share: Record<ShareKey, number> | null, even: number): Playstyle {
  if (!share) return "Solo";
  const lift = (k: ShareKey) => share[k] / even; // 1 = exactly fair share
  const g = lift("goals"), a = lift("assists"), s = lift("saves"), sh = lift("shots");
  if (g > 1.15 && a > 1.15 && s > 1.15) return "Carry";
  const top = ([["goals", g], ["assists", a], ["saves", s]] as const).reduce((x, y) => (y[1] > x[1] ? y : x));
  if (top[1] < 1.1) return "All-rounder";
  if (top[0] === "goals") return sh < 1 ? "Sharpshooter" : "Striker";
  if (top[0] === "assists") return "Playmaker";
  return "Anchor";
}

// ── Trends and deltas ──────────────────────────────────────────────────────

export type MetricKey = "mmr" | "winRate" | StatKey | "mvpRate";

/** Rolling series for a chart. MMR uses the raw per-game value. */
export function series(rows: Row[], metric: MetricKey, window = 10): Array<{ at: number; value: number | null }> {
  return rows.map((r, i) => {
    if (metric === "mmr") return { at: r.at, value: r.me.mmr ?? null };
    const slice = rows.slice(Math.max(0, i - window + 1), i + 1);
    const value =
      metric === "winRate" ? rate(slice.filter((x) => x.win).length, slice.length) * 100
      : metric === "mvpRate" ? rate(slice.filter((x) => x.me.is_mvp).length, slice.length) * 100
      : avg(slice.map((x) => x.me[metric]));
    return { at: r.at, value };
  });
}

/** Compare the last `days` against the `days` before that. */
export function periodDelta(rows: Row[], days: number, now = Date.now()) {
  const span = days * 864e5;
  const cur = rows.filter((r) => r.at > now - span);
  const prev = rows.filter((r) => r.at <= now - span && r.at > now - 2 * span);
  return { current: summarize(cur), previous: prev.length >= 3 ? summarize(prev) : null };
}

// ── Distributions ──────────────────────────────────────────────────────────

export function histogram(values: number[], bins = 8) {
  if (!values.length) return { bins: [] as Array<{ from: number; to: number; count: number }>, max: 0 };
  const lo = Math.min(...values), hi = Math.max(...values);
  const width = Math.max(1, Math.ceil((hi - lo + 1) / bins));
  const out = Array.from({ length: bins }, (_, i) => ({ from: lo + i * width, to: lo + (i + 1) * width - 1, count: 0 }));
  for (const v of values) out[Math.min(bins - 1, Math.floor((v - lo) / width))].count++;
  return { bins: out, max: Math.max(...out.map((b) => b.count)) };
}

// ── What wins games ────────────────────────────────────────────────────────

/** `clear` means the gap to your other games is too big to put down to luck. */
export type Condition = { label: string; wins: number; games: number; winRate: number; clear: boolean };

// MVP isn't here: the game only gives it to the winning team, so it says nothing.
const CONDITIONS: Array<[string, (r: Row) => boolean]> = [
  ["You score 2+", (r) => r.me.goals >= 2],
  ["You don't score", (r) => r.me.goals === 0],
  ["You take 4+ shots", (r) => r.me.shots >= 4],
  ["You take 2 or fewer shots", (r) => r.me.shots <= 2],
  ["You make 3+ saves", (r) => r.me.saves >= 3],
  ["You make no saves", (r) => r.me.saves === 0],
  ["You get 2+ assists", (r) => r.me.assists >= 2],
  ["You top your team's score", (r) => r.mates.length > 0 && r.mates.every((m) => r.me.score > m.score)],
  ["You're lowest on your team", (r) => r.mates.length > 0 && r.mates.every((m) => r.me.score < m.score)],
];

/** Conditions with enough games, strongest evidence first. */
export function winConditions(rows: Row[], minGames = 5, limit = 5): Condition[] {
  const allWins = rows.filter((r) => r.win).length;
  return CONDITIONS.map(([label, test]) => {
    const hit = rows.filter(test);
    const wins = hit.filter((r) => r.win).length;
    const others = { wins: allWins - wins, games: rows.length - hit.length };
    const z = Math.abs(gapZ({ wins, games: hit.length }, others));
    return { label, wins, games: hit.length, winRate: rate(wins, hit.length), z, clear: z >= 2.5 && hit.length >= 10 && others.games >= 10 };
  })
    .filter((c) => c.games >= minGames && c.games < rows.length)
    .sort((a, b) => b.z - a.z)
    .slice(0, limit)
    .map(({ z: _z, ...c }) => c);
}

export function closeGames(rows: Row[]) {
  const bucket = (test: (d: number) => boolean) => {
    const hit = rows.filter((r) => test(Math.abs(r.goalsFor - r.goalsAgainst)));
    const wins = hit.filter((r) => r.win).length;
    return { wins, losses: hit.length - wins, winRate: rate(wins, hit.length), games: hit.length };
  };
  const close = bucket((d) => d <= 1);
  const blowout = bucket((d) => d >= 3);
  const grade = close.games < 15 ? null
    : close.winRate >= 0.6 ? "A" : close.winRate >= 0.52 ? "B" : close.winRate >= 0.45 ? "C" : close.winRate >= 0.35 ? "D" : "F";
  return { close, blowout, grade };
}

// ── When you play ──────────────────────────────────────────────────────────

export const TIME_BUCKETS = [
  { label: "Morning", from: 5, to: 12 },
  { label: "Afternoon", from: 12, to: 17 },
  { label: "Evening", from: 17, to: 21 },
  { label: "Night", from: 21, to: 24 },
  { label: "Late", from: 0, to: 5 },
] as const;
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function heatmap(rows: Row[]) {
  const cells = WEEKDAYS.map(() => TIME_BUCKETS.map(() => ({ wins: 0, games: 0 })));
  for (const r of rows) {
    const d = new Date(r.at);
    const day = (d.getDay() + 6) % 7; // Monday = 0
    const h = d.getHours();
    const b = TIME_BUCKETS.findIndex((t) => h >= t.from && h < t.to);
    const cell = cells[day][b];
    cell.games++;
    if (r.win) cell.wins++;
  }
  return cells;
}

/** Time slots whose win rate clearly beats or trails the rest of your games. */
export function standoutTimes(cells: Tally[][]) {
  const flat = cells.flatMap((day, d) => day.map((c, b) => ({ ...c, d, b, winRate: rate(c.wins, c.games) })));
  const total = { wins: sum(flat.map((c) => c.wins)), games: sum(flat.map((c) => c.games)) };
  // 35 slots are compared at once, so the bar is higher than for one comparison.
  const rated = flat.filter((c) => c.games >= 8)
    .map((c) => ({ ...c, z: gapZ(c, { wins: total.wins - c.wins, games: total.games - c.games }) }))
    .sort((x, y) => y.z - x.z);
  const top = rated[0], bottom = rated[rated.length - 1];
  return { best: top?.z >= 2.8 ? top : null, worst: bottom?.z <= -2.8 ? bottom : null };
}

/**
 * Win rate by the game's position within its session (1, 2, … cap+). Pass every
 * game as `all` when `rows` is filtered, so a 2v2 after three 1v1s is game 4.
 */
export function bySessionIndex(rows: Row[], cap = 6, all: Row[] = rows): Tally[] {
  const out = Array.from({ length: cap }, () => ({ wins: 0, games: 0 }));
  const wanted = new Set(rows.map((r) => r.game.id));
  const numbers = sessionNumbers(all);
  let idx = 0;
  all.forEach((r, i) => {
    idx = i > 0 && numbers[i] === numbers[i - 1] ? idx + 1 : 0;
    if (!wanted.has(r.game.id)) return;
    const slot = out[Math.min(idx, cap - 1)];
    slot.games++;
    if (r.win) slot.wins++;
  });
  return out;
}

/** Whether win rate really changes from game 5 on. null = too few games to say. */
export function sessionTrend(slots: Tally[], minGames = 20): { change: number; clear: boolean } | null {
  const add = (xs: Tally[]) => xs.reduce((a, s) => ({ wins: a.wins + s.wins, games: a.games + s.games }), { wins: 0, games: 0 });
  const early = add(slots.slice(0, 3)), late = add(slots.slice(4));
  if (early.games < minGames || late.games < minGames) return null;
  return { change: rate(late.wins, late.games) - rate(early.wins, early.games), clear: Math.abs(gapZ(late, early)) >= 2 };
}

// ── MMR ────────────────────────────────────────────────────────────────────

export type MmrTrack = { key: string; mode: string; gameType: string; rows: Row[] };

/** Every playlist has its own MMR, so they're never mixed. Most-played first. */
export function mmrTracks(rows: Row[]): MmrTrack[] {
  const tracks = new Map<string, MmrTrack>();
  for (const r of rows) {
    if (!r.me.mmr) continue;
    const gameType = r.game.game_type ?? "competitive";
    const key = [r.game.game_mode, gameType, r.game.tournament_type ?? ""].join("|");
    if (!tracks.has(key)) tracks.set(key, { key, mode: r.game.game_mode, gameType, rows: [] });
    tracks.get(key)!.rows.push(r);
  }
  return [...tracks.values()].sort((a, b) => b.rows.length - a.rows.length);
}

// ── Records ────────────────────────────────────────────────────────────────

export type RecordEntry = { label: string; value: number; gameId?: string; at?: number };

export function records(rows: Row[]): RecordEntry[] {
  if (!rows.length) return [];
  const best = (label: string, pick: (r: Row) => number): RecordEntry => {
    const r = rows.reduce((x, y) => (pick(y) > pick(x) ? y : x));
    return { label, value: pick(r), gameId: r.game.id, at: r.at };
  };
  const streak = (test: (r: Row) => boolean) => {
    let run = 0, bestRun = 0, end: Row | undefined;
    for (const r of rows) {
      run = test(r) ? run + 1 : 0;
      if (run > bestRun) { bestRun = run; end = r; }
    }
    return { value: bestRun, at: end?.at };
  };
  const sessions: Row[][] = [];
  const numbers = sessionNumbers(rows);
  rows.forEach((r, i) => {
    if (i === 0 || numbers[i] !== numbers[i - 1]) sessions.push([]);
    sessions[sessions.length - 1].push(r);
  });
  const sessionMmr = sessions.map((s) => sum(s.map((r) => r.me.mmr_change ?? 0)));
  const out: RecordEntry[] = [
    best("Highest score", (r) => r.me.score),
    best("Most goals", (r) => r.me.goals),
    best("Most assists", (r) => r.me.assists),
    best("Most saves", (r) => r.me.saves),
    best("Most shots", (r) => r.me.shots),
    best("Biggest win", (r) => (r.win ? r.goalsFor - r.goalsAgainst : 0)),
    { label: "Win streak", ...streak((r) => r.win) },
    { label: "MVP streak", ...streak((r) => r.me.is_mvp) },
    { label: "Best session", value: Math.max(0, ...sessionMmr) },
    ...mmrTracks(rows).filter((t) => t.gameType === "competitive").map((t) => ({
      ...t.rows.map((r) => ({ value: r.me.mmr!, gameId: r.game.id, at: r.at })).reduce((x, y) => (y.value > x.value ? y : x)),
      label: `Peak ${modeName(t.mode)} MMR`,
    })),
  ];
  return out.filter((e) => e.value > 0);
}

// ── Squads (duo / trio) ────────────────────────────────────────────────────

export type SquadMember = { key: string; target: PlayerMatchTarget };

/** Rows where every member was on the user's team. */
export function squadRows(rows: Row[], members: SquadMember[]): Row[] {
  return rows.filter((r) => members.every((m) => r.mates.some((p) => matchesTarget(p, m.target))));
}

export function memberLine(row: Row, member: SquadMember | "me"): EPlayer | undefined {
  return member === "me" ? row.me : row.mates.find((p) => matchesTarget(p, member.target));
}

export type SquadStats = {
  games: number;
  wins: number;
  winRate: number;
  /** Per-game averages, keyed by member key ("me" for the user). */
  perGame: Record<string, Record<StatKey, number> & { mvpRate: number }>;
  /** Share of the team's total for each stat, keyed by member. */
  share: Record<string, Record<ShareKey, number>>;
  roles: Record<string, Playstyle>;
  /** Highest-score squad member per game, newest last. */
  carriers: Array<{ gameId: string; key: string }>;
};

export function squadStats(rows: Row[], members: SquadMember[]): SquadStats {
  const keys = ["me", ...members.map((m) => m.key)];
  const lineOf = (r: Row, key: string) => memberLine(r, key === "me" ? "me" : members.find((m) => m.key === key)!);
  const perGame: SquadStats["perGame"] = {};
  const share: SquadStats["share"] = {};
  const roles: SquadStats["roles"] = {};
  for (const key of keys) {
    const lines = rows.map((r) => lineOf(r, key)).filter(Boolean) as EPlayer[];
    perGame[key] = {
      ...(Object.fromEntries(STAT_KEYS.map((k) => [k, avg(lines.map((l) => l[k]))])) as Record<StatKey, number>),
      mvpRate: rate(lines.filter((l) => l.is_mvp).length, lines.length),
    };
    share[key] = Object.fromEntries(
      SHARE_KEYS.map((k) => {
        const mine = sum(lines.map((l) => l[k]));
        const all = sum(rows.map((r) => r.me[k] + sum(r.mates.map((m) => m[k]))));
        return [k, all ? mine / all : 0];
      })
    ) as Record<ShareKey, number>;
    const even = 1 / (rows.length ? avg(rows.map((r) => r.teamSize)) : keys.length);
    roles[key] = playstyle(share[key], even);
  }
  const carriers = rows.map((r) => {
    const best = keys.reduce((a, b) => ((lineOf(r, b)?.score ?? -1) > (lineOf(r, a)?.score ?? -1) ? b : a));
    return { gameId: r.game.id, key: best };
  });
  const wins = rows.filter((r) => r.win).length;
  return { games: rows.length, wins, winRate: rate(wins, rows.length), perGame, share, roles, carriers };
}

/**
 * Win rate for each lineup: the full squad, and the user with each subset
 * (the remaining seats filled by anyone else). Only same-mode games count.
 */
export function lineups(rows: Row[], members: SquadMember[]) {
  const subsets: SquadMember[][] = members.length === 1 ? [members, []] : [members, ...members.map((m) => [m]), []];
  return subsets.map((subset) => {
    const others = members.filter((m) => !subset.includes(m));
    const hit = rows.filter(
      (r) =>
        subset.every((m) => r.mates.some((p) => matchesTarget(p, m.target))) &&
        others.every((m) => !r.mates.some((p) => matchesTarget(p, m.target)))
    );
    const wins = hit.filter((r) => r.win).length;
    return { members: subset.map((m) => m.key), games: hit.length, wins, winRate: rate(wins, hit.length) };
  });
}

/** Duo/trio-specific conditions comparing the user with squad members. */
export function squadConditions(rows: Row[], members: SquadMember[], names: Record<string, string>): Array<Omit<Condition, "clear">> {
  const tests: Array<[string, (r: Row) => boolean]> = [];
  for (const m of members) {
    tests.push([`You outscore ${names[m.key]}`, (r) => r.me.score > (memberLine(r, m)?.score ?? 0)]);
    tests.push([`${names[m.key]} outscores you`, (r) => r.me.score < (memberLine(r, m)?.score ?? 0)]);
  }
  tests.push([members.length > 1 ? "All of you score" : "You both score", (r) => r.me.goals > 0 && members.every((m) => (memberLine(r, m)?.goals ?? 0) > 0)]);
  tests.push(["Only you score", (r) => r.me.goals > 0 && members.every((m) => (memberLine(r, m)?.goals ?? 0) === 0)]);
  return tests
    .map(([label, test]) => {
      const hit = rows.filter(test);
      const wins = hit.filter((r) => r.win).length;
      return { label, wins, games: hit.length, winRate: rate(wins, hit.length) };
    })
    .filter((c) => c.games >= 3);
}

/** One-line description of how a duo/trio splits the work. */
export function dynamicLine(roles: Record<string, Playstyle>, names: Record<string, string>): string | null {
  const entries = Object.entries(roles);
  const label = (k: string) => (k === "me" ? "You" : names[k]);
  const by = (r: Playstyle) => entries.filter(([, v]) => v === r).map(([k]) => label(k));
  const strikers = [...by("Striker"), ...by("Sharpshooter")];
  const makers = by("Playmaker");
  const anchors = by("Anchor");
  const parts: string[] = [];
  if (strikers.length) parts.push(`${strikers.join(" and ")} ${strikers.length > 1 ? "finish" : strikers[0] === "You" ? "finish" : "finishes"}`);
  if (makers.length) parts.push(`${makers.join(" and ")} ${makers.length > 1 || makers[0] === "You" ? "set up" : "sets up"}`);
  if (anchors.length) parts.push(`${anchors.join(" and ")} ${anchors.length > 1 || anchors[0] === "You" ? "hold the back" : "holds the back"}`);
  const carry = by("Carry");
  if (carry.length) parts.push(`${carry.join(" and ")} ${carry[0] === "You" ? "do" : "does"} a bit of everything`);
  if (!parts.length) return null;
  const line = parts.join(", ").replace(/, You /g, ", you ");
  return line + ".";
}

// ── Teammates ──────────────────────────────────────────────────────────────

export type Teammate = { id: string; label: string; target: PlayerMatchTarget; isFriend: boolean; games: number };

/**
 * Everyone who has been on the user's team, grouped into people. Friends are
 * matched by account or by any of their names (so unlinked rows still count);
 * other app users group by user id, and people without an account group by
 * in-game name, picking up any rows where that name was linked to a user.
 * Non-friends only make the list once they reach `minNonFriend` games, so
 * one-off solo-queue randoms don't crowd it.
 */
export function teammates(
  rows: Row[],
  friends: Array<{ id: string; label: string; target: PlayerMatchTarget }>,
  minNonFriend = 3
): Teammate[] {
  const nameToUser = new Map<string, string>();
  for (const r of rows) for (const p of r.mates) if (p.user_id) nameToUser.set(normalizeName(p.player_name), p.user_id);

  const groups = new Map<string, { games: Set<string>; names: Map<string, number>; userId: string | null; friend?: (typeof friends)[number] }>();
  for (const r of rows) {
    for (const p of r.mates) {
      const friend = friends.find((f) => matchesTarget(p, f.target));
      const userId = p.user_id ?? nameToUser.get(normalizeName(p.player_name)) ?? null;
      const key = friend ? friend.id : userId ?? `name:${normalizeName(p.player_name)}`;
      if (key === "name:") continue;
      const g = groups.get(key) ?? { games: new Set(), names: new Map(), userId, friend };
      g.games.add(r.game.id);
      g.names.set(p.player_name, (g.names.get(p.player_name) ?? 0) + 1);
      groups.set(key, g);
    }
  }

  const out: Teammate[] = [];
  for (const [key, g] of groups) {
    if (!g.friend && g.games.size < minNonFriend) continue;
    const names = [...g.names.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    out.push({
      id: key,
      label: g.friend?.label ?? names[0],
      target: g.friend ? { ...g.friend.target, names: [...new Set([...g.friend.target.names, ...names.map(normalizeName)])] } : buildTarget(g.userId, names),
      isFriend: !!g.friend,
      games: g.games.size,
    });
  }
  return out.sort((a, b) => b.games - a.games);
}
