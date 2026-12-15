import { describe, expect, it } from "vitest";
import { inSeason, mergeSeasons, seasonAt } from "./seasons";

const num = (at: string, seasons = mergeSeasons([])) => seasonAt(seasons, at)?.number ?? null;

describe("seasons", () => {
  it("picks the season by date", () => {
    expect(num("2026-03-01T00:00:00Z")).toBeNull();
    expect(num("2026-04-20T00:00:00Z")).toBe(22);
    expect(num("2026-07-01T00:00:00Z")).toBe(23);
    expect(num("2026-09-23T15:59:59Z")).toBe(23);
    expect(num("2026-09-23T16:00:00Z")).toBe(24);
    expect(num("2026-12-15T02:00:00Z")).toBe(25);
  });

  it("isn't fooled by a table still on Season 23 with no end date", () => {
    const stale = mergeSeasons([{ number: 23, name: "Season 23", starts_at: "2026-06-10T17:00:00Z", ends_at: null }]);
    expect(num("2026-12-15T02:00:00Z", stale)).toBe(25);
    expect(inSeason(stale.find((s) => s.number === 23)!, "2026-10-01T00:00:00Z")).toBe(false);
  });

  it("takes new seasons and end dates from the table, even ahead of time", () => {
    const next = mergeSeasons([{ number: 26, name: "Season 26", starts_at: "2027-03-18T16:00:00Z", ends_at: null }]);
    expect(num("2027-03-18T15:00:00Z", next)).toBe(25);
    expect(num("2027-03-18T16:00:00Z", next)).toBe(26);
    expect(next.find((s) => s.number === 25)!.endsAt).toBe(Date.parse("2027-03-18T16:00:00Z"));
  });

  it("puts every moment in exactly one season", () => {
    const seasons = mergeSeasons([]);
    for (let t = Date.parse("2026-03-12T00:00:00Z"); t < Date.parse("2026-12-31T00:00:00Z"); t += 5 * 3600e3) {
      expect(seasons.filter((s) => inSeason(s, t))).toEqual([seasonAt(seasons, t)]);
    }
  });
});
