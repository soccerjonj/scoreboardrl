import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => import("@/test/fakeSupabase"));
import { db, resetDb, supabase } from "@/test/fakeSupabase";
import { bracketUndoFor, standingAfter } from "./tournamentProgress";

describe("standingAfter", () => {
  it("plays single games early and best of three from the semi-final", () => {
    expect(standingAfter("round_1", ["win"]).result).toEqual({ action: "advanced", nextRound: "round_2" });
    expect(standingAfter("quarter_final", ["loss"]).result).toEqual({ action: "eliminated", round: "quarter_final" });
    expect(standingAfter("semi_final", ["loss", "win"]).result).toEqual({ action: "bo3_continue", wins: 1, losses: 1, round: "semi_final" });
    expect(standingAfter("final", ["win", "loss", "win"]).standing).toEqual({ current_round: "final", status: "completed", outcome: "winner" });
  });
  it("ignores a game replaced by a teammate's version", () => {
    expect(standingAfter("round_1", ["duplicate"]).standing).toEqual({ current_round: "round_1", status: "active", outcome: null });
  });
});

describe("deleting a tournament game", () => {
  const now = () => new Date().toISOString();
  const run = (t: Record<string, unknown>, rounds: string[]) => {
    db.tournaments = [{ id: "t1", user_id: "jon", created_at: now(), ...t }];
    db.games = rounds.map((_, i) => ({ id: `g${i + 1}`, result: "win" }));
    db.tournament_games = rounds.map((round, i) => ({ id: `l${i}`, tournament_id: "t1", game_id: `g${i + 1}`, round, game_number: 1, created_at: now() }));
  };
  const remove = async (id: string) => {
    const undo = await bracketUndoFor(id);
    await supabase.from("games").delete().eq("id", id);
    await undo?.();
    return db.tournaments[0];
  };
  beforeEach(resetDb);

  it("goes back to that round after a loss or a win", async () => {
    run({ status: "completed", outcome: "eliminated", current_round: "round_2" }, ["round_1", "round_2"]);
    expect(await remove("g2")).toMatchObject({ status: "active", outcome: null, current_round: "round_2" });
    expect(await remove("g1")).toMatchObject({ status: "active", current_round: "round_1" });
  });
  it("leaves the bracket alone when a later round was played or the run is old", async () => {
    run({ status: "active", outcome: null, current_round: "quarter_final" }, ["round_1", "round_2"]);
    expect(await remove("g1")).toMatchObject({ current_round: "quarter_final" });

    run({ status: "completed", outcome: "eliminated", current_round: "round_1", created_at: "2026-05-10T18:00:00Z" }, ["round_1"]);
    db.tournament_games[0].created_at = "2026-05-10T18:11:00Z";
    expect(await remove("g1")).toMatchObject({ status: "completed", outcome: "eliminated" });
  });
});
