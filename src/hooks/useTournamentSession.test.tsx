import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => import("@/test/fakeSupabase"));
const user = vi.hoisted(() => ({ id: "kai" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));

import { db, flags, resetDb } from "@/test/fakeSupabase";
import { requestTournamentSync, useTournamentSession } from "./useTournamentSession";

const tournament = () => db.tournaments[0];
const setup = (round = "round_1", status = "joined") => {
  resetDb();
  db.tournaments = [{ id: "t1", user_id: "jon", game_mode: "2v2", tournament_type: "soccar", status: "active", outcome: null, current_round: round }];
  db.tournament_participants = [{ id: "p1", tournament_id: "t1", user_id: "jon", status: "joined" }, { id: "p2", tournament_id: "t1", user_id: "kai", status }];
  db.profiles = [{ user_id: "jon", username: "jon", rl_account_name: "Jon" }];
  db.games = [{ id: "g1", result: "win" }, { id: "g2", result: "loss" }, { id: "g3", result: "win" }];
  db.tournament_games = [];
};
const open = async () => {
  const h = renderHook(() => useTournamentSession());
  await waitFor(() => expect(h.result.current.loading).toBe(false));
  return h;
};

describe("useTournamentSession as an invited teammate", () => {
  beforeEach(() => { localStorage.clear(); setup(); vi.restoreAllMocks(); });

  it("moves the round on when the teammate logs a win", async () => {
    const { result } = await open();
    let out: unknown;
    await act(async () => { out = await result.current.linkGame("g1"); });
    expect(out).toEqual({ action: "advanced", nextRound: "round_2" });
    expect(tournament().current_round).toBe("round_2");
    expect(result.current.currentRound).toBe("round_2");
  });

  it("ends the run when the teammate logs a loss", async () => {
    const { result } = await open();
    await act(async () => { await result.current.linkGame("g2"); });
    expect(tournament()).toMatchObject({ status: "completed", outcome: "eliminated" });
    expect(result.current.isActive).toBe(false);
  });

  it("uses the server's round and games, not this device's old copy", async () => {
    const { result } = await open();
    // The owner reached the semi-final and won its first game since we loaded.
    tournament().current_round = "semi_final";
    db.tournament_games.push({ id: "tg0", tournament_id: "t1", game_id: "g1", round: "semi_final", game_number: 1 });
    let out: unknown;
    await act(async () => { out = await result.current.linkGame("g3"); });
    expect(out).toEqual({ action: "advanced", nextRound: "final" });
    expect(db.tournament_games[1]).toMatchObject({ round: "semi_final", game_number: 2 });
  });

  it("says so when the server refuses the update or the run is over", async () => {
    const { result } = await open();
    flags.blockUpdates = true;
    await act(async () => { await expect(result.current.linkGame("g1")).rejects.toThrow(/couldn't be updated/); });
    expect(result.current.currentRound).toBe("round_1");

    flags.blockUpdates = false;
    tournament().status = "completed";
    const links = db.tournament_games.length;
    await act(async () => { await expect(result.current.linkGame("g3")).rejects.toThrow(/already ended/); });
    expect(db.tournament_games).toHaveLength(links);
  });

  it("finds an invite it missed while in the background", async () => {
    db.tournament_participants.pop();
    const { result } = await open();
    expect(result.current.pendingInvites).toHaveLength(0);
    db.tournament_participants.push({ id: "p2", tournament_id: "t1", user_id: "kai", status: "invited" });

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(result.current.pendingInvites[0]).toMatchObject({ tournament_id: "t1", inviter_name: "Jon" }));

    await act(async () => { await result.current.acceptInvite("t1"); });
    expect(result.current.isActive).toBe(true);
    expect(result.current.pendingInvites).toHaveLength(0);
  });

  it("keeps the tournament on screen when a re-check fails offline", async () => {
    const { result } = await open();
    flags.offline = true;
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    await act(async () => { requestTournamentSync(); await new Promise((r) => setTimeout(r, 20)); });
    expect(result.current.isActive).toBe(true);
  });

  it("puts the run back when a misread loss is corrected", async () => {
    const { result } = await open();
    await act(async () => { await result.current.linkGame("g2"); });
    expect(result.current.isActive).toBe(false);

    let out: unknown;
    await act(async () => { out = await result.current.correctResult("t1", "g2", "win"); });
    expect(out).toEqual({ action: "advanced", nextRound: "round_2" });
    expect(tournament()).toMatchObject({ status: "active", outcome: null, current_round: "round_2" });
    expect(result.current.currentRound).toBe("round_2");
  });

  it("won't change a result once a later round is played", async () => {
    const { result } = await open();
    await act(async () => { await result.current.linkGame("g1"); });
    await act(async () => { await result.current.linkGame("g3"); });
    await act(async () => { await expect(result.current.correctResult("t1", "g1", "loss")).rejects.toThrow(/later round/); });
    expect(db.games[0].result).toBe("win");
    expect(tournament().current_round).toBe("quarter_final");
  });

  it("keeps a replaced game in its own round", async () => {
    const { result } = await open();
    await act(async () => { await result.current.linkGame("g1"); });
    // "Use my version" points the existing bracket entry at the new game first.
    db.tournament_games[0].game_id = "g3";
    await act(async () => { await result.current.linkGame("g3"); });
    expect(db.tournament_games).toHaveLength(1);
    expect(tournament().current_round).toBe("round_2");
  });

  it("closes a forgotten run, but not one still being played", async () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    tournament().created_at = hoursAgo(8);
    db.tournament_games = [{ id: "tg", tournament_id: "t1", game_id: "g1", round: "round_1", game_number: 1, created_at: hoursAgo(1) }];
    const playing = await open();
    expect(playing.result.current.isActive).toBe(true);
    playing.unmount();

    db.tournament_games[0].created_at = hoursAgo(7);
    const forgotten = await open();
    expect(forgotten.result.current.isActive).toBe(false);
    expect(tournament()).toMatchObject({ status: "completed", outcome: null });
  });
});
