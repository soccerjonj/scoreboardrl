import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** A tiny in-memory Supabase: enough filtering to run the hook for real. */
const { db, flags, client } = vi.hoisted(() => {
  type Rec = Record<string, unknown>;
  const db: Record<string, Rec[]> = {};
  const flags = { offline: false, blockUpdates: false };
  const from = (table: string) => {
    const filters: Array<(r: Rec) => boolean> = [];
    let op: "select" | "insert" | "update" = "select";
    let values: Rec = {};
    let single = false;
    const run = () => {
      if (flags.offline) return { data: null, error: new Error("Failed to fetch") };
      const all = (db[table] ??= []);
      let rows: Rec[];
      if (op === "insert") {
        rows = [{ id: `${table}-${all.length + 1}`, ...values }];
        all.push(...rows);
      } else {
        const view = table === "tournament_participants" ? all.map((r) => ({ ...r, tournaments: db.tournaments.find((t) => t.id === r.tournament_id) })) : all;
        rows = view.filter((r) => filters.every((f) => f(r)));
        if (op === "update") {
          rows = flags.blockUpdates ? [] : all.filter((r) => filters.every((f) => f(r)));
          rows.forEach((r) => Object.assign(r, values));
        }
      }
      return { data: single ? (rows[0] ? { ...rows[0] } : null) : rows.map((r) => ({ ...r })), error: null };
    };
    const get = (r: Rec, path: string) => path.split(".").reduce<unknown>((o, k) => (o as Rec)?.[k], r);
    const q: Rec = {
      select: () => q, order: () => q, limit: () => q,
      insert: (v: Rec) => { op = "insert"; values = v; return q; },
      update: (v: Rec) => { op = "update"; values = v; return q; },
      eq: (c: string, v: unknown) => { filters.push((r) => get(r, c) === v); return q; },
      in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(get(r, c))); return q; },
      single: () => { single = true; return q; },
      maybeSingle: () => { single = true; return q; },
      then: (ok: (x: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  const channel = () => { const c: Rec = { on: () => c, subscribe: () => c }; return c; };
  return { db, flags, client: { from, channel, removeChannel: () => {} } };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: client }));
const user = vi.hoisted(() => ({ id: "kai" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));

import { requestTournamentSync, useTournamentSession } from "./useTournamentSession";

const tournament = () => db.tournaments[0];
const setup = (round = "round_1", status = "joined") => {
  for (const k of Object.keys(db)) delete db[k];
  flags.offline = flags.blockUpdates = false;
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
    await act(async () => { out = await result.current.linkGame("g1", "win"); });
    expect(out).toEqual({ action: "advanced", nextRound: "round_2" });
    expect(tournament().current_round).toBe("round_2");
    expect(result.current.currentRound).toBe("round_2");
  });

  it("ends the run when the teammate logs a loss", async () => {
    const { result } = await open();
    await act(async () => { await result.current.linkGame("g2", "loss"); });
    expect(tournament()).toMatchObject({ status: "completed", outcome: "eliminated" });
    expect(result.current.isActive).toBe(false);
  });

  it("uses the server's round and games, not this device's old copy", async () => {
    const { result } = await open();
    // The owner reached the semi-final and won its first game since we loaded.
    tournament().current_round = "semi_final";
    db.tournament_games.push({ id: "tg0", tournament_id: "t1", game_id: "g1", round: "semi_final", game_number: 1 });
    let out: unknown;
    await act(async () => { out = await result.current.linkGame("g3", "win"); });
    expect(out).toEqual({ action: "advanced", nextRound: "final" });
    expect(db.tournament_games[1]).toMatchObject({ round: "semi_final", game_number: 2 });
  });

  it("says so when the server refuses the update or the run is over", async () => {
    const { result } = await open();
    flags.blockUpdates = true;
    await act(async () => { await expect(result.current.linkGame("g1", "win")).rejects.toThrow(/couldn't be updated/); });
    expect(result.current.currentRound).toBe("round_1");

    flags.blockUpdates = false;
    tournament().status = "completed";
    const links = db.tournament_games.length;
    await act(async () => { await expect(result.current.linkGame("g3", "win")).rejects.toThrow(/already ended/); });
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
});
