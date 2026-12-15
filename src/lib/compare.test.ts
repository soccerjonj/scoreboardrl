import { describe, expect, it } from "vitest";
import { buildTarget } from "@/lib/playerMatch";
import { toRows, type EGame, type EPlayer } from "@/lib/statsEngine";
import { bestFinish, compareSquad, leader, longestRun, mmrSplit, playType, quantile, splits, stepsUp, tally, teamStats, tournamentRuns, withWithout } from "./compare";

const ME = buildTarget("me", ["Me"]);
const KAI = { key: "kai", target: buildTarget("kai", ["Kai"]) };
const RIO = { key: "rio", target: buildTarget("rio", ["Rio"]) };

type Line = Partial<Pick<EPlayer, "score" | "goals" | "assists" | "saves" | "shots" | "is_mvp" | "mmr_change">>;
const p = (name: string, team: string, l: Line = {}): EPlayer => ({
  user_id: ["Me", "Kai", "Rio"].includes(name) ? name.toLowerCase() : null, player_name: name, team,
  score: 0, goals: 0, assists: 0, saves: 0, shots: 0, is_mvp: false, ...l,
});
let n = 0;
const game = (win: boolean, blue: EPlayer[], orange: EPlayer[], extra: Partial<EGame> = {}): EGame => ({
  id: `g${++n}`, played_at: new Date(Date.UTC(2026, 10, 1, 18, n * 10)).toISOString(), game_mode: blue.length === 3 ? "3v3" : "2v2",
  game_type: "competitive", result: win ? "win" : "loss", game_players: [...blue, ...orange], ...extra,
});
const rowsOf = (games: EGame[]) => toRows(games, ME);
const opp = (l: Line = {}) => [p("O1", "orange", l), p("O2", "orange")];
const pick = (rows: ReturnType<typeof compareSquad>, id: string) => rows.find((r) => r.id === id)!;

describe("compareSquad", () => {
  const rows = rowsOf([
    game(true, [p("Me", "blue", { score: 500, goals: 2, assists: 1, saves: 1, shots: 4, is_mvp: true }), p("Kai", "blue", { score: 300, goals: 1, assists: 0, saves: 2, shots: 5 })], opp({ shots: 6, goals: 0 })),
    game(false, [p("Me", "blue", { score: 100, shots: 1 }), p("Kai", "blue", { score: 450, goals: 1, assists: 0, saves: 4, shots: 5 })], opp({ shots: 8, goals: 2 })),
  ]);
  const out = compareSquad(rows, [KAI]);

  it("computes rates from totals, not averages of averages", () => {
    expect(pick(out, "accuracy").values).toEqual([2 / 5, 2 / 10]);
    expect(pick(out, "involvementRate").values).toEqual([3 / 4, 2 / 4]);
    expect(pick(out, "saveRate").values).toEqual([1 / 14, 6 / 14]);
    expect(pick(out, "shotsPerGoal").values).toEqual([2.5, 5]);
  });

  it("counts head-to-head games, gaps and one-player shows", () => {
    expect(pick(out, "outscored").values).toEqual([1, 1]);
    expect(pick(out, "biggestGap").values).toEqual([200, 350]);
    expect(pick(out, "oneManShow").values).toEqual([0, 1]);
    expect(pick(out, "topInLoss").values).toEqual([0, 1]);
    expect(pick(out, "passenger").values).toEqual([1, 0]);
  });

  it("names winners, respecting lower-is-better, ties and style stats", () => {
    expect(leader(pick(out, "shotsPerGoal"))).toBe(0);
    expect(leader(pick(out, "outscored"))).toBe("tie");
    expect(leader(pick(out, "assistsPerGoal"))).toBeNull();
    expect(tally([pick(out, "accuracy"), pick(out, "saveRate"), pick(out, "outscored")], 2)).toEqual([1, 1]);
  });

  it("treats values that display the same as a tie", () => {
    expect(leader({ ...pick(out, "goals"), values: [1.421, 1.418], display: ["1.42", "1.42"] })).toBe("tie");
  });

  it("links records to their game and hides unearned fun counts", () => {
    expect(pick(out, "bestScore")).toMatchObject({ values: [500, 450], gameIds: [rows[0].game.id, rows[1].game.id] });
    expect(pick(out, "hatTricks")).toBeUndefined();
    expect(pick(out, "robbed")).toBeUndefined();
  });

  it("supports trios, including finishing position", () => {
    const trio = rowsOf(Array.from({ length: 4 }, (_, i) => game(true,
      [p("Me", "blue", { score: 300, goals: 1 }), p("Kai", "blue", { score: i ? 400 : 200 }), p("Rio", "blue", { score: 100 })], opp())));
    const r = compareSquad(trio, [KAI, RIO]);
    expect(pick(r, "outscored").values).toEqual([1, 3, 0]);
    expect(pick(r, "first").values).toEqual([0.25, 0.75, 0]);
    expect(pick(r, "third").values).toEqual([0, 0, 1]);
    expect(leader(pick(r, "first"))).toBe(1);
  });
});

describe("team, splits and runs", () => {
  it("finds clean sheets, streaks and the biggest win", () => {
    const line = [p("Me", "blue", { goals: 3 }), p("Kai", "blue")];
    const t = teamStats(rowsOf([game(true, line, opp()), game(true, line, opp({ goals: 2, shots: 4 })), game(false, line, opp({ goals: 4 }))]));
    expect(t).toMatchObject({ cleanSheets: 1, winStreak: 2, conceded: 2 });
    expect(t.biggestWin).toMatchObject({ margin: 3, score: "3–0" });
  });
  it("groups by play type and drops thin slots", () => {
    const line = [p("Me", "blue", { score: 200 }), p("Kai", "blue", { score: 300 })];
    const rows = rowsOf([...Array(3)].map(() => game(true, line, opp())).concat(game(true, line, opp(), { game_type: "casual" })));
    expect(splits(rows, [KAI], playType)).toEqual([{ label: "Ranked", games: 3, wins: 3, scores: [200, 300] }]);
  });
  it("has basic helpers", () => {
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(longestRun([1, 1, 0, 1], (x) => x === 1)).toBe(2);
  });
});

describe("together vs apart", () => {
  const two = (mate: string, score: number, win = true, mmr = 10) => game(win, [p("Me", "blue", { score, mmr_change: mmr }), p(mate, "blue", { score: 200 })], opp());
  const three = (score: number) => game(true, [p("Me", "blue", { score }), p("R1", "blue"), p("R2", "blue")], opp());

  it("compares each mode with itself so mode mix can't fake a lift", () => {
    // Same score with and without Kai in 2v2; low 3v3 scores without Kai must not count.
    const rows = rowsOf([...[1, 2, 3].map(() => two("Kai", 400)), ...[1, 2, 3].map(() => two("Rand", 400)), ...[1, 2, 3, 4].map(() => three(100))]);
    const lift = withWithout(rows, [KAI.target])!;
    expect(lift).toMatchObject({ withGames: 3, withoutGames: 3 });
    expect(lift.rows.find((r) => r.id === "score")).toMatchObject({ together: 400, apart: 400 });
  });
  it("is null without enough games on both sides", () => {
    expect(withWithout(rowsOf([1, 2, 3].map(() => two("Kai", 400))), [KAI.target])).toBeNull();
  });
  it("splits MMR", () => {
    expect(mmrSplit(rowsOf([two("Kai", 1), two("Kai", 1, false, -8), two("Rand", 1, true, 9)]), [KAI])).toEqual({ together: { games: 2, total: 2 }, apart: { games: 1, total: 9 } });
  });
  it("measures who steps up when the other is below average", () => {
    const g = (me: number, kai: number) => game(true, [p("Me", "blue", { score: me }), p("Kai", "blue", { score: kai })], opp());
    const rows = rowsOf([g(500, 100), g(500, 100), g(100, 500), g(100, 500)]);
    expect(stepsUp(rows, [KAI], 2)).toEqual([{ games: 2, rate: 1 }, { games: 2, rate: 1 }]);
    expect(stepsUp(rows, [KAI])).toEqual([null, null]);
  });
});

describe("tournaments", () => {
  it("groups games into runs with a record, newest first", () => {
    const line = [p("Me", "blue"), p("Kai", "blue")];
    const t = (id: string) => ({ tournament_games: [{ tournament_id: id }] }) as Partial<EGame>;
    const rows = rowsOf([game(true, line, opp(), t("a")), game(false, line, opp(), t("a")), game(true, line, opp()), game(true, line, opp(), t("b"))]);
    expect(tournamentRuns(rows)).toEqual([{ id: "b", games: 1, wins: 1 }, { id: "a", games: 2, wins: 1 }]);
  });
  it("names the best finish, ignoring runs still going", () => {
    const run = (current_round: string, outcome: string | null = "eliminated", status = "completed") => ({ current_round, outcome, status });
    expect(bestFinish([run("round_2"), run("semi_final"), run("final", null, "active")])).toBe("Semi-final");
    expect(bestFinish([run("round_2"), run("final", "winner")])).toBe("Champions");
    expect(bestFinish([run("final", null, "active")])).toBeNull();
  });
});
