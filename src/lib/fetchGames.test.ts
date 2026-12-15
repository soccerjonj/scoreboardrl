import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, flags, resetDb } from "@/test/fakeSupabase";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
import { fetchUserGames, fromSeatOf } from "./fetchGames";
import { storagePath } from "./storage";

const pl = (game_id: string, user_id: string | null, team: string, goals = 1, submission_status = "approved") =>
  ({ id: `${game_id}-${user_id ?? team}`, game_id, user_id, player_name: user_id ?? "x", team, goals, submission_status });
const gm = (id: string, created_by: string, result = "win", minute = 0) =>
  ({ id, created_by, result, played_at: new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString(), game_mode: "1v1", game_type: "competitive" });

beforeEach(resetDb);

describe("fetchUserGames", () => {
  it("flips the result for a game the other team logged", async () => {
    db.games = [gm("a", "kai"), gm("b", "kai", "loss", 1), gm("c", "me", "win", 2)];
    db.game_players = [pl("a", "kai", "blue"), pl("a", "me", "orange"), pl("b", "kai", "blue"), pl("b", "me", "blue"), pl("c", "me", "blue")];
    expect((await fetchUserGames("me")).map((g) => [g.id, g.result])).toEqual([["c", "win"], ["b", "loss"], ["a", "loss"]]);
    expect((await fetchUserGames("kai")).map((g) => [g.id, g.result])).toEqual([["b", "loss"], ["a", "win"]]);
  });

  it("leaves out tags that haven't been accepted", async () => {
    db.games = [gm("a", "stranger")];
    db.game_players = [pl("a", "stranger", "blue"), pl("a", "me", "blue", 1, "pending")];
    expect(await fetchUserGames("me")).toEqual([]);
    db.game_players[1].submission_status = "approved";
    expect(await fetchUserGames("me")).toHaveLength(1);
  });

  it("loads past the API's 1,000-row page", async () => {
    db.games = Array.from({ length: 1300 }, (_, i) => gm(`g${i}`, "me", "win", i));
    expect(await fetchUserGames("me", 2000)).toHaveLength(1300);
    expect(await fetchUserGames("me", 1100)).toHaveLength(1100);
  });

  it("reports a failed load instead of showing no games", async () => {
    flags.offline = true;
    await expect(fetchUserGames("me")).rejects.toThrow("Failed to fetch");
  });
});

describe("fromSeatOf", () => {
  it("goes by goals when the uploader wasn't playing", () => {
    const g = { ...gm("a", "coach"), game_players: [pl("a", "me", "orange", 3), pl("a", null, "blue", 5)] } as never;
    expect((fromSeatOf(g, "me") as { result: string }).result).toBe("loss");
  });
  it("keeps the logged result when there's nothing to go on", () => {
    const g = { ...gm("a", "coach"), game_players: [pl("a", "me", "orange", 2), pl("a", null, "blue", 2)] } as never;
    expect((fromSeatOf(g, "me") as { result: string }).result).toBe("win");
    expect((fromSeatOf(g, "nobody") as { result: string }).result).toBe("win");
  });
});

describe("storagePath", () => {
  it("only understands files in our own bucket", () => {
    expect(storagePath("https://x.supabase.co/storage/v1/object/public/screenshots/me/1.jpg")).toBe("me/1.jpg");
    expect(storagePath("https://evil.example/me/1.jpg")).toBeNull();
    expect(storagePath(null)).toBeNull();
  });
});
