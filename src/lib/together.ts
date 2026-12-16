/** You and one or more teammates: the page's address, and the one-line record used in lists. */
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import { memberLine, squadRows, type Row } from "@/lib/statsEngine";

/** The page for you and these people. Somebody without an account has an id like "name:kai". */
export const togetherPath = (ids: string[]) => `/with/${ids.map(encodeURIComponent).join(",")}`;
export const MAX_TOGETHER = 3;
export const parseTogether = (param: string | undefined): string[] => [...new Set((param ?? "").split(",").filter(Boolean))].slice(0, MAX_TOGETHER);

export type TogetherRecord = {
  games: number;
  wins: number;
  /** When you last played together. */
  last: number;
  /** MMR you gained or lost in ranked games together; null when none was recorded. */
  mmr: number | null;
  /** Your part of the points you scored between you. */
  share: number;
};

export function togetherRecord(rows: Row[], targets: PlayerMatchTarget[]): TogetherRecord {
  const members = targets.map((target, i) => ({ key: String(i), target }));
  const shared = squadRows(rows, members);
  let mine = 0, all = 0, mmr: number | null = null;
  for (const r of shared) {
    mine += r.me.score;
    all += r.me.score + members.reduce((sum, m) => sum + (memberLine(r, m)?.score ?? 0), 0);
    if (r.me.mmr_change != null) mmr = (mmr ?? 0) + r.me.mmr_change;
  }
  return { games: shared.length, wins: shared.filter((r) => r.win).length, last: Math.max(0, ...shared.map((r) => r.at)), mmr, share: all ? mine / all : 0.5 };
}
