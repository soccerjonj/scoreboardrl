import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
import { REAL_NIGHT, sessionGame } from "@/test/sessionFixture";
import type { GGame } from "./gameView";
import { buildTarget } from "./playerMatch";
import { buildSessionRecap, recapText } from "./sessionRecap";

const ME = buildTarget("me", ["soccerjonj"]);
const FRIEND = { userId: "antho", name: "TwitchAnthoFN", avatarUrl: null };
const recap = (games: GGame[], history = games) => buildSessionRecap(history, games[games.length - 1].id, ME, [FRIEND]);
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 20, min)).toISOString();
const win = { win: true, me: [400, 2, 0, 1, 3] as [number, number, number, number, number], against: 1 };
const loss = { win: false, me: [200, 1, 0, 1, 3] as [number, number, number, number, number], against: 3 };

describe("a night with two tournaments and some ranked", () => {
  const r = recap(REAL_NIGHT)!;

  it("keeps each tournament run and ranked stretch apart, and says how each went", () => {
    expect(r.chapters.map((c) => [c.title, c.games.length, c.run?.label ?? `${c.mmr?.from} to ${c.mmr?.to}`])).toEqual([
      ["Ranked 2v2", 1, "954 to 942"],
      ["2v2 tournament", 1, "Out in round 1"],
      ["2v2 tournament", 2, "Out in round 2"],
      ["Ranked 2v2", 4, "942 to 920"],
    ]);
    expect([r.wins, r.losses, r.goalsFor, r.goalsAgainst]).toEqual([2, 6, 20, 31]);
    expect(r.mmr).toEqual({ mode: "2v2", from: 954, to: 920, net: -34, games: 5, rank: { tier: "diamond_2", division: "I" } });
  });
  it("leads with the best true thing", () => {
    expect(r.headline).toBe("One goal from the quarter-finals");
    expect(r.facts).toEqual(["Two tournaments: out in round 1, then out in round 2", "3 of 6 losses were by one goal"]);
  });
  it("counts the friend in every game, even where their name was misread", () => {
    expect(r.people.map((p) => [p.name, p.games, p.wins, p.goals, p.assists, p.saves, p.topScore])).toEqual([
      ["soccerjonj", 8, 2, 9, 3, 14, 796],
      ["TwitchAnthoFN", 8, 2, 11, 4, 8, 796],
    ]);
    expect(r.duoFacts).toEqual(["You set each other up for 7 of your 20 goals", "Same top score: 796 each"]);
  });
  it("adds up score and contribution, in total and per game", () => {
    expect(r.people.map((p) => [p.score, Math.round(p.score / p.games)])).toEqual([[3789, 474], [2983, 373]]);
    expect(r.people[0].contribution).toEqual({ total: 800, perGame: 100 }); // the fixture splits every game evenly
    const solo = [0, 8].map((m) => sessionGame({ at: at(m), mode: "1v1", ...win }));
    expect(recap(solo)!.people[0].contribution).toBeNull();
  });
  it("shows both players' best games", () => {
    expect(r.moments.map((m) => [m.who, m.text, m.where])).toEqual([
      ["soccerjonj", "Hat trick and MVP", "Tournament round 1, won 4–3"],
      ["soccerjonj", "6 saves", "Tournament round 2, lost 3–4"],
      ["TwitchAnthoFN", "Hat trick and MVP", "Ranked 2v2, won 4–2"],
      ["TwitchAnthoFN", "Hat trick", "Ranked 2v2, lost 3–4"],
    ]);
  });
  it("reads well as text", () => {
    expect(recapText(r)).toContain("2v2 tournament: Out in round 2 (4–3, 3–4)");
    expect(recapText(r)).toContain("2–6 over 8 games with TwitchAnthoFN");
  });
});

describe("tournament runs", () => {
  const run = (...rounds: Array<[string, boolean, number?]>) =>
    rounds.map(([round, won, n], i) => sessionGame({ at: at(i * 8), ...(won ? win : loss), run: ["T", round, n] }, i));
  const outcome = (games: GGame[]) => recap(games)!.chapters[0].run?.label;

  it("knows a title from a lost final, and a best of three that's still going", () => {
    const toFinal: Array<[string, boolean, number?]> = [["semi_final", true, 1], ["semi_final", true, 2], ["final", true, 1]];
    expect(outcome(run(...toFinal, ["final", true, 2]))).toBe("Won the tournament");
    expect(recap(run(...toFinal, ["final", true, 2]))!.headline).toBe("Won a tournament");
    expect(outcome(run(...toFinal, ["final", false, 2], ["final", false, 3]))).toBe("Lost the final");
    expect(outcome(run(...toFinal, ["final", false, 2]))).toBe("Final, 1–1");
  });
  it("doesn't call a run over when the next round was never logged", () => {
    expect(outcome(run(["round_1", true], ["round_2", true]))).toBe("Won round 2");
  });
  it("stays in one piece when ranked games are played between rounds", () => {
    const [a, b] = run(["round_1", true], ["round_2", false]);
    const r = recap([a, sessionGame({ at: at(4), ...win, mmr: [1000, 9] }), b])!;
    expect(r.chapters.map((c) => c.games.length)).toEqual([2, 1]);
  });
});

describe("honest numbers", () => {
  it("never adds MMR across playlists, or guesses a missing start", () => {
    const r = recap([
      sessionGame({ at: at(0), ...win, mmr: [1000, 10] }), sessionGame({ at: at(8), ...win, mmr: [1010, 10] }),
      sessionGame({ at: at(16), mode: "1v1", ...loss, mmr: [700, -9] }),
    ])!;
    expect(r.mmr).toMatchObject({ mode: "2v2", from: 990, to: 1010, net: 20 });
    expect(recap([sessionGame({ at: at(0), ...win }), sessionGame({ at: at(8), ...win })])!.mmr).toBeNull();
  });
  it("hides a score that contradicts the result", () => {
    const odd = sessionGame({ at: at(0), win: true, me: [300, 2, 0, 0, 2], against: 2 });
    expect(recap([odd, sessionGame({ at: at(8), ...win })])!.games[0].scoreKnown).toBe(false);
  });
  it("skips games you weren't in and needs at least two", () => {
    const other = { ...sessionGame({ at: at(8), ...win }), game_players: [] };
    expect(recap([other, sessionGame({ at: at(0), ...win })])).toBeNull();
  });
  it("doesn't dress up a bad night", () => {
    const r = recap([0, 1, 2, 3, 4].map((i) => sessionGame({ at: at(i * 8), ...loss }, i)))!;
    expect(r.headline).toBe("Five games of 2v2");
    expect(r.facts).toEqual([]);
  });
  it("only counts the sitting the game was part of", () => {
    const old = sessionGame({ at: "2026-11-30T12:00:00Z", ...loss });
    const tonight = [0, 1, 2].map((i) => sessionGame({ at: at(i * 8), ...win }, i));
    const r = recap(tonight, [old, ...tonight])!;
    expect([r.games.length, r.headline]).toEqual([3, "Unbeaten in 3 games"]);
    expect(r.people).toHaveLength(1);
  });
  it("leads with a rank gained, using the rank from before the session", () => {
    const before = sessionGame({ at: "2026-11-30T12:00:00Z", ...win, mmr: [990, 9], rank: ["diamond_3", "IV"] });
    const tonight = [sessionGame({ at: at(0), ...win, mmr: [1000, 10], rank: ["champion_1", "I"] }), sessionGame({ at: at(8), ...loss, mmr: [991, -9], rank: ["champion_1", "I"] })];
    expect(recap(tonight, [before, ...tonight])!.headline).toBe("Up to Champion I");
  });
});
