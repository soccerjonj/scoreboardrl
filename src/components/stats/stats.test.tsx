import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import MeView from "./MeView";
import SquadView from "./SquadView";
import RecordsView from "./RecordsView";
import { FRIENDS, fakeRows } from "./fixtures";

// Recharts measures its container; jsdom has no layout, so stub ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe("Stats views", () => {
  const rows = fakeRows(120);

  it("Me renders every unlocked breakdown for a full season", () => {
    render(<MeView rows={rows} allRows={rows} compareDays={30} />);
    expect(screen.getByText("Your playstyle")).toBeInTheDocument();
    for (const title of ["Per game", "Your share of the team", "Shooting", "Score spread", "What wins you games", "Close games", "Best time to play", "Game in session"]) {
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

  it("Records shows personal bests", () => {
    render(<RecordsView rows={rows} />);
    expect(screen.getByText("Highest score")).toBeInTheDocument();
    expect(screen.getByText("Win streak")).toBeInTheDocument();
  });
});
