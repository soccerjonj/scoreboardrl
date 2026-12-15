/**
 * Deterministic fake season used by the Stats view tests (and handy for
 * eyeballing the screens in development). Not imported by app code.
 */
import { buildTarget } from "@/lib/playerMatch";
import { toRows, type EGame, type EPlayer } from "@/lib/statsEngine";

export const ME = buildTarget("u-me", ["jstn_fan"]);
export const FRIENDS = [
  { id: "u-kai", label: "Kai", target: buildTarget("u-kai", ["Kai"]) },
  { id: "u-rio", label: "Rio", target: buildTarget("u-rio", ["Rio"]) },
  { id: "u-max", label: "Max", target: buildTarget("u-max", ["Max"]) },
];

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

export function fakeGames(n = 120, seed = 7): EGame[] {
  const r = rng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const games: EGame[] = [];
  // Gaps are generated first, then laid out so the last game is an hour ago.
  const gaps = Array.from({ length: n }, () => (r() < 0.75 ? int(8, 14) * 60_000 : int(12, 40) * 3600_000));
  let t = Date.now() - 3600_000 - gaps.reduce((a, b) => a + b, 0);
  let mmr = 1050;
  for (let i = 0; i < n; i++) {
    t += gaps[i];
    const trio = r() < 0.35;
    const mode = trio ? "3v3" : r() < 0.15 ? "1v1" : "2v2";
    const size = mode === "1v1" ? 1 : mode === "2v2" ? 2 : 3;
    const win = r() < 0.56;
    const line = (name: string, uid: string | null, team: string, bias: { g: number; a: number; s: number }): EPlayer => {
      const goals = Math.max(0, Math.round(r() * 2.2 * bias.g + (win && team === "blue" ? 0.4 : 0)));
      const assists = Math.max(0, Math.round(r() * 1.8 * bias.a));
      const saves = Math.max(0, Math.round(r() * 2.6 * bias.s));
      const shots = goals + int(0, 3);
      return { user_id: uid, player_name: name, team, goals, assists, saves, shots, is_mvp: false, score: goals * 110 + assists * 55 + saves * 55 + shots * 20 + int(40, 160) };
    };
    const mates: EPlayer[] = [];
    if (size >= 2) {
      const pick = r();
      mates.push(pick < 0.55 ? line("Kai", "u-kai", "blue", { g: 1.5, a: 0.7, s: 0.6 })
        : pick < 0.75 ? line("Rio", "u-rio", "blue", { g: 0.7, a: 0.8, s: 1.6 })
        : pick < 0.85 ? line("Max", "u-max", "blue", { g: 1, a: 1, s: 1 })
        : line(`rand${i}`, null, "blue", { g: 1, a: 1, s: 1 }));
    }
    if (size === 3) mates.push(mates[0].player_name === "Rio" || r() < 0.3 ? line(`rand${i}b`, null, "blue", { g: 1, a: 1, s: 1 }) : line("Rio", "u-rio", "blue", { g: 0.7, a: 0.8, s: 1.6 }));
    const change = win ? int(7, 11) : -int(7, 11);
    mmr += change;
    const me = { ...line("jstn_fan", "u-me", "blue", { g: 0.9, a: 1.5, s: 1.2 }), mmr, mmr_change: change };
    const opps = Array.from({ length: size }, (_, k) => line(`opp${i}_${k}`, null, "orange", { g: 1, a: 1, s: 1 }));
    const blue = [me, ...mates];
    const blueGoals = blue.reduce((a, p) => a + p.goals, 0);
    const oppGoals = opps.reduce((a, p) => a + p.goals, 0);
    // Make the scoreline agree with the result.
    if (win && blueGoals <= oppGoals) me.goals += oppGoals - blueGoals + 1;
    if (!win && oppGoals <= blueGoals) opps[0].goals += blueGoals - oppGoals + 1;
    const all = [...blue, ...opps];
    const winners = win ? blue : opps;
    winners.reduce((a, b) => (b.score > a.score ? b : a)).is_mvp = true;
    games.push({ id: `g${i}`, played_at: new Date(t).toISOString(), game_mode: mode, result: win ? "win" : "loss", game_players: all });
  }
  return games;
}

export const fakeRows = (n?: number) => toRows(fakeGames(n), ME);
