import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => import("@/test/fakeSupabase"));
const user = vi.hoisted(() => ({ id: "jon" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user, loading: false }) }));
vi.mock("@/components/layout/AppLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/lib/playerLinking", () => ({ lookupProfilesByPlayerNames: async () => [] }));
vi.mock("@/lib/appConfig", () => ({ screenshotsEnabled: async () => false }));

// Stands in for taking a photo: one button per scoreboard the parser could return.
const board = (mode: string, result: string) => ({
  game_mode: mode, game_type: "competitive", result, new_rank_tier: "diamond_2", new_rank_division: "III",
  players: ["Jon", "Kai", "Opp1", "Opp2"].map((name, i) => ({ rank_tier: i === 2 ? "plat_3" : "diamond_1", rank_division: "I", name, team: i < 2 ? "blue" : "orange", score: 300, goals: 1, assists: 0, saves: 1, shots: 2, is_mvp: false })),
});
vi.mock("@/components/game/ScoreboardUploader", () => ({
  default: ({ onParsed }: { onParsed: (d: unknown, f: File) => void }) => (
    <>
      {[["2v2", "win"], ["2v2", "loss"], ["3v3", "win"], ["rumble_3v3", "win"]].map(([m, r]) => (
        <button key={m + r} onClick={() => onParsed(board(m, r), new File(["x"], "a.png", { type: "image/png" }))}>photo {m} {r}</button>
      ))}
      <button onClick={() => { const b = board("2v2", "loss"); b.players[0].goals = 4; onParsed(b, new File(["x"], "a.png", { type: "image/png" })); }}>photo 5-2 called a loss</button>
    </>
  ),
}));

import { db, flags, resetDb } from "@/test/fakeSupabase";
import LogGame from "./LogGame";
import StartTournamentSheet from "@/components/tournament/StartTournamentSheet";

const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
const run = () => db.tournaments.at(-1)!;

beforeEach(() => {
  localStorage.clear();
  resetDb();
  window.scrollTo = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  db.profiles = [{ user_id: "jon", rl_account_name: "Jon", username: "jon" }, { user_id: "kai", rl_account_name: "Kai", username: "kai" }];
  db.tournaments = [{ id: "t1", user_id: "jon", game_mode: "2v2", tournament_type: "soccar", status: "active", outcome: null, current_round: "round_1", created_at: new Date().toISOString() }];
  db.tournament_participants = [{ id: "p1", tournament_id: "t1", user_id: "jon", is_owner: true, status: "joined" }];
  db.games = [];
  db.tournament_games = [];
});

const Where = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output>; };
const openLog = async () => {
  render(<MemoryRouter><LogGame /><Where /></MemoryRouter>);
  await screen.findByText(/Tournament · 2v2 Soccar · Round 1/);
};

describe("logging games in a tournament", () => {
  it("is ready for the next photo after a win, with nothing left to save twice", async () => {
    await openLog();
    await click("photo 2v2 win");
    await screen.findByText("Counts as Round 1 of your 2v2 run");
    await click("Save game");
    await click(/Log Round 2/);
    await screen.findByRole("button", { name: "photo 2v2 win" });
    expect(screen.queryByRole("button", { name: "Save game" })).toBeNull();
    await screen.findByText(/Round 2/);
    expect(db.games).toHaveLength(1);
    expect(run().current_round).toBe("round_2");
  });

  it("lets a misread loss be turned into a win", async () => {
    await openLog();
    await click("photo 2v2 loss");
    await click("Save game");
    await screen.findByText("Eliminated");
    await click(/Change it to a win/);
    await screen.findByText(/Advancing/);
    expect(db.games[0].result).toBe("win");
    expect(run()).toMatchObject({ status: "active", outcome: null, current_round: "round_2" });
  });

  it("goes by the goals when the photo reader calls the result wrong", async () => {
    await openLog();
    await click("photo 5-2 called a loss");
    await click("Save game");
    await screen.findByRole("button", { name: /Log Round 2/ });
    expect(db.games[0].result).toBe("win");
  });

  it("shows the finished run after a knockout instead of offering another", async () => {
    await openLog();
    await click("photo 2v2 loss");
    await click("Save game");
    await click("Close");
    await screen.findByText("/tournaments?focus=t1");
    expect(db.tournaments).toHaveLength(1);
    expect(run()).toMatchObject({ status: "completed", outcome: "eliminated" });
  });

  it("keeps a ranked game out of the bracket", async () => {
    await openLog();
    await click("photo 3v3 win");
    await screen.findByText(/Your bracket won't move/);
    await click("Save game");
    await waitFor(() => expect(db.game_players).toHaveLength(4));
    expect(db.games[0]).toMatchObject({ game_type: "competitive", tournament_type: null });
    expect(db.tournament_games).toHaveLength(0);
    expect(run().current_round).toBe("round_1");
  });
});

describe("saving a ranked photo", () => {
  const save = async () => {
    db.tournaments[0].status = "completed";
    render(<MemoryRouter><LogGame /></MemoryRouter>);
    await click("photo 2v2 win");
    await click("Save game");
  };

  it("saves ranks the reader wrote its own way, and yours from the Current Tier text", async () => {
    await save();
    await waitFor(() => expect(db.game_players).toHaveLength(4));
    expect(db.game_players.map((p) => [p.player_name, p.rank_tier, p.rank_division])).toEqual([
      ["Jon", "diamond_2", "III"], ["Kai", "diamond_1", "I"], ["Opp1", "platinum_3", "I"], ["Opp2", "diamond_1", "I"],
    ]);
  });

  it("leaves nothing behind when the players can't be saved", async () => {
    flags.failInsertInto = "game_players";
    await save();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save game" })).toBeEnabled());
    expect(db.games).toHaveLength(0);
  });
});

describe("a Rumble tournament", () => {
  it("counts a photo read as 3v3 Rumble", async () => {
    Object.assign(db.tournaments[0], { game_mode: "3v3", tournament_type: "rumble" });
    render(<MemoryRouter><LogGame /></MemoryRouter>);
    await screen.findByText(/Tournament · 3v3 Rumble · Round 1/);
    await click("photo rumble_3v3 win");
    await screen.findByText("Counts as Round 1 of your 3v3 run");
  });
});

describe("starting a tournament", () => {
  it("offers last time's setup and starts it in one tap", async () => {
    Object.assign(db.tournaments[0], { status: "completed", game_mode: "3v3", tournament_type: "rumble" });
    db.tournament_participants.push({ id: "p2", tournament_id: "t1", user_id: "kai", status: "joined" });
    db.friend_requests = [{ sender_id: "jon", receiver_id: "kai", status: "accepted" }];
    db.tournaments[0].outcome = "eliminated";
    render(<MemoryRouter><StartTournamentSheet open onOpenChange={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Kai" })).toHaveAttribute("aria-pressed", "true");
    await screen.findByText(/you went out in Round 1. This starts a new one/);
    await click("Start new 3v3 Rumble");
    await waitFor(() => expect(db.tournaments).toHaveLength(2));
    await waitFor(() => expect(db.notifications).toHaveLength(1));
    expect(run()).toMatchObject({ game_mode: "3v3", tournament_type: "rumble", status: "active" });
    expect(db.tournament_participants.filter((p) => p.tournament_id === run().id).map((p) => [p.user_id, p.status])).toEqual([["jon", "joined"], ["kai", "invited"]]);
  });
});
