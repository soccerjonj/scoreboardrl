import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import MatchCard from "./MatchCard";
import PlayerStatsEditor from "./PlayerStatsEditor";
import { tierFamily, tierTextClass } from "@/lib/rankColors";

const players = [
  { name: "Me", team: "blue" as const, score: 520, goals: 2, assists: 1, saves: 3, shots: 4, damage: 0, is_mvp: true },
  { name: "Mate", team: "blue" as const, score: 300, goals: 1, assists: 1, saves: 1, shots: 2, damage: 0, is_mvp: false },
  { name: "Opp1", team: "orange" as const, score: 250, goals: 1, assists: 0, saves: 2, shots: 3, damage: 0, is_mvp: false },
  { name: "Opp2", team: "orange" as const, score: 200, goals: 0, assists: 1, saves: 1, shots: 1, damage: 0, is_mvp: false },
];

describe("MatchCard", () => {
  const base = {
    result: "win" as const, modeLabel: "2v2", typeLabel: "Ranked", players, meName: "me",
    mmr: 1020, mmrChange: 9, contribution: 60, teamSize: 2,
  };

  it("shows the score line from the user's team perspective", () => {
    render(<MatchCard {...base} onLogNext={() => {}} onDone={() => {}} />);
    expect(screen.getByText("Win")).toBeInTheDocument();
    expect(screen.getByText(/\+9 MMR/)).toBeInTheDocument();
    expect(screen.getByText("MVP")).toBeInTheDocument();
    // 3 goals for blue, 1 for orange
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("flips the score when the user is on orange", () => {
    render(<MatchCard {...base} result="loss" meName="Opp1" mmrChange={-8} onLogNext={() => {}} onDone={() => {}} />);
    expect(screen.getByText("Loss")).toBeInTheDocument();
    expect(screen.getByText(/-8 MMR/)).toBeInTheDocument();
  });

  it("calls onLogNext", () => {
    const onLogNext = vi.fn();
    render(<MatchCard {...base} onLogNext={onLogNext} onDone={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /log next game/i }));
    expect(onLogNext).toHaveBeenCalledOnce();
  });
});

describe("PlayerStatsEditor", () => {
  it("edits a stat and toggles MVP", () => {
    const onChange = vi.fn();
    render(<PlayerStatsEditor players={players} onChange={onChange} userRlName="Me" />);
    expect(screen.getByText("YOU")).toBeInTheDocument();

    const goalInputs = screen.getAllByLabelText("Goals");
    fireEvent.change(goalInputs[0], { target: { value: "5" } });
    expect(onChange.mock.calls[0][0][0].goals).toBe(5);

    fireEvent.click(screen.getAllByRole("button", { name: /mark as mvp/i })[0]);
    expect(onChange.mock.calls[1][0][1].is_mvp).toBe(true);
  });
});

describe("rankColors", () => {
  it("distinguishes grand champion from champion", () => {
    expect(tierFamily("grand_champion_2")).toBe("grand_champion");
    expect(tierFamily("champion_3")).toBe("champion");
    expect(tierFamily("unranked")).toBeNull();
    expect(tierTextClass("supersonic_legend")).toBe("text-tier-ssl");
    expect(tierTextClass(undefined)).toBe("text-muted-foreground");
  });
});
