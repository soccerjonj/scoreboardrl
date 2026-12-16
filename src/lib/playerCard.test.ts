import { describe, expect, it } from "vitest";
import { cardRank, cardRows, cardStats, nextTrophy, seasonCards, trophies, versusOpponents } from "./playerCard";
import { rankName, rankValue } from "./rankNames";
import { mergeSeasons } from "./seasons";
import { buildTarget } from "./playerMatch";
import { toRows, type EGame } from "./statsEngine";

const line = (name: string, team: string, over: object = {}) => ({
  user_id: name === "Me" ? "me" : null, player_name: name, team, score: 300, goals: 1, assists: 0, saves: 1, shots: 2, is_mvp: false, ...over,
});
const game = (day: string, over: Partial<EGame> & { me?: object; mate?: object; opp?: object } = {}): EGame => {
  const { me, mate, opp, ...g } = over;
  return {
    id: day, played_at: `${day}T20:00:00Z`, game_mode: "2v2", game_type: "competitive", result: "win",
    game_players: [line("Me", "blue", me), line("Mate", "blue", mate), line("O1", "orange", opp), line("O2", "orange", opp)], ...g,
  };
};
const rowsOf = (...games: EGame[]) => toRows(games, buildTarget("me", ["Me"]));
const days = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `2026-12-${String(from + i).padStart(2, "0")}`);

describe("rank names", () => {
  it("reads like the game", () => {
    expect(rankName("diamond_2", "I")).toBe("Diamond II · Div I");
    expect(rankName("grand_champion_3", "IV")).toBe("Grand Champ III · Div IV");
    expect(rankName("supersonic_legend", "I")).toBe("Supersonic Legend");
    expect(rankName("unranked", null)).toBe("Unranked");
    expect(rankValue("champion_1", "I")).toBeGreaterThan(rankValue("diamond_3", "IV"));
  });
});

describe("seasonCards", () => {
  it("makes one card per season, newest first", () => {
    const cards = seasonCards(rowsOf(game("2026-01-05"), game("2026-04-20"), game("2026-12-15")), mergeSeasons([]));
    expect(cards.map((c) => [c.title, c.rows.length])).toEqual([["Season 25", 1], ["Season 22", 1], ["Earlier games", 1]]);
  });
});

describe("cardRows", () => {
  it("leaves casual games out unless that's all there is", () => {
    const casual = game("2026-12-01", { game_type: "casual" });
    expect(cardRows(rowsOf(casual, game("2026-12-02")))).toHaveLength(1);
    expect(cardRows(rowsOf(casual))).toHaveLength(1);
  });
});

describe("cardStats", () => {
  it("copes with no games", () => {
    expect(cardStats([])).toMatchObject({ games: 0, wins: 0, best: 0, bars: [], versus: null, style: null, share: null });
  });
  it("waits for enough team games before naming a style", () => {
    expect(cardStats(rowsOf(...days(4).map((d) => game(d)))).style).toBeNull();
    const striker = cardStats(rowsOf(...days(6).map((d) => game(d, { me: { goals: 3, shots: 5 }, mate: { assists: 2, saves: 2 } }))));
    expect(striker.style).toBe("Striker");
    expect(striker.share).toEqual({ key: "goals", of: 0.75 });
  });
  it("draws the latest 40 games, scaled to the best of them", () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ ...game("2026-12-01", { me: { score: i === 0 ? 9000 : 100 + i } }), id: `g${i}`, played_at: new Date(Date.UTC(2026, 11, 1, 0, i * 10)).toISOString() }));
    const { bars } = cardStats(rowsOf(...many));
    expect(bars).toHaveLength(40);
    expect(bars.at(-1)).toMatchObject({ id: "g49", height: 1 });
  });
});

describe("versusOpponents", () => {
  it("compares with one average opponent", () => {
    const vs = versusOpponents(rowsOf(...days(3).map((d) => game(d, { me: { goals: 2 }, opp: { goals: 1 } }))))!;
    expect(vs[0]).toEqual({ key: "goals", mine: 2, theirs: 1 });
  });
  it("ignores games where nobody typed in the other team", () => {
    const blank = { score: 0, goals: 0, assists: 0, saves: 0, shots: 0 };
    expect(versusOpponents(rowsOf(...days(5).map((d) => game(d, { opp: blank }))))).toBeNull();
  });
});

describe("cardRank", () => {
  const ranks = [{ mode: "1v1", tier: "champion_1", division: "I", mmr: 1000 }, { mode: "2v2", tier: "diamond_2", division: "I", mmr: 920 }];
  it("uses the playlist they play most, with the season's peak", () => {
    expect(cardRank(rowsOf(game("2026-12-15", { me: { mmr: 982 } }), game("2026-12-16", { me: { mmr: 920 } })), ranks)).toMatchObject({ mode: "2v2", mmr: 920, peak: 982 });
  });
  it("falls back to their best rank, or none", () => {
    expect(cardRank([], ranks)).toMatchObject({ mode: "1v1", peak: null });
    expect(cardRank([], [])).toBeNull();
  });
  it("reads a past season from its own games", () => {
    const rows = rowsOf(game("2026-05-01", { me: { mmr: 800, rank_tier: "platinum_3", rank_division: "II" } }));
    expect(cardRank(rows, null)).toMatchObject({ tier: "platinum_3", mmr: 800 });
    expect(cardRank(rowsOf(game("2026-05-01")), null)).toBeNull();
  });
});

describe("trophies", () => {
  it("keeps records, the milestone reached and the highest rank", () => {
    const rows = rowsOf(...days(12).map((d, i) => game(d, { me: { goals: i === 4 ? 5 : 1, rank_tier: i === 2 ? "diamond_3" : "diamond_1" } })));
    const got = Object.fromEntries(trophies(rows, rows, [{ mode: "2v2", tier: "diamond_2", division: "I", mmr: 1 }], []).map((t) => [t.id, t]));
    expect(got.goals).toMatchObject({ value: "5", gameId: "2026-12-05" });
    expect(got.games).toMatchObject({ value: "10", at: rows[9].at });
    expect(got.rank).toMatchObject({ value: "Diamond III", at: rows[2].at });
    expect(got.streak.value).toBe("12");
    expect(got.saves).toBeUndefined(); // one save isn't a trophy
  });
  it("points at the next tournament round, then at the next milestone", () => {
    const run = { id: "t", status: "completed", outcome: "eliminated", current_round: "round_2" };
    expect(nextTrophy([], [run])).toMatch(/reach the quarter-finals .* best run is round 2/);
    expect(nextTrophy([], [])).toBe("log 10 games. You're at 0.");
    expect(trophies([], [], [], [{ ...run, outcome: "winner", current_round: "final" }])).toMatchObject([{ id: "won", value: "1" }]);
  });
});
