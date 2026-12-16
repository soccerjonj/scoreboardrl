/**
 * Logging a whole night at once: many photos are read in the background,
 * checked in one list, then saved together. It lives outside the page so that
 * opening another tab doesn't lose it.
 */
import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { findLoggedGame, sameScoreboard } from "@/lib/duplicate";
import type { GGame } from "@/lib/gameView";
import { believableRank, parseRank, type ParsedRank } from "@/lib/parsedRank";
import { photoTakenAt } from "@/lib/photoDate";
import { lookupProfilesByPlayerNames, oneLetterOff } from "@/lib/playerLinking";
import { rankValue } from "@/lib/rankNames";
import { preparePhoto, ReadError, readScoreboard, type ParsedScoreboard } from "@/lib/readScoreboard";
import { isRankedSoccar, loadFriendIds, saveGame, type PlayerStat, type ToNotify } from "@/lib/saveGame";

type GameMode = Database["public"]["Enums"]["game_mode"];
type GameType = Database["public"]["Enums"]["game_type"];
export type Linked = Awaited<ReturnType<typeof lookupProfilesByPlayerNames>>;

export type NightGame = {
  id: number;
  file: File;
  at: number;
  /** The photo didn't say when it was taken. */
  guessed: boolean;
  status: "waiting" | "reading" | "ready" | "failed" | "saving" | "saved";
  /** Why it couldn't be read or saved. */
  error?: string;
  players: PlayerStat[];
  mode: GameMode;
  type: GameType;
  /** No rank on the photo, so it was a tournament or casual game. */
  unranked: boolean;
  result: "win" | "loss";
  me: string | null;
  newRank: ParsedRank | null;
  badge: ParsedRank | null;
  linked: Linked;
  /** Already saved, so it's left out. `again` is the same match twice in this pile. */
  logged: { by: "you" | "again" | "friend"; name?: string; pending?: boolean } | null;
};

export type Night = { userId: string; rlName: string | null; games: NightGame[]; saving: boolean };

export const MAX_PHOTOS = 30;
const AT_ONCE = 3;
const BETWEEN_GAMES = 7 * 60_000;
const BUSY_WAIT = 12_000;
/** Guessed times can be hours out, so look further for a teammate's copy. */
const HALF_DAY = 12 * 60 * 60_000;

// ── Pure parts ──────────────────────────────────────────────────────────────

const norm = (s: string) => s.trim().toLowerCase();
const byTime = (a: NightGame, b: NightGame) => a.at - b.at || a.id - b.id;

/** Goals ahead, from this player's side. */
export function leadFor(players: PlayerStat[], me: string | null): number {
  const team = players.find((p) => me && norm(p.name) === norm(me))?.team;
  return team ? players.reduce((sum, p) => sum + (p.team === team ? p.goals : -p.goals), 0) : 0;
}

export const meIn = (g: Pick<NightGame, "players" | "me">) => g.players.find((p) => g.me && norm(p.name) === norm(g.me)) ?? null;
export const canSave = (g: NightGame) => g.status === "ready" && !g.logged && !!meIn(g);

/**
 * Photos that don't say when they were taken sit between the ones that do,
 * seven minutes apart, in the order they were picked.
 */
export function fillTimes(times: Array<number | null>, now: number): number[] {
  const out = [...times];
  if (out.every((t) => t == null)) return out.map((_, i) => now - (out.length - 1 - i) * BETWEEN_GAMES);
  const first = out.findIndex((t) => t != null);
  for (let i = first - 1; i >= 0; i--) out[i] = out[i + 1]! - BETWEEN_GAMES;
  for (let i = first + 1; i < out.length; i++) out[i] ??= Math.min(out[i - 1]! + BETWEEN_GAMES, now);
  return out as number[];
}

/**
 * Your rank after each ranked game and whether it moved, following one game to
 * the next. `before` is the rank you came in with, where that's known.
 */
export function planRanks(games: NightGame[], before: Map<string, ParsedRank>): Map<number, { rank: ParsedRank | null; change: "up" | "down" | "none" }> {
  const last = new Map(before);
  const plan = new Map<number, { rank: ParsedRank | null; change: "up" | "down" | "none" }>();
  for (const g of [...games].sort(byTime)) {
    if (!isRankedSoccar(g.mode, g.type)) continue;
    const prev = last.get(g.mode) ?? null;
    const rank = g.newRank && believableRank(g.newRank, g.badge, prev);
    const diff = rank && prev && prev.rank_tier !== "unranked" ? rankValue(rank.rank_tier, rank.rank_division) - rankValue(prev.rank_tier, prev.rank_division) : 0;
    if (rank) last.set(g.mode, rank);
    plan.set(g.id, { rank, change: diff > 0 ? "up" : diff < 0 ? "down" : "none" });
  }
  return plan;
}

/** Later photos of a match that's already in the pile. */
export function markRepeats(games: NightGame[]): NightGame[] {
  const seen: NightGame[] = [];
  const repeats = new Set<number>();
  for (const g of [...games].sort(byTime)) {
    if (!g.players.length || g.status === "failed") continue;
    if (seen.some((s) => s.mode === g.mode && sameScoreboard(s.players, g.players))) repeats.add(g.id);
    else seen.push(g);
  }
  return games.map((g) =>
    repeats.has(g.id) ? (g.logged ? g : { ...g, logged: { by: "again" as const } })
      : g.logged?.by === "again" ? { ...g, logged: null } : g);
}

/** For showing it like any other game. */
export function asGame(g: NightGame, userId: string): GGame {
  const me = meIn(g);
  return {
    id: String(g.id), played_at: new Date(g.at).toISOString(), game_mode: g.mode, game_type: g.type, result: g.result,
    tournament_type: g.type === "tournament" ? "soccar" : null, created_by: userId,
    game_players: g.players.map((p, i) => ({
      ...p, id: `${g.id}-${i}`, player_name: p.name, contribution_score: null, mmr: p.mmr ?? null, mmr_change: p.mmr_change ?? null,
      user_id: p === me ? userId : g.linked.find((l) => l.rl_account_name && norm(l.rl_account_name) === norm(p.name))?.user_id ?? null,
    })),
  } as unknown as GGame;
}

// ── The pile being worked on ────────────────────────────────────────────────

let night: Night | null = null;
let run = 0; // bumped when the pile is thrown away, so late answers are ignored
let nextId = 1;
let busyUntil = 0;
const listeners = new Set<() => void>();
const set = (next: Night | null) => { night = next; listeners.forEach((l) => l()); };
const setGames = (change: (games: NightGame[]) => NightGame[]) => { if (night) set({ ...night, games: markRepeats(change(night.games)) }); };
const patch = (id: number, p: Partial<NightGame>) => setGames((games) => games.map((g) => (g.id === id ? { ...g, ...p } : g)));
const find = (id: number) => night?.games.find((g) => g.id === id);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const getNight = () => night;
export const useNight = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => night);
export const clearNight = () => { run++; set(null); };

export async function startNight(userId: string, rlName: string | null, files: File[]): Promise<void> {
  const mine = ++run;
  const now = Date.now();
  const blank = (file: File, at: number): NightGame => ({
    id: nextId++, file, at, guessed: true, status: "waiting", players: [], mode: "2v2", type: "competitive", unranked: false,
    result: "win", me: null, newRank: null, badge: null, linked: [], logged: null,
  });
  const picked = files.slice(0, MAX_PHOTOS);
  set({ userId, rlName, saving: false, games: picked.map((f, i) => blank(f, now - (picked.length - 1 - i) * BETWEEN_GAMES)) });
  const taken: Array<number | null> = [];
  for (const f of picked) taken.push(await photoTakenAt(f, now));
  if (mine !== run) return;
  const times = fillTimes(taken, now);
  setGames((games) => games.map((g, i) => ({ ...g, at: times[i], guessed: taken[i] == null })));
  await readAll();
}

/** Reads whatever is waiting, a few at a time. */
async function readAll() {
  const mine = run;
  const worker = async () => {
    for (;;) {
      const next = mine === run ? [...(night?.games ?? [])].sort(byTime).find((g) => g.status === "waiting") : undefined;
      if (!next) return;
      patch(next.id, { status: "reading", error: undefined });
      await readOne(next.id, mine);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}

async function readOne(id: number, mine: number) {
  let failures = 0;
  for (;;) {
    const g = find(id);
    if (!g || mine !== run) return;
    try {
      const photo = await preparePhoto(g.file);
      while (Date.now() < busyUntil) await sleep(Math.min(1000, busyUntil - Date.now()));
      const board = await readScoreboard(photo, night!.rlName);
      if (mine !== run || !find(id)) return;
      patch(id, { ...fromBoard(board, night!.rlName), status: "ready" });
      await checkLogged(id);
      return;
    } catch (e) {
      if (mine !== run) return;
      const err = e as Error;
      const kind = err instanceof ReadError ? err.kind : "failed";
      if (kind === "busy") { busyUntil = Date.now() + BUSY_WAIT; continue; }
      if (kind === "limit") {
        setGames((games) => games.map((x) => (x.id === id || x.status === "waiting" ? { ...x, status: "failed", error: err.message } : x)));
        return;
      }
      if (++failures < 2) { await sleep(1500); continue; } // a dropped connection is usually back by now
      patch(id, { status: "failed", error: err.message });
      return;
    }
  }
}

function fromBoard(board: ParsedScoreboard, rlName: string | null): Partial<NightGame> {
  let players: PlayerStat[] = board.players.map((p) => ({
    ...p, score: p.score ?? 0, goals: p.goals ?? 0, assists: p.assists ?? 0, saves: p.saves ?? 0, shots: p.shots ?? 0, damage: p.damage ?? 0,
    ...(parseRank(p.rank_tier, p.rank_division) ?? { rank_tier: null, rank_division: null }),
  }));
  const exact = rlName ? players.find((p) => norm(p.name) === norm(rlName)) : undefined;
  const close = rlName && !exact ? players.filter((p) => oneLetterOff(norm(p.name), norm(rlName))) : [];
  const row = exact ?? (close.length === 1 ? close[0] : undefined);
  if (row && row !== exact) players = players.map((p) => (p === row ? { ...p, name: rlName! } : p)); // misread by a letter
  const me = row ? (row === exact ? row.name : rlName) : null;
  const lead = leadFor(players, me);
  return {
    players, me, mode: board.game_mode, type: board.game_type === "casual" ? "casual" : "competitive", unranked: board.game_type === "casual",
    result: lead ? (lead > 0 ? "win" : "loss") : board.result ?? "win", // own goals aren't credited to anyone, so ask the reader when level
    newRank: parseRank(board.new_rank_tier, board.new_rank_division), badge: row ? parseRank(row.rank_tier, row.rank_division) : null,
  };
}

/** Finds the accounts on the board, and any copy of the match that's already saved. */
async function checkLogged(id: number) {
  const g = find(id);
  if (!g || !night || g.status !== "ready") return;
  const { userId } = night;
  try {
    const linked = await lookupProfilesByPlayerNames(g.players.map((p) => p.name), userId);
    const found = await findLoggedGame({
      userId, me: meIn(g), players: g.players, gameMode: g.mode, playedAt: new Date(g.at).toISOString(),
      teammateIds: linked.map((p) => p.user_id).filter((x) => x !== userId), ...(g.guessed ? { windowMs: HALF_DAY } : {}),
    });
    if (find(id)?.players !== g.players) return; // edited meanwhile; that edit checks again
    const seat = found?.game_players.find((p) => p.user_id === userId) as { submission_status?: string } | undefined;
    patch(id, {
      linked,
      logged: !found ? null : found.created_by === userId ? { by: "you" } : {
        by: "friend", name: linked.find((p) => p.user_id === found.created_by)?.rl_account_name ?? "A teammate", pending: seat?.submission_status === "pending",
      },
    });
  } catch { /* offline; it's checked again before saving */ }
}

export function editGame(id: number, change: Partial<Pick<NightGame, "players" | "mode" | "type" | "result" | "at">>) {
  const g = find(id);
  if (!g) return;
  const next = { ...change } as Partial<NightGame>;
  if (change.at) next.guessed = false;
  if (change.players) {
    // Renaming your own row shouldn't lose track of which one is you.
    const row = g.players.findIndex((p) => p === meIn(g));
    if (row >= 0) next.me = change.players[row]?.name ?? g.me;
    const [was, is] = [leadFor(g.players, g.me), leadFor(change.players, next.me ?? g.me)];
    if (is !== 0 && Math.sign(is) !== Math.sign(was)) next.result = is > 0 ? "win" : "loss";
  }
  patch(id, { ...next, error: undefined });
}

/** After the numbers were changed by hand. */
export const recheck = (id: number) => checkLogged(id);

export const removeGame = (id: number) => {
  setGames((games) => games.filter((g) => g.id !== id));
  if (night && !night.games.length) clearNight();
};

export const retryFailed = () => {
  setGames((games) => games.map((g) => (g.status === "failed" ? { ...g, status: "waiting", error: undefined } : g)));
  return readAll();
};

/** Picking yourself in one game finds you under the same name in the others. */
export function pickMe(id: number, name: string) {
  const changed: number[] = [];
  setGames((games) => games.map((g) => {
    if (g.id !== id && (meIn(g) || !g.players.some((p) => norm(p.name) === norm(name)))) return g;
    const row = g.players.find((p) => norm(p.name) === norm(name))!;
    const lead = leadFor(g.players, name);
    changed.push(g.id);
    return { ...g, me: row.name, badge: parseRank(row.rank_tier, row.rank_division), result: lead ? (lead > 0 ? "win" : "loss") : g.result };
  }));
  return Promise.all(changed.map(checkLogged));
}

export const setUnrankedType = (type: "tournament" | "casual") => setGames((games) => games.map((g) => (g.unranked && g.status === "ready" ? { ...g, type } : g)));

/** The guessed times, moved together so the last one lands here. */
export function moveGuessed(lastAt: number) {
  const last = Math.max(...(night?.games ?? []).filter((g) => g.guessed).map((g) => g.at));
  setGames((games) => games.map((g) => (g.guessed ? { ...g, at: g.at + lastAt - last } : g)));
}

/** Photos were picked newest first: swap the guessed times end to end. */
export function flipGuessed() {
  const guessed = [...(night?.games ?? [])].filter((g) => g.guessed).sort(byTime);
  const at = new Map(guessed.map((g, i) => [g.id, guessed[guessed.length - 1 - i].at]));
  setGames((games) => games.map((g) => (at.has(g.id) ? { ...g, at: at.get(g.id)! } : g)));
}

/** When your newest saved game in this playlist was played. */
async function newestSaved(userId: string, mode: GameMode): Promise<number> {
  const { data } = await supabase.from("game_players").select("games!inner(played_at, game_mode, game_type)").eq("user_id", userId)
    .eq("games.game_mode", mode).eq("games.game_type", "competitive").order("games(played_at)", { ascending: false }).limit(1);
  const at = (data as unknown as Array<{ games: { played_at: string } | null }> | null)?.[0]?.games?.played_at;
  return at ? Date.parse(at) : 0;
}

export type NightResult = { saved: number; failed: number; notify: Array<ToNotify & { gameId: string }>; newestId: string | null };

export async function saveNight(): Promise<NightResult> {
  const none: NightResult = { saved: 0, failed: 0, notify: [], newestId: null };
  if (!night || night.saving) return none;
  set({ ...night, saving: true });
  const mine = run;
  const { userId } = night;
  try {
    // A friend may have logged some of these since they were read.
    await Promise.all(night.games.filter(canSave).map((g) => checkLogged(g.id)));
    if (mine !== run || !night) return none;

    const ready = night.games.filter(canSave).sort(byTime);
    const friendIds = await loadFriendIds(userId);
    const { data: stored } = await supabase.from("ranks").select("game_mode, rank_tier, rank_division").eq("user_id", userId).eq("game_type", "competitive");
    const before = new Map<string, ParsedRank>();
    const newest = new Map<string, number>();
    for (const mode of new Set(ready.filter((g) => isRankedSoccar(g.mode, g.type)).map((g) => g.mode))) {
      newest.set(mode, await newestSaved(userId, mode));
      const rank = stored?.find((r) => r.game_mode === mode);
      // Catching up on an old night: today's rank isn't what they started it with.
      if (rank && newest.get(mode)! < ready.find((g) => g.mode === mode)!.at) before.set(mode, rank);
    }
    const plan = planRanks(ready, before);

    // Newest first: the database takes a rank only from a game newer than the
    // last change, so the first one saved has to be the one that counts.
    const result = { ...none, notify: [] as NightResult["notify"] };
    const saved: NightGame[] = [];
    const told = new Set<string>();
    for (const g of [...ready].reverse()) {
      if (mine !== run) return result;
      patch(g.id, { status: "saving", error: undefined });
      try {
        const { id, notify } = await saveGame({
          userId, me: g.me, gameMode: g.mode, gameType: g.type, result: g.result, divisionChange: plan.get(g.id)?.change ?? "none",
          tournamentType: g.type === "tournament" ? "soccar" : null, playedAt: new Date(g.at).toISOString(), players: g.players,
          photo: g.file, viaPhoto: true, newRank: plan.get(g.id)?.rank ?? null, linked: find(g.id)?.linked ?? g.linked, friendIds,
        });
        patch(g.id, { status: "saved" });
        saved.push(g);
        result.saved++;
        result.newestId ??= id;
        for (const n of notify) {
          // Somebody who has to confirm each game hears about each; friends hear once.
          if (!n.pending && told.has(n.userId)) continue;
          if (!n.pending) told.add(n.userId);
          result.notify.push({ ...n, gameId: id });
        }
      } catch (e) {
        result.failed++;
        patch(g.id, { status: "ready", error: (e as Error).message || "Couldn't save this one." });
      }
    }

    for (const [mode, at] of newest) {
      const later = saved.filter((g) => g.mode === mode && isRankedSoccar(g.mode, g.type) && g.at > at).sort(byTime).reverse();
      const rank = later.map((g) => plan.get(g.id)?.rank).find(Boolean);
      const mmr = later.map((g) => meIn(g)?.mmr).find((m) => m != null);
      const change = { ...(rank ?? {}), ...(mmr != null ? { mmr } : {}) };
      if (Object.keys(change).length) await supabase.from("ranks").update(change).eq("user_id", userId).eq("game_mode", mode as GameMode).eq("game_type", "competitive");
    }
    return result;
  } finally {
    if (mine === run && night) set({ ...night, saving: false });
  }
}
