import { describe, expect, it } from "vitest";
import { buildTarget } from "@/lib/playerMatch";
import { averagesByMode, dayLabel, groupSessions, modeLabelOf, personalBestIds, viewGame, type GGame, type GPlayer } from "./gameView";

const me = buildTarget("u-me", ["Me"]);
const p = (name: string, team: string, s: Partial<GPlayer> = {}): GPlayer => ({
  user_id: name === "Me" ? "u-me" : null, player_name: name, team, score: 300, goals: 1, assists: 0, saves: 1, shots: 2, is_mvp: false, ...s,
});
const g = (id: string, at: string, result: string, players: GPlayer[], extra: Partial<GGame> = {}): GGame => ({
  id, played_at: at, game_mode: "2v2", game_type: "competitive", result, game_players: players, ...extra,
});

describe("viewGame", () => {
  it("puts the score in the user's perspective even when they're orange", () => {
    const v = viewGame(g("a", "2026-12-14T20:00:00", "win", [p("O", "blue", { goals: 1 }), p("Me", "orange", { goals: 2, mmr_change: 9 }), p("Kai", "orange", { goals: 1 })]), me);
    expect([v.goalsFor, v.goalsAgainst]).toEqual([3, 1]);
    expect(v.myTeam).toBe("orange");
    expect(v.mates.map((m) => m.player_name)).toEqual(["Kai"]);
    expect(v.mmrChange).toBe(9);
  });
  it("finds the tournament, which the API sends as one object", () => {
    const at = (tournament_games: GGame["tournament_games"]) => viewGame(g("a", "2026-12-14T20:00:00", "win", [p("Me", "blue")], { tournament_games }), me).tournamentId;
    expect(at({ tournament_id: "t1" })).toBe("t1");
    expect(at([{ tournament_id: "t1" }])).toBe("t1");
    expect([at(null), at([]), at(undefined)]).toEqual([null, null, null]);
  });
});

describe("groupSessions", () => {
  it("splits on a 3h gap and totals record and MMR", () => {
    const games = [
      g("3", "2026-12-14T21:10:00", "win", [p("Me", "blue", { mmr_change: 9 })]),
      g("2", "2026-12-14T21:00:00", "loss", [p("Me", "blue", { mmr_change: -8 })]),
      g("1", "2026-12-13T22:00:00", "win", [p("Me", "blue")]),
    ];
    const s = groupSessions(games, me, new Date("2026-12-14T23:00:00"));
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ label: "Tonight", wins: 1, losses: 1, mmr: 1 });
    expect(s[1]).toMatchObject({ label: "Yesterday", wins: 1, mmr: null });
  });
  it("labels older days by name or date", () => {
    const now = new Date("2026-12-14T12:00:00");
    expect(dayLabel(new Date("2026-12-10T12:00:00"), now)).toBe("Thursday");
    expect(dayLabel(new Date("2026-11-02T12:00:00"), now)).toBe("Nov 2");
  });
});

describe("helpers", () => {
  it("names modes", () => {
    expect(modeLabelOf({ game_mode: "2v2", game_type: "competitive" })).toBe("2v2 ranked");
    expect(modeLabelOf({ game_mode: "2v2", game_type: "casual" })).toBe("2v2 casual");
    expect(modeLabelOf({ game_mode: "3v3", game_type: "tournament", tournament_type: "soccar" })).toBe("3v3 tournament");
    expect(modeLabelOf({ game_mode: "3v3", game_type: "tournament", tournament_type: "rumble" })).toBe("3v3 Rumble tournament");
    expect(modeLabelOf({ game_mode: "rumble_3v3", game_type: "tournament", tournament_type: "rumble" })).toBe("3v3 Rumble tournament");
    expect(modeLabelOf({ game_mode: "2v2", game_type: "tournament", tournament_type: null })).toBe("2v2 tournament");
  });
  it("averages per mode and flags personal bests after 10 games", () => {
    const games = Array.from({ length: 10 }, (_, i) => g(`g${i}`, "2026-12-01T12:00:00", "win", [p("Me", "blue", { score: 100 + i * 10, goals: 0, saves: 0 })]));
    expect(averagesByMode(games, me)["2v2"].score).toBe(145);
    expect([...personalBestIds(games, me)]).toEqual(["g9"]);
    expect(personalBestIds(games.slice(0, 5), me).size).toBe(0);
  });
});

describe("groupSessions by teammates", () => {
  it("splits an evening by who you played with, and says who", async () => {
    const { groupSessions } = await import("./gameView");
    const me = { userId: "me", names: ["me"] };
    const g = (id: string, minutes: number, mate: string) => ({
      id, played_at: new Date(Date.UTC(2026, 11, 17, 19, minutes)).toISOString(), game_mode: "2v2", game_type: "competitive", result: "win", created_by: "me",
      game_players: [{ user_id: "me", player_name: "me", team: "blue", score: 1, goals: 0, assists: 0, saves: 0, shots: 0, is_mvp: false },
        { user_id: null, player_name: mate, team: "blue", score: 1, goals: 0, assists: 0, saves: 0, shots: 0, is_mvp: false }],
    });
    const groups = groupSessions([g("d", 90, "Kai"), g("c", 80, "Kai"), g("b", 10, "Drew"), g("a", 0, "Drew")] as never, me, new Date(Date.UTC(2026, 11, 18, 12)));
    expect(groups.map((s) => [s.games.map((x) => x.id).join(""), s.with.join()])).toEqual([["dc", "Kai"], ["ba", "Drew"]]);
  });
});
