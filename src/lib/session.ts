import { oneLetterOff } from "@/lib/playerLinking";

/**
 * Sessions: games played in one sitting with the same people. Every screen
 * goes through sessionNumbers, so Home, the game list, recaps and Stats agree.
 */

export const SESSION_GAP_MS = 3 * 60 * 60 * 1000; // 3 hours

type Mate = { user_id?: string | null; player_name?: string | null };
export type Sitting = { at: number; mates: Mate[] };

const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();

/**
 * Who you were playing with in each game: teammates who are also on your team
 * in the game before or after. Randoms from matchmaking almost never are, so
 * solo queue comes out as nobody. Each person comes back as one id, whether
 * a game has their account, their name, or a name the reader got one letter wrong.
 */
function people(games: Sitting[]): { ids: string[][]; party: string[][] } {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k) ?? k;
    if (p === k) return k;
    const root = find(p);
    parent.set(k, root);
    return root;
  };
  const join = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
  const keyOf = (m: Mate) => (norm(m.player_name) ? `n:${norm(m.player_name)}` : `u:${m.user_id}`);
  for (const g of games) for (const m of g.mates) if (m.user_id && norm(m.player_name)) join(`u:${m.user_id}`, keyOf(m));
  const near = (i: number, j: number) => j >= 0 && j < games.length && Math.abs(games[i].at - games[j].at) <= SESSION_GAP_MS;
  games.forEach((g, i) => {
    if (!near(i, i + 1)) return;
    for (const m of g.mates) for (const o of games[i + 1].mates) if (oneLetterOff(norm(m.player_name), norm(o.player_name))) join(keyOf(m), keyOf(o));
  });
  const ids = games.map((g) => g.mates.map((m) => find(keyOf(m))));
  const party = ids.map((mine, i) => [...new Set(mine.filter((id) => [i - 1, i + 1].some((j) => near(i, j) && ids[j].includes(id))))].sort());
  return { ids, party };
}

const sameParty = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The teammates you played with in each game; empty for solo queue. */
export function parties<M extends Mate>(games: Array<{ at: number; mates: M[] }>): M[][] {
  const { ids, party } = people(games);
  return games.map((g, i) => g.mates.filter((_, k) => party[i].includes(ids[i][k])));
}

/**
 * Which session each game is in, oldest first. A session ends after a 3-hour
 * break, or when the people you're playing with change: an evening with one
 * friend and then another is two sessions, and so is a duo followed by solo queue.
 */
export function sessionNumbers(games: Sitting[]): number[] {
  const { party } = people(games);
  let n = 0;
  return games.map((g, i) => {
    if (i > 0 && (g.at - games[i - 1].at > SESSION_GAP_MS || !sameParty(party[i], party[i - 1]))) n++;
    return n;
  });
}

/**
 * When "today" began: 4am, not midnight, so a late night counts as one day and
 * the games before midnight don't vanish while you're still playing.
 */
export function startOfToday(now = new Date()): number {
  const start = new Date(now);
  start.setHours(4, 0, 0, 0);
  if (start > now) start.setDate(start.getDate() - 1);
  return start.getTime();
}
