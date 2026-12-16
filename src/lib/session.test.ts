import { expect, it } from "vitest";
import { startOfToday } from "./session";

const from = (d: Date) => new Date(startOfToday(d));

it("starts the day at 4am, so a late night stays one day", () => {
  expect(from(new Date(2026, 11, 15, 19, 0))).toEqual(new Date(2026, 11, 15, 4));
  expect(from(new Date(2026, 11, 16, 1, 30))).toEqual(new Date(2026, 11, 15, 4));
  expect(from(new Date(2026, 11, 16, 4, 0))).toEqual(new Date(2026, 11, 16, 4));
  expect(from(new Date(2027, 0, 1, 2, 0))).toEqual(new Date(2026, 11, 31, 4));
});
