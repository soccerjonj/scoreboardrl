import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MeView from "./MeView";
import SquadView from "./SquadView";
import RecordsView from "./RecordsView";
import { FRIENDS, ME, fakeRows } from "./fixtures";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u-me" }, loading: false }) }));

const TOURNAMENTS = [{ id: "t1", game_mode: "2v2", tournament_type: "rumble", status: "completed", outcome: "eliminated", current_round: "semi_final", created_at: "2026-12-01T20:00:00Z" }];
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = { then: (f: (r: unknown) => unknown) => Promise.resolve({ data: TOURNAMENTS, error: null }).then(f) };
  for (const m of ["select", "in", "order", "eq"]) q[m] = () => q;
  return { supabase: { from: () => q } };
});

// Recharts measures its container; jsdom has no layout, so stub ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe("Stats views", () => {
  const rows = fakeRows(120);

  it("Me renders every unlocked breakdown for a full season", () => {
    render(<MeView rows={rows} allRows={rows} compareDays={30} />);
    expect(screen.getByText("Your playstyle")).toBeInTheDocument();
    for (const title of ["Per game", "Your share of the team", "Shooting", "Score spread", "Your record when…", "Close games", "Best time to play", "Game in session"]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(screen.queryByText(/Unlocks after/)).not.toBeInTheDocument();
  });

  it("Me locks sections until there are enough games", () => {
    const few = rows.slice(0, 8);
    render(<MeView rows={few} allRows={few} compareDays={30} />);
    expect(screen.getByText("Best time to play")).toBeInTheDocument();
    expect(screen.getAllByText(/Unlocks after/).length).toBeGreaterThan(2);
  });

  it("Me charts one playlist's MMR at a time", () => {
    render(<MeView rows={rows} allRows={rows} compareDays={30} />);
    const pills = within(screen.getByRole("group", { name: "MMR playlist" })).getAllByRole("button");
    expect(pills.map((b) => b.textContent).sort()).toEqual(["1v1 ranked", "2v2 ranked", "3v3 ranked"]);
    expect(pills[0]).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(pills[1]);
    expect(pills[1]).toHaveAttribute("aria-pressed", "true");
  });

  it("Squad lists best teammates when nobody is picked", () => {
    render(<SquadView rows={rows} everyRows={rows} friends={FRIENDS} selected={[]} onSelect={() => {}} />);
    expect(screen.getByRole("heading", { name: "Who you win with" })).toBeInTheDocument();
    expect(screen.getByText("You + Kai")).toBeInTheDocument();
  });

  it("Squad includes regular teammates who aren't friends", () => {
    render(<SquadView rows={rows} everyRows={rows} friends={FRIENDS.slice(0, 1)} selected={[]} onSelect={() => {}} />);
    expect(screen.getByText(/You \+ Kai/)).toBeInTheDocument();
    expect(screen.getByText(/You \+ Rio/)).toBeInTheDocument();
  });

  it("Squad leaves out hidden teammates", () => {
    render(<SquadView rows={rows} everyRows={rows} friends={FRIENDS} selected={[]} onSelect={() => {}} hidden={["u-kai"]} onHiddenChange={() => {}} />);
    expect(screen.queryByText(/You \+ Kai/)).not.toBeInTheDocument();
    expect(screen.getByText(/You \+ Rio/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manage who appears in Squad" })).toBeInTheDocument();
  });

  it("Squad says when the filters hide teammates", () => {
    render(<SquadView rows={rows.slice(-3)} everyRows={rows} friends={FRIENDS} selected={[]} onSelect={() => {}} onShowAll={() => {}} />);
    expect(screen.getByText(/outside these filters/)).toBeInTheDocument();
  });

  it("Squad renders a duo comparison", () => {
    render(<SquadView rows={rows} everyRows={rows} friends={FRIENDS} selected={["u-kai"]} onSelect={() => {}} />);
    expect(screen.getByRole("heading", { name: "Head to head" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Recent games together" })).toBeInTheDocument();
  });

  it("Squad renders a trio comparison with lineups", () => {
    render(<SquadView rows={rows} everyRows={rows} friends={FRIENDS} selected={["u-kai", "u-rio"]} onSelect={() => {}} />);
    expect(screen.getByRole("heading", { name: "Head to head" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "When you win as a trio" })).toBeInTheDocument();
  });

  it("Squad switches between stat groups and explains a stat on tap", () => {
    render(<SquadView rows={rows} everyRows={rows} friends={FRIENDS} selected={["u-kai"]} onSelect={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Attack" }));
    fireEvent.click(screen.getByRole("button", { name: "Shots per goal" }));
    expect(screen.getByText(/Fewer is better/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "All" }));
    expect(screen.getByRole("button", { name: "Got carried" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "When" }));
    expect(screen.getByText("Day of the week")).toBeInTheDocument();
  });

  it("Squad loads a teammate's own games only when Together is opened", async () => {
    let loads = 0;
    const loadTeammate = async () => { loads++; throw new Error("offline"); };
    const games = { subject: ME, rlName: null, loadTeammate };
    render(<MemoryRouter><SquadView rows={rows} everyRows={rows} friends={FRIENDS} selected={["u-kai"]} onSelect={() => {}} games={games} /></MemoryRouter>);
    expect(loads).toBe(0);
    fireEvent.click(screen.getByRole("tab", { name: "Together" }));
    expect(await screen.findByText(/Couldn't load Kai's games/)).toBeInTheDocument();
    expect(loads).toBe(1);
  });

  it("Squad lists the tournaments you played together", async () => {
    let tagged = 0;
    const withRun = rows.map((r) => (r.mates.some((m) => m.player_name === "Kai") && tagged++ < 3 ? { ...r, game: { ...r.game, tournament_games: { tournament_id: "t1" } } } : r));
    render(<MemoryRouter><SquadView rows={withRun} everyRows={withRun} friends={FRIENDS} selected={["u-kai"]} onSelect={() => {}} games={{ subject: ME, rlName: null }} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Together" }));
    expect(screen.getByText("Tournaments together")).toBeInTheDocument();
    expect(await screen.findByText("Semi-final")).toBeInTheDocument();
    expect(screen.getByText("2v2 Rumble")).toBeInTheDocument();
  });

  it("Records shows personal bests", () => {
    render(<RecordsView rows={rows} />);
    expect(screen.getByText("Highest score")).toBeInTheDocument();
    expect(screen.getByText("Win streak")).toBeInTheDocument();
  });
});
