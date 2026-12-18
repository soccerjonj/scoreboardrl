import { expect, it } from "vitest";
import { startOfToday } from "./session";

const from = (d: Date) => new Date(startOfToday(d));

it("starts the day at 4am, so a late night stays one day", () => {
  expect(from(new Date(2026, 11, 15, 19, 0))).toEqual(new Date(2026, 11, 15, 4));
  expect(from(new Date(2026, 11, 16, 1, 30))).toEqual(new Date(2026, 11, 15, 4));
  expect(from(new Date(2026, 11, 16, 4, 0))).toEqual(new Date(2026, 11, 16, 4));
  expect(from(new Date(2027, 0, 1, 2, 0))).toEqual(new Date(2026, 11, 31, 4));
});

import { sessionNumbers } from "./session";
const min = 60_000;
const game = (at: number, ...mates: Array<string | [string, string]>) =>
  ({ at: at * min, mates: mates.map((m) => (typeof m === "string" ? { player_name: m } : { player_name: m[0], user_id: m[1] })) });

it("starts a new session when you switch who you're playing with", () => {
  // Your Dec 17: 3v3 with Drew and chr, then 2v2 with TwitchAntho an hour later.
  const night = [game(0, "drew_1503", "chr"), game(14, "chr", "drew_1503"), game(28, "drew_1503", "chr"),
    game(137, "TwitchAnthofN"), game(146, "TwitchAnthoFN"), game(153, "TwitchAnthofN")];
  expect(sessionNumbers(night)).toEqual([0, 0, 0, 1, 1, 1]);
});

it("keeps solo queue together, and apart from a duo", () => {
  expect(sessionNumbers([game(0, "rand1"), game(8, "rand2"), game(16, "rand3"), game(24, "Kai"), game(32, "kai"), game(40, "Kai")]))
    .toEqual([0, 0, 0, 1, 1, 1]);
});

it("doesn't split for a misread name, a renamed account, or randoms filling a 3v3", () => {
  expect(sessionNumbers([game(0, ["Kai", "k1"], "rand1"), game(8, "kai", "rand2"), game(16, ["KaiRL_misread", "k1"], "rand3"), game(24, "Kai", "rand4")]))
    .toEqual([0, 0, 0, 0]);
  expect(sessionNumbers([game(0, "SquishyBoi"), game(8, "SquishyBot"), game(16, "SquishyBoi")])).toEqual([0, 0, 0]);
});

it("still splits after a three-hour break", () => {
  expect(sessionNumbers([game(0, "Kai"), game(10, "Kai"), game(10 + 181, "Kai"), game(200, "Kai")])).toEqual([0, 0, 1, 1]);
});

it("a friend joining makes a new session", () => {
  expect(sessionNumbers([game(0, "Kai", "rand1"), game(8, "Kai", "rand2"), game(16, "Kai", "Rio"), game(24, "Kai", "Rio")])).toEqual([0, 0, 1, 1]);
});
