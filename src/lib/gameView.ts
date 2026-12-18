/**
 * One view model for a logged game, used by every game list and the game
 * detail sheet. Pages fetch games in slightly different shapes; anything that
 * matches `GGame` (Supabase rows with `game_players`, or a converted profile
 * activity game) renders the same way everywhere.
 */
import { differenceInCalendarDays, format } from "date-fns";
import { matchesTarget, type PlayerMatchTarget } from "@/lib/playerMatch";
import { getGameCategory, isExtraMode, EXTRA_MODE_LABELS, TOURNAMENT_TYPE_LABELS, type GameCategory } from "@/lib/gameModes";
import { parties, sessionNumbers } from "@/lib/session";

export type GPlayer = {
  id?: string;
  user_id: string | null;
  player_name: string;
  team: string | null;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  is_mvp: boolean;
  contribution_score?: number | null;
  mmr?: number | null;
  mmr_change?: number | null;
  /** The rank after the game. Only ever the uploader's own row. */
  rank_tier?: string | null;
  rank_division?: string | null;
};

/**
 * A game belongs to at most one tournament (unique in the database), so the API
 * returns the link as a single object, not a list. Lists are accepted too.
 */
type LinkRow = { tournament_id: string; round?: string; game_number?: number };
export type TournamentLink = LinkRow | LinkRow[] | null;

export function tournamentLinkOf(game: object): LinkRow | null {
  const link = (game as { tournament_games?: TournamentLink }).tournament_games;
  return (Array.isArray(link) ? link[0] : link) ?? null;
}

export const tournamentIdOf = (game: object): string | null => tournamentLinkOf(game)?.tournament_id ?? null;

export type GGame = {
  id: string;
  played_at: string;
  game_mode: string;
  game_type: string;
  tournament_type?: string | null;
  result: string;
  created_by?: string | null;
  division_change?: string | null;
  screenshot_url?: string | null;
  tournament_games?: TournamentLink;
  game_players: GPlayer[];
};

export type GameView = {
  game: GGame;
  me: GPlayer | null;
  myTeam: string;
  oppTeam: string;
  mates: GPlayer[];
  opps: GPlayer[];
  win: boolean;
  goalsFor: number;
  goalsAgainst: number;
  teamSize: number;
  modeLabel: string;
  category: GameCategory;
  mmrChange: number | null;
  tournamentId: string | null;
};

const MODE_LABEL: Record<string, string> = { "1v1": "1v1", "2v2": "2v2", "3v3": "3v3", "4v4": "4v4" };

/** Playlist name without the ranked/casual part: "2v2", "Hoops". */
export const modeName = (mode: string): string =>
  MODE_LABEL[mode] ?? EXTRA_MODE_LABELS[mode as keyof typeof EXTRA_MODE_LABELS] ?? mode;

export function modeLabelOf(g: Pick<GGame, "game_mode" | "game_type" | "tournament_type">): string {
  const cat = getGameCategory(g);
  const base = modeName(g.game_mode);
  if (cat === "tournament" || cat === "special_tournament") {
    // Soccar is the default; name the others ("3v3 Rumble tournament") unless
    // the mode already does.
    const type = g.tournament_type;
    const named = type && type !== "soccar" && !isExtraMode(g.game_mode);
    return `${base}${named ? ` ${TOURNAMENT_TYPE_LABELS[type as keyof typeof TOURNAMENT_TYPE_LABELS] ?? type}` : ""} tournament`;
  }
  if (cat === "casual") return `${base} casual`;
  if (cat === "competitive") return `${base} ranked`;
  return base;
}

export function viewGame(game: GGame, subject: PlayerMatchTarget): GameView {
  const players = game.game_players ?? [];
  const me = players.find((p) => matchesTarget(p, subject)) ?? null;
  const myTeam = me?.team ?? "blue";
  const oppTeam = myTeam === "blue" ? "orange" : "blue";
  const byScore = (a: GPlayer, b: GPlayer) => b.score - a.score;
  const mates = players.filter((p) => p !== me && (p.team ?? "blue") === myTeam).sort(byScore);
  const opps = players.filter((p) => (p.team ?? "blue") === oppTeam).sort(byScore);
  const sum = (ps: GPlayer[]) => ps.reduce((a, p) => a + (p.goals ?? 0), 0);
  const mode = game.game_mode;
  return {
    game,
    me,
    myTeam,
    oppTeam,
    mates,
    opps,
    win: game.result === "win",
    goalsFor: (me?.goals ?? 0) + sum(mates),
    goalsAgainst: sum(opps),
    teamSize: mode === "1v1" ? 1 : mode === "2v2" || mode.endsWith("_2v2") ? 2 : mode === "4v4" ? 4 : 3,
    modeLabel: modeLabelOf(game),
    category: getGameCategory(game),
    mmrChange: me?.mmr_change ?? null,
    tournamentId: tournamentIdOf(game),
  };
}

export type SessionGroup = {
  key: string; label: string; games: GGame[]; wins: number; losses: number; mmr: number | null;
  /** Who you played with; empty for solo queue. */
  with: string[];
  /** Those same people in each game, by game id, under whatever name that scoreboard gave them. */
  partyIn: Record<string, GPlayer[]>;
};

/** Friendly label for the day a session started. */
export function dayLabel(at: Date, now = new Date()): string {
  const days = differenceInCalendarDays(now, at);
  if (days === 0) return at.getHours() >= 17 ? "Tonight" : "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return format(at, "EEEE");
  return format(at, at.getFullYear() === now.getFullYear() ? "MMM d" : "MMM d, yyyy");
}

/** Group newest-first games into play sessions: a 3-hour break or a change of teammates splits them. */
export function groupSessions(games: GGame[], subject: PlayerMatchTarget, now = new Date()): SessionGroup[] {
  const views = games.map((g) => viewGame(g, subject)).reverse();
  const sittings = views.map((v) => ({ at: new Date(v.game.played_at).getTime(), mates: v.mates }));
  const numbers = sessionNumbers(sittings).reverse();
  const party = parties(sittings).reverse();
  const groups: SessionGroup[] = [];
  games.forEach((g, i) => {
    // Everyone in a session played with the same people, so its latest game says who.
    if (i === 0 || numbers[i] !== numbers[i - 1]) groups.push({ key: g.id, label: "", games: [], wins: 0, losses: 0, mmr: null, with: party[i].map((p) => p.player_name), partyIn: {} });
    const s = groups[groups.length - 1];
    s.games.push(g);
    s.partyIn[g.id] = party[i];
    if (g.result === "win") s.wins++;
    else if (g.result === "loss") s.losses++;
    const ch = views[games.length - 1 - i].mmrChange;
    if (ch != null) s.mmr = (s.mmr ?? 0) + ch;
  });
  // Label by when the session started (its oldest game). Repeat labels get a time.
  const seen = new Map<string, number>();
  for (const s of groups) {
    const start = new Date(s.games[s.games.length - 1].played_at);
    const base = dayLabel(start, now);
    seen.set(base, (seen.get(base) ?? 0) + 1);
    s.label = base;
  }
  for (const s of groups) {
    if ((seen.get(s.label) ?? 0) > 1) s.label = `${s.label}, ${format(new Date(s.games[s.games.length - 1].played_at), "h:mmaaa")}`;
  }
  return groups;
}

export type StatAverages = { score: number; goals: number; assists: number; saves: number; shots: number; games: number };

/** The subject's per-game averages, by game mode. */
export function averagesByMode(games: GGame[], subject: PlayerMatchTarget): Record<string, StatAverages> {
  const acc: Record<string, StatAverages> = {};
  for (const g of games) {
    const me = g.game_players?.find((p) => matchesTarget(p, subject));
    if (!me) continue;
    const a = (acc[g.game_mode] ??= { score: 0, goals: 0, assists: 0, saves: 0, shots: 0, games: 0 });
    a.score += me.score; a.goals += me.goals; a.assists += me.assists; a.saves += me.saves; a.shots += me.shots; a.games++;
  }
  for (const a of Object.values(acc)) {
    a.score /= a.games; a.goals /= a.games; a.assists /= a.games; a.saves /= a.games; a.shots /= a.games;
  }
  return acc;
}

/** Ids of games holding an all-time best (score, goals, assists or saves) for the subject. One goal, assist or save isn't worth a tag. */
export function personalBestIds(games: GGame[], subject: PlayerMatchTarget, minGames = 10): Set<string> {
  const ids = new Set<string>();
  const mine = games
    .map((g) => ({ g, me: g.game_players?.find((p) => matchesTarget(p, subject)) }))
    .filter((x): x is { g: GGame; me: GPlayer } => !!x.me);
  if (mine.length < minGames) return ids;
  for (const k of ["score", "goals", "assists", "saves"] as const) {
    const best = mine.reduce((a, b) => (b.me[k] > a.me[k] ? b : a));
    if (best.me[k] > 1) ids.add(best.g.id);
  }
  return ids;
}
