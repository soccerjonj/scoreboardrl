import { describe, expect, it } from "vitest";
import { Constants } from "@/integrations/supabase/types";
import { believableRank, parseRank } from "./parsedRank";

describe("parseRank", () => {
  it("leaves every real rank as it is", () => {
    for (const tier of Constants.public.Enums.rank_tier) expect(parseRank(tier, null)?.rank_tier).toBe(tier);
    for (const d of ["I", "II", "III", "IV"]) expect(parseRank("diamond_2", d)).toEqual({ rank_tier: "diamond_2", rank_division: d });
  });
  it("understands the other ways a rank gets written", () => {
    const cases: Array<[string, string]> = [
      ["plat_3", "platinum_3"], ["Platinum III", "platinum_3"], ["PLATINUM II", "platinum_2"], ["Diamond 2", "diamond_2"], ["dia_1", "diamond_1"],
      ["champ_1", "champion_1"], ["C2", "champion_2"], ["gc_1", "grand_champion_1"], ["GC3", "grand_champion_3"], ["Grand Champ II", "grand_champion_2"],
      ["SSL", "supersonic_legend"], ["gold3", "gold_3"],
    ];
    for (const [written, tier] of cases) expect([written, parseRank(written, "Division 3")?.rank_tier]).toEqual([written, tier]);
    expect(parseRank("plat_3", "Division III")?.rank_division).toBe("III");
    expect(parseRank("plat_3", 2)?.rank_division).toBe("II");
    expect(parseRank("plat_3", "?")?.rank_division).toBeNull();
  });
  it("drops what it can't make out instead of guessing", () => {
    for (const bad of [null, undefined, "", 7, "platinum", "plat_9", "unknown", "division_2"]) expect(parseRank(bad, "I")).toBeNull();
  });
});

describe("believableRank", () => {
  const rank = (t: string, d: string) => parseRank(t, d)!;
  const saved = rank("diamond_2", "II");
  it("fixes a dropped numeral when the badge still shows the saved tier", () => {
    expect(believableRank(rank("diamond_1", "I"), rank("diamond_2", "I"), saved)).toEqual(rank("diamond_2", "I"));
  });
  it("keeps real moves, and ranks that moved while games went unlogged", () => {
    expect(believableRank(rank("diamond_1", "IV"), rank("diamond_2", "I"), saved)).toEqual(rank("diamond_1", "IV"));
    expect(believableRank(rank("champion_1", "I"), rank("champion_1", "I"), saved)).toEqual(rank("champion_1", "I"));
    expect(believableRank(rank("diamond_1", "I"), null, saved)).toEqual(rank("diamond_1", "I"));
  });
});
