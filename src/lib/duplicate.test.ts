import { describe, expect, it } from "vitest";
import { roughlySameBoard, sameScoreboard } from "./duplicate";

const p = (score: number, goals = 1, assists = 0, saves = 1, shots = 2) => ({ score, goals, assists, saves, shots });
const board = [p(412, 2), p(288), p(531, 3), p(120, 0)];

describe("sameScoreboard", () => {
  it("matches the same match in any order, with a misread digit", () => {
    expect(sameScoreboard(board, [...board].reverse())).toBe(true);
    expect(sameScoreboard(board, [p(417, 2), ...board.slice(1)])).toBe(true);
  });
  it("tells two close games apart", () => {
    expect(sameScoreboard(board, [p(402, 2), p(268), p(531, 2), p(120, 0)])).toBe(false);
    expect(sameScoreboard(board, board.slice(0, 2))).toBe(false);
  });
  it("never matches quick entries where only one player has numbers", () => {
    const quick = [p(300), p(0, 0, 0, 0, 0), p(0, 0, 0, 0, 0), p(0, 0, 0, 0, 0)];
    expect(sameScoreboard(quick, quick)).toBe(false);
  });
});

describe("roughlySameBoard", () => {
  it("needs the same names", () => {
    const a = board.map((x, i) => ({ ...x, name: `P${i}` }));
    expect(roughlySameBoard(a, a.map((x) => ({ ...x, name: x.name.toLowerCase(), score: x.score + 10 })))).toBe(true);
    expect(roughlySameBoard(a, a.map((x) => ({ ...x, name: `${x.name}!` })))).toBe(false);
  });
});
