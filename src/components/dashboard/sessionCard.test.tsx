import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import SessionCard from "./SessionCard";

const games = [{ id: "a", win: true, mmr: 900 }, { id: "b", win: false, mmr: 890 }, { id: "c", win: true, mmr: 901 }];
const base = { day: "Tonight", startAt: "2026-12-14T21:00:00", mmr: { net: 11, mode: "2v2" }, headline: "Won two of three", mate: "Kai" };
const show = (props: Partial<Parameters<typeof SessionCard>[0]>) => render(<MemoryRouter><SessionCard live games={games} {...base} {...props} /></MemoryRouter>);

describe("SessionCard", () => {
  it("offers the next game while you're playing", () => {
    show({ onRecap: () => {} });
    expect(screen.getByText("2–1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log next game" })).toHaveAttribute("href", "/log-game");
    expect(screen.getByRole("img", { name: "2 wins and 1 loss, in order" })).toBeInTheDocument();
  });

  it("shrinks to the last session afterwards, with its recap", () => {
    const onRecap = vi.fn();
    show({ live: false, onRecap });
    expect(screen.getByText(/Last session · Tonight · with Kai/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See the recap" }));
    expect(onRecap).toHaveBeenCalled();
  });

  it("has no recap for a single game", () => {
    show({ live: false, games: games.slice(0, 1), mmr: null, headline: null, onRecap: () => {} });
    expect(screen.getByText("1–0")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
