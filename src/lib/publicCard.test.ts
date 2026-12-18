import { describe, expect, it } from "vitest";
import { fakeRows } from "@/components/stats/fixtures";
import { cardRows, cardStats } from "./playerCard";
import { publicRows, type PublicGame } from "./publicCard";
import type { EPlayer, Row } from "./statsEngine";

const total = (ps: EPlayer[]) => (["score", "goals", "assists", "saves", "shots"] as const).map((k) => ps.reduce((n, p) => n + p[k], 0)) as PublicGame["me"];
const asPublic = (r: Row): PublicGame => ({
  mode: r.game.game_mode, type: "competitive", win: r.win, mvp: r.me.is_mvp, mmr: null,
  me: total([r.me]), mates: total(r.mates), opps: total(r.opps), opp_count: r.opps.length,
});

describe("the public card", () => {
  it("comes out the same as the one in the app", () => {
    const rows = cardRows(fakeRows(60));
    const strip = (s: ReturnType<typeof cardStats>) => ({ ...s, versus: s.versus?.map((v) => [v.key, v.mine.toFixed(6), v.theirs.toFixed(6)]), bars: s.bars.map(({ height, win, mvp }) => ({ height, win, mvp })) });
    expect(strip(cardStats(publicRows(rows.map(asPublic))))).toEqual(strip(cardStats(rows)));
  });

  it("copes with a player who has no games yet", () => {
    expect(cardStats(publicRows([])).games).toBe(0);
  });
});
