import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => import("@/test/fakeSupabase"));
vi.mock("@/lib/appConfig", () => ({ screenshotsEnabled: async () => false }));
const friends = vi.hoisted(() => ({ ids: new Set<string>(["kai"]) }));
vi.mock("@/lib/saveGame", async (real) => ({ ...(await real<object>()), loadFriendIds: async () => friends.ids }));
const sent = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/hooks/useNotifications", () => ({ useNotifications: () => ({ sendNotification: (...a: unknown[]) => { sent.push(a); } }) }));
vi.mock("@/lib/playerLinking", async (real) => ({
  ...(await real<object>()),
  lookupProfilesByPlayerNames: async (names: string[]) => [["Jonathan", "jon"], ["Kai", "kai"]].filter(([n]) => names.includes(n)).map(([rl_account_name, user_id]) => ({ rl_account_name, user_id })),
}));
// The "photo" is a text file holding the scoreboard the reader would return.
const reads = vi.hoisted(() => ({ busy: 0, seen: [] as string[] }));
vi.mock("@/lib/readScoreboard", () => {
  class ReadError extends Error { constructor(public kind: string, m: string) { super(m); } }
  return {
    ReadError, isPhoto: () => true,
    preparePhoto: async (f: File & { body: string }) => ({ dataUrl: f.body, mimeType: "" }),
    readScoreboard: async ({ dataUrl }: { dataUrl: string }) => {
      reads.seen.push(dataUrl);
      if (dataUrl === "blurry") throw new ReadError("failed", "Couldn't find a scoreboard in that photo.");
      if (dataUrl === "limit") throw new ReadError("limit", "That's 100 photos today.");
      return JSON.parse(dataUrl);
    },
  };
});
const HOUR = 3600_000;
const start = Date.now() - 5 * HOUR;
vi.mock("@/lib/photoDate", () => ({ photoTakenAt: async (f: File & { at: number | null }) => f.at }));

import { db, flags, resetDb } from "@/test/fakeSupabase";
import NightLog from "@/components/game/NightLog";
import { clearNight, fillTimes, flipGuessed, getNight, pickMe, saveNight, setUnrankedType, startNight, useNight } from "./nightLog";

type Over = { me?: string; type?: string; goals?: number; rank?: [string, string]; mmr?: number; score?: number };
const board = ({ me = "Jonathan", type = "competitive", goals = 2, rank, mmr, score = 400 }: Over = {}) => JSON.stringify({
  game_mode: "2v2", game_type: type, result: "loss", new_rank_tier: rank?.[0], new_rank_division: rank?.[1],
  players: [me, "Kai", "Opp1", "Opp2"].map((name, i) => ({
    name, team: i < 2 ? "blue" : "orange", score: score + i, goals: i === 0 ? goals : i === 2 ? 1 : 0, assists: 0, saves: 1, shots: 2, is_mvp: false,
    mmr: i === 0 ? mmr : null, mmr_change: i === 0 && mmr ? 10 : null, rank_tier: null, rank_division: null,
  })),
});
let n = 0;
const photo = (body: string, at: number | null = start + n * 600_000) => Object.assign(new File(["x"], `${n++}.jpg`, { type: "image/jpeg" }), { body, at });
const read = (...files: File[]) => startNight("jon", "Jonathan", files);
const list = () => getNight()!.games;

beforeEach(() => {
  n = 0; sent.length = 0; reads.seen.length = 0; friends.ids = new Set(["kai"]);
  clearNight(); resetDb();
  window.scrollTo = vi.fn() as never;
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
  db.games = []; db.game_players = []; db.ranks = [{ user_id: "jon", game_mode: "2v2", game_type: "competitive", rank_tier: "diamond_1", rank_division: "III", mmr: 900 }];
});

describe("fillTimes", () => {
  const m = 60_000;
  it("spaces photos without a time between the ones that have one", () => {
    expect(fillTimes([null, 100 * m, null, null, 200 * m], 999 * m)).toEqual([93 * m, 100 * m, 107 * m, 114 * m, 200 * m]);
    expect(fillTimes([null, null, null], 100 * m)).toEqual([86 * m, 93 * m, 100 * m]);
    expect(fillTimes([100 * m, null], 102 * m)).toEqual([100 * m, 102 * m]);
  });
});

describe("a night of photos", () => {
  it("saves every game at the time it was played, and tells a friend once", async () => {
    await read(photo(board({ score: 100, rank: ["diamond_1", "III"], mmr: 910 })), photo(board({ score: 200, rank: ["diamond_1", "IV"], mmr: 920 })), photo(board({ score: 300, goals: 0, rank: ["diamond_2", "I"], mmr: 930 })));
    const r = await saveNight();
    expect(r).toMatchObject({ saved: 3, failed: 0 });
    expect(db.games.map((g) => [g.played_at, g.result, g.division_change]).sort()).toEqual([
      [new Date(start).toISOString(), "win", "none"], [new Date(start + 600_000).toISOString(), "win", "up"], [new Date(start + 1_200_000).toISOString(), "loss", "up"],
    ]);
    expect(db.games[0].played_at).toBe(new Date(start + 1_200_000).toISOString()); // newest first
    expect(db.game_players).toHaveLength(12);
    expect(db.ranks[0]).toMatchObject({ rank_tier: "diamond_2", rank_division: "I", mmr: 930 });
    expect(r.notify).toEqual([{ userId: "kai", pending: false, gameId: db.games[0].id }]);
  });

  it("asks somebody who isn't a friend about every game", async () => {
    friends.ids = new Set();
    await read(photo(board({ score: 100 })), photo(board({ score: 200 })));
    expect((await saveNight()).notify.map((x) => x.pending)).toEqual([true, true]);
  });

  it("leaves your rank alone when you catch up on an old night", async () => {
    db.games = [{ id: "new", created_by: "jon", played_at: new Date(start + 4 * HOUR).toISOString(), game_mode: "2v2", game_type: "competitive", result: "win" }];
    db.game_players = [{ id: "x", game_id: "new", user_id: "jon", player_name: "Jonathan", score: 1 }];
    await read(photo(board({ rank: ["gold_1", "I"], mmr: 500 })));
    await saveNight();
    expect(db.ranks[0]).toMatchObject({ rank_tier: "diamond_1", mmr: 900 });
    expect(db.games.at(-1)).toMatchObject({ division_change: "none" });
  });

  it("leaves out games that are already logged, and the same photo twice", async () => {
    const same = board({ score: 100 });
    await read(photo(same));
    await saveNight();
    clearNight();
    await read(photo(same), photo(board({ score: 500 })), photo(board({ score: 500 })));
    expect(list().map((g) => g.logged?.by ?? null)).toEqual(["you", null, "again"]);
    expect((await saveNight()).saved).toBe(1);
    expect(db.games).toHaveLength(2);
  });

  it("finds you when your name is a letter off, and once picked, in every other game", async () => {
    await read(photo(board({ me: "Jonathon", score: 100 })), photo(board({ me: "xX_jt", score: 200 })), photo(board({ me: "xX_jt", score: 300 })));
    expect(list().map((g) => g.me)).toEqual(["Jonathan", null, null]);
    await pickMe(list()[1].id, "xX_jt");
    expect(list().map((g) => [g.me, g.result])).toEqual([["Jonathan", "win"], ["xX_jt", "win"], ["xX_jt", "win"]]);
  });

  it("keeps the rest when a photo can't be read or the day's limit is hit", async () => {
    await read(photo(board()), photo("blurry"));
    expect(list().map((g) => g.status)).toEqual(["ready", "failed"]);
    expect((await saveNight()).saved).toBe(1);
    await read(photo(board({ score: 700 })), photo("limit"));
    expect(list().map((g) => g.status)).toEqual(["ready", "failed"]);
  }, 10_000);

  it("keeps games that didn't save, so nothing is lost or half saved", async () => {
    await read(photo(board()));
    flags.failInsertInto = "game_players";
    expect(await saveNight()).toMatchObject({ saved: 0, failed: 1 });
    expect(db.games).toHaveLength(0);
    flags.failInsertInto = "";
    expect((await saveNight()).saved).toBe(1);
  });

  it("can turn games without a rank into tournament games, and reverse guessed times", async () => {
    await read(photo(board({ type: "casual", score: 100 }), null), photo(board({ type: "casual", score: 200 }), null));
    setUnrankedType("tournament");
    const [a, b] = list().map((g) => g.at);
    flipGuessed();
    expect(list().map((g) => g.at)).toEqual([b, a]);
    await saveNight();
    expect(db.games.every((g) => g.game_type === "tournament" && g.tournament_type === "soccar")).toBe(true);
  });
});

describe("the screen", () => {
  const Page = () => { const night = useNight(); return night ? <NightLog night={night} tournament={false} /> : <p>upload</p>; };
  const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));

  it("goes from photos to saved games", async () => {
    render(<MemoryRouter><Page /></MemoryRouter>);
    void read(photo(board({ score: 100, mmr: 900 })), photo(board({ me: "xX_jt", score: 200 })));
    await screen.findByText(/1 game needs you to say which player you are/);
    await click(/Which player are you/);
    await click("xX_jt");
    await click("Done");
    await click("Save 2 games");
    await screen.findByText("2 games saved");
    expect(db.games).toHaveLength(2);
    await waitFor(() => expect(sent).toHaveLength(1));
    await click("Log more");
    await screen.findByText("upload");
  });

  it("lets you fix a number before saving", async () => {
    render(<MemoryRouter><Page /></MemoryRouter>);
    void read(photo(board({ score: 100 })));
    await click(/Win 2 to 1/);
    fireEvent.change((await screen.findAllByLabelText("Goals"))[0], { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Loss" })).toHaveAttribute("aria-pressed", "true");
    await click("Done");
    await click("Save 1 game");
    await screen.findByText("1 game saved");
    expect(db.games[0].result).toBe("loss");
  });
});
