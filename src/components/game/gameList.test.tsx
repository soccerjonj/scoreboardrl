import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { buildTarget } from "@/lib/playerMatch";
import type { GGame } from "@/lib/gameView";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u-me" }, loading: false }) }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
import { db, removedFiles, resetDb } from "@/test/fakeSupabase";
import GameList from "./GameList";
import { mergeSeasons } from "@/lib/seasons";

const pl = (id: string, name: string, team: string, uid: string | null, goals: number) => ({
  id, user_id: uid, player_name: name, team, score: goals * 200 + 100, goals, assists: 1, saves: 2, shots: 3, is_mvp: goals > 1, contribution_score: 0.6,
});
const game = (id: string, at: string): GGame => ({
  id, played_at: at, game_mode: "2v2", game_type: "competitive", result: "win", created_by: "u-me",
  game_players: [pl(`${id}1`, "Me", "blue", "u-me", 2), pl(`${id}2`, "Kai", "blue", "u-kai", 1), pl(`${id}3`, "Opp1", "orange", null, 1), pl(`${id}4`, "Opp2", "orange", null, 0)],
});

describe("GameList", () => {
  beforeEach(resetDb);
  const games = [game("a", "2026-12-10T20:30:00"), game("b", "2026-12-10T20:20:00"), game("c", "2026-12-10T20:10:00")];
  const setup = (props = {}) => render(
    <MemoryRouter><GameList games={games} subject={buildTarget("u-me", ["Me"])} {...props} /></MemoryRouter>
  );

  it("opens the detail sheet from a row and steps to the next game", () => {
    setup();
    fireEvent.click(screen.getAllByRole("button", { name: /^Win 3 to 1/ })[0]);
    expect(screen.getByText("vs your average")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Kai/ })).toHaveAttribute("href", "/profile/u-kai");
    expect(screen.getByRole("button", { name: "Newer game" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Older game" }));
    expect(screen.getByRole("button", { name: "Newer game" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Edit/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete game" })).toBeInTheDocument();
  });

  it("asks before deleting, and hides edit and delete when read-only", () => {
    const { unmount } = setup({ openGameId: "b" });
    fireEvent.click(screen.getByRole("button", { name: "Delete game" }));
    expect(screen.getByText(/can't be undone/)).toBeInTheDocument();
    unmount();
    setup({ openGameId: "b", readOnly: true });
    expect(screen.queryByRole("button", { name: "Delete game" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
  });

  it("puts a heading where each season begins", () => {
    const across = [game("a", "2026-12-15T20:00:00Z"), game("b", "2026-12-13T20:00:00Z"), game("c", "2026-12-01T20:00:00Z"), game("d", "2026-01-01T20:00:00Z")];
    setup({ games: across, seasons: mergeSeasons([]) });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Season 25", "Season 24", "Earlier seasons"]);
  });

  it("opens a linked game that isn't in the list, even with no games yet", async () => {
    db.games = [{ ...game("z", "2026-12-11T20:00:00"), created_by: "u-kai" }];
    setup({ games: [], openGameId: "z", empty: <p>Nothing yet</p> });
    expect(await screen.findByText("Opp1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete game" })).not.toBeInTheDocument();
  });

  it("deletes the photo along with the game", async () => {
    const onGameRemoved = vi.fn();
    const withPhoto = { ...game("a", "2026-12-10T20:30:00"), screenshot_url: "https://x.supabase.co/storage/v1/object/public/screenshots/u-me/1.jpg" };
    db.games = [withPhoto as never];
    setup({ games: [withPhoto], openGameId: "a", onGameRemoved });
    fireEvent.click(screen.getByRole("button", { name: "Delete game" }));
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/ }));
    await waitFor(() => expect(onGameRemoved).toHaveBeenCalledWith("a"));
    expect(removedFiles).toEqual(["screenshots/u-me/1.jpg"]);
  });

  it("opens a private photo through a temporary link, and says so when it's gone", async () => {
    setup({ games: [{ ...game("a", "2026-12-10T20:30:00"), screenshot_url: "scoreboards/u-me/1.jpg" }], openGameId: "a" });
    fireEvent.click(screen.getByRole("button", { name: "Photo" }));
    const img = await screen.findByAltText("Original scoreboard photo");
    expect(img).toHaveAttribute("src", "signed:u-me/1.jpg");
    fireEvent.error(img);
    expect(await screen.findByText(/Couldn't open this photo/)).toBeInTheDocument();
  });

  it("doesn't offer photos of games you weren't in", () => {
    const theirs = game("a", "2026-12-10T20:30:00");
    const game_players = theirs.game_players.map((p) => (p.user_id === "u-me" ? { ...p, user_id: "u-kai" } : p));
    setup({ games: [{ ...theirs, game_players, created_by: "u-kai", screenshot_url: "scoreboards/u-kai/1.jpg" }], openGameId: "a", readOnly: true });
    expect(screen.queryByRole("button", { name: "Photo" })).not.toBeInTheDocument();
  });
});
