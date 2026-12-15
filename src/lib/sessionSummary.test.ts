import { describe, expect, it } from "vitest";
import { buildTarget } from "./playerMatch";
import { buildSessionSummary } from "./sessionSummary";

const game = (id: string, mode: string, contribution: number, score: number) => ({
  id, played_at: `2026-12-01T20:0${id}:00Z`, game_mode: mode, game_type: "competitive", result: "win",
  game_players: [{ user_id: "me", player_name: "Me", team: "blue", score, goals: 1, assists: 0, saves: 0, shots: 1, is_mvp: false, contribution_score: contribution }],
});
const best = (games: ReturnType<typeof game>[]) => buildSessionSummary(games as never, buildTarget("me", ["Me"])).best?.gameId;

describe("session best game", () => {
  it("compares share against an even split, and ignores 1v1's automatic 100%", () => {
    expect(best([game("1", "1v1", 100, 900), game("2", "2v2", 55, 400), game("3", "3v3", 50, 450)])).toBe("3");
  });
  it("goes by score when every game was a 1v1", () => {
    expect(best([game("1", "1v1", 100, 300), game("2", "1v1", 100, 700)])).toBe("2");
  });
});
