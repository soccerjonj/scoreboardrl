import { describe, expect, it } from "vitest";
import { buildTarget } from "@/lib/playerMatch";
import {
  closeGames,
  bySessionIndex,
  dynamicLine,
  histogram,
  lineups,
  playstyle,
  records,
  squadRows,
  squadStats,
  summarize,
  teamSizeOf,
  teammates,
  toRows,
  winConditions,
  type EGame,
  type EPlayer,
} from "./statsEngine";

const me = buildTarget("u-me", ["Me"]);
const kai = { key: "kai", target: buildTarget("u-kai", ["Kai"]) };
const rio = { key: "rio", target: buildTarget("u-rio", ["Rio"]) };

const p = (name: string, team: string, s: Partial<EPlayer> = {}): EPlayer => ({
  user_id: name === "Me" ? "u-me" : name === "Kai" ? "u-kai" : name === "Rio" ? "u-rio" : null,
  player_name: name,
  team,
  score: 300,
  goals: 1,
  assists: 0,
  saves: 1,
  shots: 2,
  is_mvp: false,
  ...s,
});

let t = Date.parse("2026-11-02T20:00:00Z");
const game = (result: "win" | "loss", players: EPlayer[], mode = "2v2", gapMin = 10): EGame => {
  t += gapMin * 60_000;
  return { id: `g${t}`, played_at: new Date(t).toISOString(), game_mode: mode, result, game_players: players };
};

describe("teamSizeOf", () => {
  it("maps playlists to team size", () => {
    expect(teamSizeOf("1v1")).toBe(1);
    expect(teamSizeOf("2v2")).toBe(2);
    expect(teamSizeOf("hoops_2v2")).toBe(2);
    expect(teamSizeOf("3v3")).toBe(3);
    expect(teamSizeOf("rumble_3v3")).toBe(3);
  });
});

describe("toRows and summarize", () => {
  const games = [
    game("win", [p("Me", "blue", { goals: 2, shots: 4 }), p("Kai", "blue", { goals: 1 }), p("A", "orange", { goals: 1 }), p("B", "orange", { goals: 0 })]),
    game("loss", [p("Me", "blue", { goals: 0, shots: 1, saves: 3 }), p("Kai", "blue", { goals: 1 }), p("A", "orange", { goals: 2 }), p("B", "orange", { goals: 0 })]),
    game("win", [p("X", "blue"), p("Y", "orange")], "1v1"), // user absent
  ];
  const rows = toRows(games, me);

  it("only keeps games the user is in, with team context", () => {
    expect(rows).toHaveLength(2);
    expect(rows[0].goalsFor).toBe(3);
    expect(rows[0].goalsAgainst).toBe(1);
    expect(rows[0].mates.map((m) => m.player_name)).toEqual(["Kai"]);
  });

  it("computes rates, accuracy and team share", () => {
    const s = summarize(rows);
    expect(s.winRate).toBe(0.5);
    expect(s.shotAccuracy).toBeCloseTo(2 / 5);
    expect(s.share!.goals).toBeCloseTo(2 / 4);
    expect(s.share!.saves).toBeCloseTo(4 / 6);
  });
});

describe("playstyle", () => {
  it("labels from share lift over an even split", () => {
    expect(playstyle({ goals: 0.7, assists: 0.4, saves: 0.4, shots: 0.6 }, 0.5)).toBe("Striker");
    expect(playstyle({ goals: 0.7, assists: 0.4, saves: 0.4, shots: 0.45 }, 0.5)).toBe("Sharpshooter");
    expect(playstyle({ goals: 0.4, assists: 0.7, saves: 0.5, shots: 0.5 }, 0.5)).toBe("Playmaker");
    expect(playstyle({ goals: 0.4, assists: 0.4, saves: 0.7, shots: 0.4 }, 0.5)).toBe("Anchor");
    expect(playstyle({ goals: 0.6, assists: 0.6, saves: 0.6, shots: 0.6 }, 0.5)).toBe("Carry");
    expect(playstyle({ goals: 0.5, assists: 0.52, saves: 0.5, shots: 0.5 }, 0.5)).toBe("All-rounder");
    expect(playstyle(null, 1)).toBe("Solo");
  });
});

describe("winConditions and closeGames", () => {
  const games: EGame[] = [];
  for (let i = 0; i < 6; i++) games.push(game("win", [p("Me", "b", { goals: 2 }), p("O", "o", { goals: 0 })], "1v1"));
  for (let i = 0; i < 6; i++) games.push(game("loss", [p("Me", "b", { goals: 0 }), p("O", "o", { goals: 1 })], "1v1"));
  const rows = toRows(games, me);

  it("finds the conditions that move win rate most", () => {
    const top = winConditions(rows);
    const scored = top.find((c) => c.label === "You score 2+")!;
    expect(scored.winRate).toBe(1);
    expect(scored.games).toBe(6);
  });

  it("splits close games from blowouts and grades clutch", () => {
    const c = closeGames(rows);
    expect(c.close.games).toBe(6); // the 0–1 losses
    expect(c.blowout.games).toBe(0);
    expect(c.grade).toBe("F");
  });
});

describe("bySessionIndex", () => {
  it("restarts the count after a long gap", () => {
    const games = [
      game("win", [p("Me", "b")], "1v1", 10),
      game("loss", [p("Me", "b")], "1v1", 10),
      game("win", [p("Me", "b")], "1v1", 60 * 5),
    ];
    const out = bySessionIndex(toRows(games, me));
    expect(out[0]).toEqual({ wins: 2, games: 2 });
    expect(out[1]).toEqual({ wins: 0, games: 1 });
  });
});

describe("histogram", () => {
  it("bins values evenly", () => {
    const h = histogram([100, 150, 400, 410, 800], 4);
    expect(h.bins.reduce((a, b) => a + b.count, 0)).toBe(5);
    expect(h.max).toBeGreaterThan(0);
  });
});

describe("records", () => {
  it("tracks bests and streaks", () => {
    const games = [
      game("win", [p("Me", "b", { score: 500, is_mvp: true, mmr: 1000, mmr_change: 9 })], "1v1"),
      game("win", [p("Me", "b", { score: 812, is_mvp: true, mmr: 1009, mmr_change: 9 })], "1v1"),
      game("loss", [p("Me", "b", { score: 200, mmr: 1000, mmr_change: -9 })], "1v1"),
    ];
    const r = Object.fromEntries(records(toRows(games, me)).map((e) => [e.label, e.value]));
    expect(r["Highest score"]).toBe(812);
    expect(r["Win streak"]).toBe(2);
    expect(r["MVP streak"]).toBe(2);
    expect(r["Peak MMR"]).toBe(1009);
    expect(r["Best session"]).toBe(9);
  });
});

describe("squads", () => {
  const trio = (result: "win" | "loss", s: [number, number, number], mates = ["Kai", "Rio"]) =>
    game(result, [
      p("Me", "b", { score: s[0], assists: 2 }),
      p(mates[0], "b", { score: s[1], goals: 2 }),
      p(mates[1], "b", { score: s[2], saves: 4 }),
      p("O1", "o"), p("O2", "o"), p("O3", "o"),
    ], "3v3");
  const games = [
    trio("win", [300, 500, 200]),
    trio("win", [600, 400, 200]),
    trio("loss", [300, 400, 500]),
    trio("loss", [300, 400, 200], ["Kai", "Zed"]),
  ];
  const rows = toRows(games, me);

  it("keeps only games with every member on the user's team", () => {
    expect(squadRows(rows, [kai, rio])).toHaveLength(3);
    expect(squadRows(rows, [kai])).toHaveLength(4);
  });

  it("splits stats, roles and carriers per member", () => {
    const s = squadStats(squadRows(rows, [kai, rio]), [kai, rio]);
    expect(s.winRate).toBeCloseTo(2 / 3);
    expect(s.carriers.map((c) => c.key)).toEqual(["kai", "me", "rio"]);
    expect(s.roles.me).toBe("Playmaker");
    expect(s.roles.kai).toBe("Striker");
    expect(s.roles.rio).toBe("Anchor");
    expect(dynamicLine(s.roles, { kai: "Kai", rio: "Rio" })).toBe("Kai finishes, you set up, Rio holds the back.");
  });

  it("splits lineups into full squad, partial squad and neither", () => {
    const l = lineups(rows, [kai, rio]);
    expect(l[0]).toMatchObject({ members: ["kai", "rio"], games: 3, wins: 2 });
    expect(l[1]).toMatchObject({ members: ["kai"], games: 1, wins: 0 });
    expect(l[2]).toMatchObject({ members: ["rio"], games: 0 });
  });
});

describe("teammates", () => {
  const friends = [{ id: "u-kai", label: "Kai", target: buildTarget("u-kai", ["Kai"]) }];
  const g = (mates: EPlayer[]) => game("win", [p("Me", "b"), ...mates, p("O", "o")], "3v3");
  const rows = toRows([
    g([p("Kai", "b"), p("Zed", "b")]),
    g([{ ...p("KAI ", "b"), user_id: null }, p("Zed", "b")]),        // friend, unlinked row, odd casing
    g([p("Zed", "b"), p("Rand1", "b")]),
    g([{ ...p("Bo", "b"), user_id: "u-bo" }, p("Rand2", "b")]),
    g([{ ...p("Bo", "b"), user_id: null }, { ...p("Bo", "b"), user_id: null, player_name: "Rand3" }]),
    g([{ ...p("Bo", "b"), user_id: "u-bo" }, p("Rand4", "b")]),
  ], me);

  it("groups friends, app users and name-only teammates", () => {
    const t = teammates(rows, friends);
    const by = Object.fromEntries(t.map((x) => [x.label, x]));
    expect(by.Kai).toMatchObject({ id: "u-kai", isFriend: true, games: 2 });
    expect(by.Zed).toMatchObject({ id: "name:zed", isFriend: false, games: 3 });
    expect(by.Bo).toMatchObject({ id: "u-bo", isFriend: false, games: 3 }); // unlinked "Bo" row joins the account
    expect(by.Rand1).toBeUndefined(); // one-off randoms are left out
  });
});
