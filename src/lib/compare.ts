/**
 * Squad comparison — every stat the Squad screen puts side by side for you and
 * one or two teammates. Pure functions, tested in compare.test.ts.
 *
 * A `CompareRow` holds one value per person (you first). Rows with a `better`
 * direction have a winner and count towards the head-to-head tally; "none" is
 * for style stats where neither end is better.
 */
import { calculateContributionScores } from "@/lib/carryScore";
import { matchesTarget, type PlayerMatchTarget } from "@/lib/playerMatch";
import { TIME_BUCKETS, WEEKDAYS, memberLine, type EPlayer, type Row, type SquadMember, type StatKey } from "@/lib/statsEngine";

export type CompareGroup = "attack" | "defence" | "versus" | "carrying" | "consistency" | "records" | "fun";
export type CompareRow = {
  id: string;
  group: CompareGroup;
  label: string;
  /** One plain sentence shown when the row is tapped. */
  hint: string;
  better: "high" | "low" | "none";
  values: Array<number | null>;
  display: string[];
  /** Typical-range rows draw a strip instead of a split bar. */
  ranges?: Array<[number, number] | null>;
  /** Game behind each value, for records. */
  gameIds?: Array<string | null>;
  highlight?: boolean;
};

/** Normalised contribution (100 = fair share) at which a game counts as carried. */
const CARRIED = 120;
const GOT_CARRIED = 80;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
const ratio = (a: number, b: number) => (b ? a / b : null);
const count = <T,>(xs: T[], test: (x: T) => boolean) => xs.filter(test).length;

export function quantile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return s[lo] + ((s[lo + 1] ?? s[lo]) - s[lo]) * (pos - lo);
}

export function longestRun<T>(xs: T[], test: (x: T) => boolean): number {
  let run = 0, best = 0;
  for (const x of xs) { run = test(x) ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}
const currentRun = <T,>(xs: T[], test: (x: T) => boolean) => {
  let n = 0;
  for (let i = xs.length - 1; i >= 0 && test(xs[i]); i--) n++;
  return n;
};

/**
 * Who leads a row: the index, "tie", or null when there's no winner to name.
 * Ties are judged on what's displayed, so 1.42 vs 1.41 never shows a winner
 * between two identical-looking numbers.
 */
export function leader(row: CompareRow): number | "tie" | null {
  if (row.better === "none" || row.values.some((v) => v == null)) return null;
  const vals = row.values as number[];
  const best = row.better === "high" ? Math.max(...vals) : Math.min(...vals);
  const i = vals.indexOf(best);
  return row.display.filter((d) => d === row.display[i]).length > 1 ? "tie" : i;
}

/** Number of rows each person leads. */
export function tally(rows: CompareRow[], people: number): number[] {
  const out = Array<number>(people).fill(0);
  for (const r of rows) { const l = leader(r); if (typeof l === "number") out[l]++; }
  return out;
}

// ── Side by side ───────────────────────────────────────────────────────────

type Game = { row: Row; lines: EPlayer[]; team: EPlayer[]; contribution: Array<number | null> };
type Seat = { line: EPlayer; game: Game; row: Row };

const f0 = (v: number) => Math.round(v).toLocaleString();
const f1 = (v: number) => v.toFixed(1);
const f2 = (v: number) => v.toFixed(2);
const pc = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${Math.round(v) > 0 ? "+" : Math.round(v) < 0 ? "−" : ""}${Math.abs(Math.round(v))}`;

function contributionOf(row: Row, line: EPlayer): number | null {
  const size = row.mates.length + 1;
  if (size < 2) return null;
  const scores = calculateContributionScores(row.game.game_players.map((p) => ({ ...p, name: p.player_name, team: p.team as "blue" | "orange" })));
  const raw = scores.get(line.player_name.toLowerCase());
  return raw == null ? null : raw * size;
}

/** `rows` must be squad rows (everyone on your team), oldest first. */
export function compareSquad(rows: Row[], members: SquadMember[]): CompareRow[] {
  const people = members.length + 1;
  const games: Game[] = rows.map((row) => {
    const lines = [row.me, ...members.map((m) => memberLine(row, m)!)];
    return { row, lines, team: [row.me, ...row.mates], contribution: lines.map((l) => contributionOf(row, l)) };
  });
  const n = games.length;
  if (!n) return [];
  const seats: Seat[][] = Array.from({ length: people }, (_, i) => games.map((game) => ({ line: game.lines[i], game, row: game.row })));
  const out: CompareRow[] = [];

  const add = (
    group: CompareGroup, id: string, label: string, hint: string,
    value: (s: Seat[], i: number) => number | null, show: (v: number) => string,
    opts: { better?: CompareRow["better"]; highlight?: boolean } = {}
  ) => {
    const values = seats.map((s, i) => value(s, i));
    if (values.every((v) => v == null)) return;
    out.push({ group, id, label, hint, better: opts.better ?? "high", highlight: opts.highlight, values, display: values.map((v) => (v == null ? "–" : show(v))) });
  };
  const per = (k: StatKey) => (s: Seat[]) => avg(s.map((x) => x.line[k]));
  const total = (s: Seat[], k: StatKey) => sum(s.map((x) => x.line[k]));
  const teamTotal = (s: Seat[], k: StatKey) => sum(s.map((x) => sum(x.game.team.map((p) => p[k]))));
  const share = (test: (x: Seat) => boolean) => (s: Seat[]) => count(s, test) / n;
  const times = (test: (x: Seat) => boolean) => (s: Seat[]) => count(s, test);
  /** Strictly ahead of everyone else in the squad. */
  const leads = (x: Seat, i: number, k: StatKey) => x.game.lines.every((l, j) => j === i || x.line[k] > l[k]);
  /** Strictly top of the whole team, randoms included. */
  const topOfTeam = (x: Seat) => x.game.team.length > 1 && x.game.team.every((p) => p === x.line || x.line.score > p.score);

  // Attack
  add("attack", "score", "Score", "Average scoreboard points per game.", per("score"), f0, { highlight: true });
  add("attack", "goals", "Goals", "Goals per game.", per("goals"), f2);
  add("attack", "assists", "Assists", "Assists per game.", per("assists"), f2);
  add("attack", "shots", "Shots", "Shots per game.", per("shots"), f2);
  add("attack", "involvements", "Goals + assists", "Goals and assists per game, added together.", (s) => (total(s, "goals") + total(s, "assists")) / n, f2, { highlight: true });
  add("attack", "accuracy", "Shooting %", "How many of your shots go in.", (s) => ratio(total(s, "goals"), total(s, "shots")), pc, { highlight: true });
  add("attack", "shotsPerGoal", "Shots per goal", "Shots needed for each goal. Fewer is better.", (s) => ratio(total(s, "shots"), total(s, "goals")), f1, { better: "low" });
  add("attack", "involvementRate", "In on team goals", "Share of the team's goals you scored or assisted.", (s) => ratio(total(s, "goals") + total(s, "assists"), teamTotal(s, "goals")), pc, { highlight: true });
  add("attack", "assistsPerGoal", "Assists per goal", "Above 1 means more passer than finisher. Style, not a contest.", (s) => ratio(total(s, "assists"), total(s, "goals")), f2, { better: "none" });

  // Defence
  add("defence", "saves", "Saves", "Saves per game.", per("saves"), f2);
  add("defence", "saveRate", "Opponent shots saved", "Share of the other team's shots you saved.", (s) => ratio(total(s, "saves"), sum(s.map((x) => sum(x.row.opps.map((o) => o.shots))))), pc, { highlight: true });
  add("defence", "saveShare", "Share of team saves", "How much of the team's saving you did.", (s) => ratio(total(s, "saves"), teamTotal(s, "saves")), pc);

  // Versus
  const x = (label: string, k: StatKey, id: string, highlight = false) =>
    add("versus", id, label, `Games with the most ${k === "score" ? "points" : k} of your squad, out of ${n}. Ties count for nobody.`,
      (s, i) => count(s, (y) => leads(y, i, k)), f0, { highlight });
  x("Outscored the other" + (people > 2 ? "s" : ""), "score", "outscored", true);
  x("Most goals", "goals", "mostGoals");
  x("Most assists", "assists", "mostAssists");
  x("Most saves", "saves", "mostSaves");
  x("Most shots", "shots", "mostShots");
  add("versus", "sweeps", "Led every stat", "Games where you beat the rest of the squad on score, goals, assists, saves and shots.",
    (s, i) => count(s, (y) => (["score", "goals", "assists", "saves", "shots"] as const).every((k) => leads(y, i, k))), f0, { highlight: true });
  const gap = (y: Seat, i: number) => y.line.score - Math.max(...y.game.lines.filter((_, j) => j !== i).map((l) => l.score));
  add("versus", "biggestGap", "Biggest score gap", "Your biggest lead over the squad in one game.", (s, i) => Math.max(0, ...s.map((y) => gap(y, i))), (v) => (v ? `+${f0(v)}` : "0"));
  add("versus", "outscoreRun", "Longest run on top", "Most games in a row outscoring the rest of the squad.", (s, i) => longestRun(s, (y) => leads(y, i, "score")), f0);
  const threes = games.filter((g) => g.team.length === 3);
  if (threes.length >= 3) {
    const place = (p: number) => (s: Seat[]) =>
      count(s, (y) => y.game.team.length === 3 && 1 + count(y.game.team, (q) => q.score > y.line.score) === p) / threes.length;
    const note = `Where you finish on the team by score in 3v3 (${threes.length} games).`;
    add("versus", "first", "1st on the team", note, place(1), pc);
    add("versus", "second", "2nd on the team", note, place(2), pc, { better: "none" });
    add("versus", "third", "3rd on the team", `${note} Lower is better.`, place(3), pc, { better: "low" });
  }

  // Carrying
  const contribs = (s: Seat[], i: number) => s.map((y) => y.game.contribution[i]).filter((v): v is number => v != null);
  add("carrying", "contribution", "Contribution", "100 is a fair share of the team's work.", (s, i) => avg(contribs(s, i)), f0, { highlight: true });
  add("carrying", "carried", "Games carried", `Games with a contribution of ${CARRIED} or more.`, (s, i) => count(contribs(s, i), (v) => v >= CARRIED), f0, { highlight: true });
  add("carrying", "gotCarried", "Got carried", `Games with a contribution of ${GOT_CARRIED} or less. Lower is better.`, (s, i) => count(contribs(s, i), (v) => v <= GOT_CARRIED), f0, { better: "low" });
  add("carrying", "mvps", "MVPs", "Times you were MVP together.", times((y) => y.line.is_mvp), f0);
  add("carrying", "mvpRun", "Longest MVP streak", "Most MVPs in a row.", (s) => longestRun(s, (y) => y.line.is_mvp), f0);
  add("carrying", "winWhenTop", "Win rate as top scorer", "How often you win when you lead the squad in score. Needs 3 games.", (s, i) => {
    const led = s.filter((y) => leads(y, i, "score"));
    return led.length >= 3 ? count(led, (y) => y.row.win) / led.length : null;
  }, pc, { highlight: true });
  add("carrying", "topInLoss", "Top scorer in a loss", "Losses where you still led the team in score.", times((y) => !y.row.win && topOfTeam(y)), f0);

  // Consistency and form
  const scores = seats.map((s) => s.map((y) => y.line.score));
  if (n >= 8) {
    const ranges = scores.map((v): [number, number] => [quantile(v, 0.25), quantile(v, 0.75)]);
    out.push({
      group: "consistency", id: "range", label: "Usual score", hint: "The middle half of your games land in this range.", better: "none", highlight: true,
      values: ranges.map(([a, b]) => (a + b) / 2), display: ranges.map(([a, b]) => `${f0(a)}–${f0(b)}`), ranges,
    });
    add("consistency", "floor", "On a bad day", "One game in ten is at or below this score.", (_, i) => quantile(scores[i], 0.1), f0);
    add("consistency", "ceiling", "On a great day", "One game in ten is at or above this score.", (_, i) => quantile(scores[i], 0.9), f0);
    add("consistency", "swing", "Score swing", "How much your score moves from game to game, relative to your average. Lower is steadier.", (_, i) => {
      const m = avg(scores[i])!;
      return m ? Math.sqrt(avg(scores[i].map((v) => (v - m) ** 2))!) / m : null;
    }, pc, { better: "low" });
  }
  add("consistency", "scoredIn", "Games with a goal", "Share of games where you scored.", share((y) => y.line.goals > 0), pc);
  add("consistency", "assistedIn", "Games with an assist", "Share of games where you set one up.", share((y) => y.line.assists > 0), pc);
  add("consistency", "savedIn", "Games with a save", "Share of games where you made a save.", share((y) => y.line.saves > 0), pc);
  if (n >= 15) add("consistency", "form", "Last 10 vs usual", "Average score in your last 10 together, against all the earlier ones.", (_, i) => avg(scores[i].slice(-10))! - avg(scores[i].slice(0, -10))!, signed, { highlight: true });
  add("consistency", "streakNow", "Scoring streak now", "Games in a row with a goal, up to your latest.", (s) => currentRun(s, (y) => y.line.goals > 0), f0);
  add("consistency", "streakBest", "Best scoring streak", "Most games in a row with a goal.", (s) => longestRun(s, (y) => y.line.goals > 0), f0);
  add("consistency", "drought", "Longest drought", "Most games in a row without a goal. Lower is better.", (s) => longestRun(s, (y) => y.line.goals === 0), f0, { better: "low" });
  const scoreWhere = (win: boolean) => (s: Seat[]) => { const g = s.filter((y) => y.row.win === win); return g.length >= 3 ? avg(g.map((y) => y.line.score)) : null; };
  add("consistency", "inWins", "Score in wins", "Average score when you win together.", scoreWhere(true), f0);
  add("consistency", "inLosses", "Score in losses", "Average score when you lose together.", scoreWhere(false), f0);

  // Records
  const record = (id: string, label: string, k: StatKey, highlight = false) => {
    const best = seats.map((s) => s.reduce((a, b) => (b.line[k] > a.line[k] ? b : a)));
    out.push({
      group: "records", id, label, hint: "Best single game together. Tap a number to open that game.", better: "high", highlight,
      values: best.map((b) => b.line[k]), display: best.map((b) => f0(b.line[k])), gameIds: best.map((b) => b.row.game.id),
    });
  };
  record("bestScore", "Highest score", "score", true);
  record("bestGoals", "Most goals in a game", "goals");
  record("bestAssists", "Most assists in a game", "assists");
  record("bestSaves", "Most saves in a game", "saves");

  // Fun
  add("fun", "hatTricks", "Hat tricks", "Games with 3 or more goals.", times((y) => y.line.goals >= 3), f0, { highlight: true });
  add("fun", "playmaker", "Playmaker games", "Games with 3 or more assists.", times((y) => y.line.assists >= 3), f0);
  add("fun", "brickWall", "Brick wall games", "Games with 5 or more saves.", times((y) => y.line.saves >= 5), f0);
  add("fun", "oneManShow", "One-player show", "Games where you scored every goal your team got.", times((y) => y.line.goals > 0 && y.line.goals === y.row.goalsFor), f0);
  add("fun", "silentMvp", "Silent MVP", "MVP without scoring a goal.", times((y) => y.line.is_mvp && y.line.goals === 0), f0);
  add("fun", "robbed", "Robbed of MVP", "Top scorer on the winning team, but somebody else got MVP.", times((y) => y.row.win && topOfTeam(y) && !y.line.is_mvp && y.game.team.some((p) => p.is_mvp)), f0, { better: "none" });
  add("fun", "passenger", "Passenger games", "No goals, assists or saves. Lower is better.", times((y) => y.line.goals + y.line.assists + y.line.saves === 0), f0, { better: "low" });
  add("fun", "ballHog", "All shots, no goals", "5 or more shots without scoring. Lower is better.", times((y) => y.line.shots >= 5 && y.line.goals === 0), f0, { better: "low" });

  // A count nobody has managed yet says nothing.
  return out.filter((r) => (r.group !== "fun" && r.id !== "sweeps" && r.id !== "topInLoss") || r.values.some((v) => v));
}

// ── As a team ──────────────────────────────────────────────────────────────

export type TeamStats = { conceded: number; shotsFaced: number; cleanSheets: number; winStreak: number; biggestWin: { margin: number; gameId: string; score: string } | null };

export function teamStats(rows: Row[]): TeamStats {
  const wins = rows.filter((r) => r.win);
  const big = wins.length ? wins.reduce((a, b) => (b.goalsFor - b.goalsAgainst > a.goalsFor - a.goalsAgainst ? b : a)) : null;
  return {
    conceded: avg(rows.map((r) => r.goalsAgainst)) ?? 0,
    shotsFaced: avg(rows.map((r) => sum(r.opps.map((o) => o.shots)))) ?? 0,
    cleanSheets: count(rows, (r) => r.goalsAgainst === 0),
    winStreak: longestRun(rows, (r) => r.win),
    biggestWin: big && { margin: big.goalsFor - big.goalsAgainst, gameId: big.game.id, score: `${big.goalsFor}–${big.goalsAgainst}` },
  };
}

// ── When and where ─────────────────────────────────────────────────────────

export type Split = { label: string; games: number; wins: number; scores: number[] };

export function splits(rows: Row[], members: SquadMember[], bucket: (r: Row) => string | null, order?: readonly string[], minGames = 3): Split[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = bucket(r);
    if (k) groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out = [...groups].filter(([, g]) => g.length >= minGames).map(([label, g]) => ({
    label, games: g.length, wins: count(g, (r) => r.win),
    scores: [avg(g.map((r) => r.me.score))!, ...members.map((m) => avg(g.map((r) => memberLine(r, m)!.score))!)],
  }));
  return order ? out.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)) : out.sort((a, b) => b.games - a.games);
}

export const timeOfDay = (r: Row) => {
  const h = new Date(r.at).getHours();
  return TIME_BUCKETS.find((t) => h >= t.from && h < t.to)?.label ?? null;
};
export const weekday = (r: Row) => WEEKDAYS[(new Date(r.at).getDay() + 6) % 7];
export const playType = (r: Row) =>
  r.game.game_type === "tournament" ? "Tournament" : r.game.game_type === "casual" ? "Casual" : r.game.game_type === "competitive" ? "Ranked" : null;

// ── Together vs apart ──────────────────────────────────────────────────────

export type Lift = {
  withGames: number;
  withoutGames: number;
  rows: Array<{ id: string; label: string; together: number; apart: number; kind: "score" | "rate" | "pct" | "mmr" }>;
};

/**
 * One person's numbers with the squad against their numbers without it.
 * Scores run higher in smaller modes, so each mode is compared with itself and
 * the results are weighted by how much of the time together was in that mode.
 * Null when no mode has `min` games on both sides.
 */
export function withWithout(rows: Row[], others: PlayerMatchTarget[], min = 3): Lift | null {
  const team = rows.filter((r) => r.teamSize > 1);
  const isWith = (r: Row) => others.every((t) => r.mates.some((p) => matchesTarget(p, t)));
  const isApart = (r: Row) => !others.some((t) => r.mates.some((p) => matchesTarget(p, t)));
  const modes = [...new Set(team.map((r) => r.game.game_mode))]
    .map((mode) => {
      const g = team.filter((r) => r.game.game_mode === mode);
      return { on: g.filter(isWith), off: g.filter(isApart) };
    })
    .filter((m) => m.on.length >= min && m.off.length >= min);
  if (!modes.length) return null;

  const weighted = (value: (g: Row[]) => number | null) => {
    let on = 0, off = 0, w = 0;
    for (const m of modes) {
      const a = value(m.on), b = value(m.off);
      if (a == null || b == null) continue;
      on += a * m.on.length; off += b * m.on.length; w += m.on.length;
    }
    return w ? { together: on / w, apart: off / w } : null;
  };
  const mean = (k: StatKey) => (g: Row[]) => avg(g.map((r) => r.me[k]));
  const mmr = (g: Row[]) => { const v = g.map((r) => r.me.mmr_change).filter((c): c is number => c != null); return v.length >= min ? avg(v) : null; };
  const defs: Array<[string, string, Lift["rows"][number]["kind"], (g: Row[]) => number | null]> = [
    ["win", "Win rate", "pct", (g) => count(g, (r) => r.win) / g.length],
    ["score", "Score", "score", mean("score")],
    ["goals", "Goals", "rate", mean("goals")],
    ["assists", "Assists", "rate", mean("assists")],
    ["saves", "Saves", "rate", mean("saves")],
    ["shots", "Shots", "rate", mean("shots")],
    ["accuracy", "Shooting %", "pct", (g) => ratio(sum(g.map((r) => r.me.goals)), sum(g.map((r) => r.me.shots)))],
    ["mmr", "MMR per game", "mmr", mmr],
  ];
  return {
    withGames: sum(modes.map((m) => m.on.length)),
    withoutGames: sum(modes.map((m) => m.off.length)),
    rows: defs.flatMap(([id, label, kind, value]) => { const v = weighted(value); return v ? [{ id, label, kind, ...v }] : []; }),
  };
}

/** Total MMR gained with the whole squad, and in team games with none of them. */
export function mmrSplit(rows: Row[], members: SquadMember[]) {
  const known = rows.filter((r) => r.teamSize > 1 && r.me.mmr_change != null);
  const has = (r: Row, m: SquadMember) => r.mates.some((p) => matchesTarget(p, m.target));
  const side = (g: Row[]) => ({ games: g.length, total: sum(g.map((r) => r.me.mmr_change!)) });
  return { together: side(known.filter((r) => members.every((m) => has(r, m)))), apart: side(known.filter((r) => !members.some((m) => has(r, m)))) };
}

/**
 * When someone else in the squad is below their own average, how often is this
 * person above theirs? Averages are per mode, for the reason given above.
 */
export function stepsUp(rows: Row[], members: SquadMember[], min = 5): Array<{ games: number; rate: number } | null> {
  const linesOf = (r: Row) => [r.me, ...members.map((m) => memberLine(r, m)!)];
  const usual = new Map<string, number[]>();
  for (const mode of new Set(rows.map((r) => r.game.game_mode))) {
    const g = rows.filter((r) => r.game.game_mode === mode).map(linesOf);
    usual.set(mode, g[0].map((_, i) => avg(g.map((l) => l[i].score))!));
  }
  return [0, ...members.map((_, i) => i + 1)].map((i) => {
    const hit = rows.filter((r) => linesOf(r).some((l, j) => j !== i && l.score < usual.get(r.game.game_mode)![j]));
    if (hit.length < min) return null;
    return { games: hit.length, rate: count(hit, (r) => linesOf(r)[i].score > usual.get(r.game.game_mode)![i]) / hit.length };
  });
}

// ── Tournaments ────────────────────────────────────────────────────────────

/** Tournaments these games belong to, newest first, with the record in them. */
export function tournamentRuns(rows: Row[]): Array<{ id: string; games: number; wins: number }> {
  const runs = new Map<string, { id: string; games: number; wins: number; last: number }>();
  for (const r of rows) {
    for (const t of (r.game as { tournament_games?: Array<{ tournament_id: string }> | null }).tournament_games ?? []) {
      const run = runs.get(t.tournament_id) ?? { id: t.tournament_id, games: 0, wins: 0, last: 0 };
      run.games++;
      if (r.win) run.wins++;
      run.last = Math.max(run.last, r.at);
      runs.set(t.tournament_id, run);
    }
  }
  return [...runs.values()].sort((a, b) => b.last - a.last).map(({ id, games, wins }) => ({ id, games, wins }));
}

const ROUNDS = [["round_1", "Round 1"], ["round_2", "Round 2"], ["quarter_final", "Quarter-final"], ["semi_final", "Semi-final"], ["final", "Final"]] as const;

/** Furthest round reached in finished runs: "Champions", or the round you went out in. */
export function bestFinish(runs: Array<{ status: string; outcome: string | null; current_round: string }>): string | null {
  const done = runs.filter((t) => t.status !== "active");
  if (!done.length) return null;
  if (done.some((t) => t.outcome === "winner")) return "Champions";
  const i = Math.max(...done.map((t) => ROUNDS.findIndex(([k]) => k === t.current_round)));
  return i < 0 ? null : ROUNDS[i][1];
}
