import { describe, expect, it } from "vitest";
import { FRIENDS, fakeRows } from "@/components/stats/fixtures";
import { raceOrder, raceStart, tallyRace } from "./race";
import { forgetReturn, rememberReturn, returnPath } from "./returnTo";
import { parseTogether, togetherPath, togetherRecord } from "./together";

describe("together", () => {
  it("keeps people in the address, including ones without an account", () => {
    const path = togetherPath(["abc", "name:big kai/1"]);
    expect(parseTogether(decodeURIComponent(path.slice("/with/".length)))).toEqual(["abc", "name:big kai/1"]);
    expect(parseTogether("a,a,b,c,d")).toEqual(["a", "b", "c"]);
    expect(parseTogether(undefined)).toEqual([]);
  });

  it("counts only games on the same team", () => {
    const rows = fakeRows(120);
    const kai = FRIENDS.find((f) => f.id === "u-kai")!.target;
    const mine = rows.filter((r) => r.mates.some((m) => m.player_name === "Kai"));
    const r = togetherRecord(rows, [kai]);
    expect([r.games, r.wins]).toEqual([mine.length, mine.filter((x) => x.win).length]);
    expect(r.share).toBeGreaterThan(0);
    expect(r.share).toBeLessThan(1);
    expect(togetherRecord([], [kai])).toEqual({ games: 0, wins: 0, last: 0, mmr: null, share: 0.5 });
  });
});

describe("the weekly race", () => {
  it("starts Monday at 4am", () => {
    expect(raceStart(new Date(2026, 11, 16, 12))).toEqual(new Date(2026, 11, 14, 4));
    expect(raceStart(new Date(2026, 11, 14, 2))).toEqual(new Date(2026, 11, 7, 4)); // still Sunday night
  });

  it("counts a win from each player's own side", () => {
    const game = { id: "g", result: "win", created_by: "a", game_type: "competitive", game_players: [{ user_id: "a", team: "blue", goals: 2 }, { user_id: "b", team: "orange", goals: 1 }] };
    const lines = tallyRace([{ user_id: "a", mmr_change: 9, games: game }, { user_id: "b", mmr_change: null, games: game }] as never, ["a", "b", "c"]);
    expect(lines).toEqual([{ userId: "a", mmr: 9, wins: 1, games: 1 }, { userId: "b", mmr: null, wins: 0, games: 1 }, { userId: "c", mmr: null, wins: 0, games: 0 }]);
    expect(raceOrder([lines[2], lines[1], lines[0]], "mmr").map((l) => l.userId)).toEqual(["a", "b", "c"]);
  });
});

describe("coming back after signing in", () => {
  it("remembers a page of this app for a day, and nothing else", () => {
    rememberReturn("/profile/abc");
    expect(returnPath()).toBe("/profile/abc");
    expect(returnPath(Date.now() + 25 * 3600_000)).toBeNull();
    forgetReturn();
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)"]) rememberReturn(bad);
    expect(returnPath()).toBeNull();
  });
});
