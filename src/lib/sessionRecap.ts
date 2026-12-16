/**
 * Everything the session recap shows, worked out from the games themselves.
 *
 * Two rules: tournaments, playlists and MMR are never mixed into one number,
 * and nothing is claimed that the saved games can't back up.
 */
import { format } from "date-fns";
import { modeName, tournamentLinkOf, viewGame, type GGame, type GPlayer, type GameView } from "@/lib/gameView";
import { normalizeName, type PlayerMatchTarget } from "@/lib/playerMatch";
import { oneLetterOff } from "@/lib/playerLinking";
import { SESSION_GAP_MS } from "@/lib/session";
import { ROUND_ORDER, isBo3, standingAfter, type RoundKey } from "@/lib/tournamentProgress";

export type Friend = { userId: string; name: string; avatarUrl: string | null };

export type RecapGame = {
  id: string;
  view: GameView;
  me: GPlayer;
  win: boolean;
  goalsFor: number;
  goalsAgainst: number;
  /** False when the goals don't agree with the result (own goals, forfeits): then show no score. */
  scoreKnown: boolean;
  mvp: boolean;
  mmrChange: number | null;
  round: RoundKey | null;
  /** "Round 1", or "Semi-final 2" in a best of three. */
  roundLabel: string | null;
};

export type Run = { state: "won" | "out" | "advanced" | "open"; round: RoundKey; label: string };

export type Track = { mode: string; from: number; to: number; net: number };

export type Chapter = {
  key: string;
  title: string;
  kind: "tournament" | "ranked" | "other";
  games: RecapGame[];
  wins: number;
  losses: number;
  run: Run | null;
  mmr: Track | null;
};

export type Person = {
  key: string;
  name: string;
  avatarUrl: string | null;
  isMe: boolean;
  games: number;
  wins: number;
  losses: number;
  score: number;
  /** Share of the team's output, where 100 a game is an even share. Null without team games. */
  contribution: { total: number; perGame: number } | null;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  topScore: number;
  mvps: number;
};

export type Moment = { personKey: string; who: string; isMe: boolean; gameId: string; text: string; where: string; note: string | null };

export type Rank = { tier: string; division: string | null };

export type SessionRecap = {
  startAt: string;
  endAt: string;
  games: RecapGame[];
  wins: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  chapters: Chapter[];
  /** The ranked playlist played most, with the rank it ended on. */
  mmr: (Track & { games: number; rank: Rank | null }) | null;
  /** You first, then whoever you played with, most games first. */
  people: Person[];
  moments: Moment[];
  headline: string;
  facts: string[];
  duoFacts: string[];
};

const TIERS = [
  "bronze_1", "bronze_2", "bronze_3", "silver_1", "silver_2", "silver_3", "gold_1", "gold_2", "gold_3",
  "platinum_1", "platinum_2", "platinum_3", "diamond_1", "diamond_2", "diamond_3", "champion_1", "champion_2", "champion_3",
  "grand_champion_1", "grand_champion_2", "grand_champion_3", "supersonic_legend",
];
const NUMERAL: Record<string, string> = { "1": "I", "2": "II", "3": "III" };
export const rankName = (tier: string) =>
  tier.split("_").map((w) => NUMERAL[w] ?? w[0].toUpperCase() + w.slice(1)).join(" ");

const ROUND_NAME: Record<RoundKey, string> = {
  round_1: "round 1", round_2: "round 2", quarter_final: "quarter-final", semi_final: "semi-final", final: "final",
};
const inRound = (r: RoundKey) => (r.startsWith("round") ? ROUND_NAME[r] : `the ${ROUND_NAME[r]}`);
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six"];
const count = (n: number) => WORDS[n] ?? String(n);
const time = (g: { played_at: string }) => new Date(g.played_at).getTime();

/** The games played in one sitting with this one, oldest first. */
export function sessionAround(games: GGame[], gameId: string): GGame[] {
  const sorted = [...games].sort((a, b) => time(a) - time(b));
  const at = sorted.findIndex((g) => g.id === gameId);
  if (at < 0) return [];
  let from = at, to = at;
  while (from > 0 && time(sorted[from]) - time(sorted[from - 1]) <= SESSION_GAP_MS) from--;
  while (to < sorted.length - 1 && time(sorted[to + 1]) - time(sorted[to]) <= SESSION_GAP_MS) to++;
  return sorted.slice(from, to + 1);
}

function toRecapGame(game: GGame, target: PlayerMatchTarget): RecapGame | null {
  const view = viewGame(game, target);
  if (!view.me || (game.result !== "win" && game.result !== "loss")) return null;
  const { goalsFor, goalsAgainst, win } = view;
  const link = tournamentLinkOf(game);
  const round = ROUND_ORDER.includes(link?.round as RoundKey) ? (link!.round as RoundKey) : null;
  return {
    id: game.id, view, me: view.me, win, goalsFor, goalsAgainst,
    scoreKnown: goalsFor !== goalsAgainst && goalsFor > goalsAgainst === win,
    mvp: view.teamSize > 1 && !!view.me.is_mvp,
    mmrChange: view.category === "competitive" ? view.mmrChange : null,
    round,
    roundLabel: round && `${capital(ROUND_NAME[round])}${isBo3(round) && link?.game_number ? ` ${link.game_number}` : ""}`,
  };
}

/** How far a run got, from its games alone. Ending one by hand isn't being knocked out. */
function runOf(games: RecapGame[]): Run | null {
  const rounds = games.filter((g) => g.round);
  if (!rounds.length) return null;
  const round = ROUND_ORDER[Math.max(...rounds.map((g) => ROUND_ORDER.indexOf(g.round!)))];
  const played = rounds.filter((g) => g.round === round);
  const { result } = standingAfter(round, played.map((g) => (g.win ? "win" : "loss")));
  if (result.action === "champion") return { state: "won", round, label: "Won the tournament" };
  if (result.action === "eliminated") return { state: "out", round, label: round === "final" ? "Lost the final" : `Out in ${inRound(round)}` };
  if (result.action === "advanced") return { state: "advanced", round, label: `Won ${inRound(round)}` };
  return { state: "open", round, label: `${capital(ROUND_NAME[round])}, ${result.wins}–${result.losses}` };
}

/** MMR before the first of these games and after the last. Null unless both are known. */
function trackOf(mode: string, games: RecapGame[]): Track | null {
  const ranked = games.filter((g) => g.view.category === "competitive" && g.view.game.game_mode === mode && g.me.mmr != null);
  const first = ranked[0]?.me;
  if (!first || first.mmr_change == null) return null;
  const from = first.mmr! - first.mmr_change;
  const to = ranked[ranked.length - 1].me.mmr!;
  // A swing no session could produce is a misread number.
  return Math.abs(to - from) > 60 * ranked.length ? null : { mode, from, to, net: to - from };
}

function chaptersOf(games: RecapGame[], allRuns: Map<string, RecapGame[]>): Chapter[] {
  const group = (mergePlaylists: boolean) => {
    const out: Array<{ key: string; games: RecapGame[] }> = [];
    for (const g of games) {
      const { category, tournamentId } = g.view;
      const key = tournamentId ?? `${category}:${g.view.game.game_mode}`;
      const open = tournamentId || mergePlaylists ? out.find((c) => c.key === key) : out[out.length - 1];
      if (open?.key === key) open.games.push(g);
      else out.push({ key, games: [g] });
    }
    return out;
  };
  let groups = group(false);
  if (groups.length > 6) groups = group(true);

  return groups.map(({ key, games: gs }, i) => {
    const { category, game, modeLabel, tournamentId } = gs[0].view;
    const tournament = category === "tournament" || category === "special_tournament";
    return {
      key: `${key}#${i}`,
      title: category === "competitive" ? `Ranked ${modeName(game.game_mode)}` : category === "casual" ? `Casual ${modeName(game.game_mode)}` : capital(modeLabel),
      kind: tournament ? "tournament" : category === "competitive" ? "ranked" : "other",
      games: gs,
      wins: gs.filter((g) => g.win).length,
      losses: gs.filter((g) => !g.win).length,
      run: tournamentId ? runOf(allRuns.get(tournamentId) ?? gs) : null,
      mmr: trackOf(game.game_mode, gs),
    };
  });
}

/** Whose row each teammate is, across spellings the photo reader got slightly wrong. */
function teammates(games: RecapGame[], friends: Friend[]) {
  const byId = new Map(friends.map((f) => [f.userId, f]));
  const here = new Set<Friend>();
  const exact = (p: GPlayer) =>
    (p.user_id ? byId.get(p.user_id) : friends.find((f) => normalizeName(f.name) === normalizeName(p.player_name))) ?? null;
  for (const g of games) for (const p of g.view.mates) { const f = exact(p); if (f) here.add(f); }

  const keys: string[] = [];
  const rows = games.map((g) => {
    const inGame = new Set([...g.view.mates, ...g.view.opps].map(exact));
    return g.view.mates.map((p) => {
      let friend = exact(p);
      const name = normalizeName(p.player_name);
      if (!friend && !p.user_id) {
        const close = [...here].filter((f) => !inGame.has(f) && oneLetterOff(name, normalizeName(f.name)));
        if (close.length === 1) friend = close[0];
      }
      let key = friend?.userId ?? p.user_id ?? name;
      if (!friend && !p.user_id) key = keys.find((k) => oneLetterOff(k, name)) ?? key;
      if (!keys.includes(key)) keys.push(key);
      return { key, player: p, friend };
    });
  });
  return rows;
}

type Seat = { game: RecapGame; player: GPlayer };

function personOf(key: string, name: string, avatarUrl: string | null, isMe: boolean, seats: Seat[]): Person {
  const sum = (k: "score" | "goals" | "assists" | "saves" | "shots") => seats.reduce((n, s) => n + (s.player[k] ?? 0), 0);
  const wins = seats.filter((s) => s.game.win).length;
  // In a 1v1 it's always the whole "team", so it says nothing.
  const shares = seats.filter((s) => s.game.view.teamSize > 1 && s.player.contribution_score)
    .map((s) => Math.round(s.player.contribution_score! * s.game.view.teamSize));
  const shared = shares.reduce((a, b) => a + b, 0);
  return {
    key, name, avatarUrl, isMe, games: seats.length, wins, losses: seats.length - wins,
    score: sum("score"),
    contribution: shares.length ? { total: shared, perGame: shared / shares.length } : null,
    goals: sum("goals"), assists: sum("assists"), saves: sum("saves"), shots: sum("shots"),
    topScore: Math.max(0, ...seats.map((s) => s.player.score)),
    mvps: seats.filter((s) => s.game.view.teamSize > 1 && s.player.is_mvp).length,
  };
}

const whereOf = (g: RecapGame) => {
  const { category, game, modeLabel } = g.view;
  const place = g.roundLabel ? `Tournament ${g.roundLabel.toLowerCase()}` : category === "competitive" ? `Ranked ${modeName(game.game_mode)}` : capital(modeLabel);
  return g.scoreKnown ? `${place}, ${g.win ? "won" : "lost"} ${g.goalsFor}–${g.goalsAgainst}` : `${place}, ${g.win ? "win" : "loss"}`;
};

/** A person's two best games. Only good ones: this gets shared with them in it. */
function momentsOf(person: Person, seats: Seat[], earlier: RecapGame[]): Moment[] {
  const scored = seats.map((s) => {
    const { goals, assists, saves, score, is_mvp } = s.player;
    const solo = s.game.view.teamSize === 1;
    const feats: string[] = [];
    if (goals >= (solo ? 5 : 3)) feats.push(goals === 3 ? "hat trick" : `${goals} goals`);
    if (assists >= 3) feats.push(`${assists} assists`);
    if (saves >= 5) feats.push(`${saves} saves`);
    const special = feats.length > 0;
    if (!solo && is_mvp) feats.push("MVP");
    const weight = goals * 2 + assists * 1.5 + saves + (is_mvp ? 2 : 0) + (s.game.win ? 1.5 : 0);
    return { ...s, feats, rank: (special ? 100 : feats.length ? 50 : 0) + weight, score };
  });
  const picked = scored.filter((s) => s.feats.length).sort((a, b) => b.rank - a.rank).slice(0, 2);
  if (picked.length < 2) {
    const top = [...scored].sort((a, b) => b.score - a.score)[0];
    if (top && top.score > 0 && !picked.includes(top)) picked.push({ ...top, feats: [] });
  }
  return picked.map((s) => {
    const mode = s.game.view.game.game_mode;
    const before = person.isMe ? earlier.filter((g) => g.view.game.game_mode === mode) : [];
    // Ties don't count, and a handful of games is no record.
    const most = (k: "goals" | "saves" | "score") => before.length >= 20 && before.every((g) => g.me[k] < s.player[k]);
    const note = most("score") ? "your best score" : most("goals") ? "your most goals" : most("saves") ? "your most saves" : null;
    return {
      personKey: person.key, who: person.name, isMe: person.isMe, gameId: s.game.id,
      text: capital(s.feats.length > 1 ? `${s.feats.slice(0, -1).join(", ")} and ${s.feats[s.feats.length - 1]}` : s.feats[0] ?? `Top score of ${s.score}`),
      where: whereOf(s.game),
      note: note && `${capital(note)} in ${before.length + 1} ${modeName(mode)} games`,
    };
  });
}

/** The first true statement worth leading with, best news first. */
function storyOf(r: Pick<SessionRecap, "games" | "wins" | "losses" | "chapters" | "mmr" | "moments">, mate: string | null, rankBefore: Rank | null, earlier: RecapGame[]) {
  const { games, wins, losses, mmr } = r;
  const runs = r.chapters.filter((c) => c.run);
  const depth = (c: Chapter) => ROUND_ORDER.indexOf(c.run!.round);
  const won = runs.filter((c) => c.run!.state === "won").length;
  const deepest = [...runs].sort((a, b) => depth(b) - depth(a))[0];

  const labels = runs.map((c) => c.run!.label);
  const runFact = !runs.length ? null
    : runs.length === 1 ? (won ? null : `One tournament: ${labels[0].toLowerCase()}`)
    : new Set(labels).size === 1 ? `${count(runs.length)} tournaments, ${runs.length === 2 ? "both" : "each time"} ${labels[0].toLowerCase()}`
    : runs.length <= 3 ? `${count(runs.length)} tournaments: ${labels.map((l) => l.toLowerCase()).join(", then ")}` : `${runs.length} tournaments played`;

  const lost = games.filter((g) => !g.win);
  const close = lost.filter((g) => g.scoreKnown && g.goalsAgainst - g.goalsFor === 1).length;
  const closeFact = close >= 2 && close * 2 >= lost.length
    ? close === lost.length ? `${close === 2 ? "Both" : `All ${close}`} losses were by one goal` : `${close} of ${lost.length} losses were by one goal`
    : null;

  let streak = 0, best = 0;
  for (const g of games) { streak = g.win ? streak + 1 : 0; best = Math.max(best, streak); }
  const streakFact = best >= 3 && losses > 0 ? `${best} wins in a row` : null;

  const pick = (): string => {
    if (won) return won === 1 ? "Won a tournament" : `Won ${won} tournaments`;
    const round = deepest?.run!.round;
    if (round === "final") return "Made a tournament final";
    if (round === "semi_final") return "Made a tournament semi-final";
    const last = deepest?.games[deepest.games.length - 1];
    if (deepest?.run!.state === "out" && last?.scoreKnown && last.goalsAgainst - last.goalsFor === 1) {
      if (round === "quarter_final") return "One goal from the semi-finals";
      if (round === "round_2") return "One goal from the quarter-finals";
    }
    if (round === "quarter_final") return "Made a tournament quarter-final";
    if (rankBefore && mmr?.rank && TIERS.indexOf(rankBefore.tier) >= 0 && TIERS.indexOf(mmr.rank.tier) > TIERS.indexOf(rankBefore.tier)) return `Up to ${rankName(mmr.rank.tier)}`;
    if (mmr && mmr.net > 0) {
      const before = earlier.filter((g) => g.view.category === "competitive" && g.view.game.game_mode === mmr.mode && g.me.mmr != null);
      if (before.length >= 20 && before.every((g) => g.me.mmr! < mmr.to)) return `Highest ${modeName(mmr.mode)} MMR in ${before.length + mmr.games} games`;
    }
    if (!losses && wins >= 3) return `Unbeaten in ${wins} games`;
    if (best >= 4) return `${best} wins in a row`;
    if (runFact) return runFact;
    const mine = r.moments.find((m) => m.isMe && !m.text.startsWith("Top score") && m.text !== "MVP");
    const game = mine && games.find((g) => g.id === mine.gameId);
    if (game?.win && game.scoreKnown) return `${mine!.text} in a ${game.goalsFor}–${game.goalsAgainst} win`;
    if (closeFact) return closeFact;
    if (mmr && mmr.net >= 10) return `Up ${mmr.net} MMR`;
    // The record is right below, so don't say it twice.
    const modes = new Set(games.map((g) => g.view.game.game_mode));
    const mode = modes.size === 1 ? modeName([...modes][0]) : null;
    return mate ? `${mode ?? "Playing"} with ${mate}` : mode ? `${count(games.length)} games of ${mode}` : `${count(games.length)} games`;
  };
  const headline = pick();
  return { headline, facts: [runFact, streakFact, closeFact].filter((f): f is string => !!f && f !== headline && !headline.startsWith(f)).slice(0, 2) };
}

/** Null when there's nothing to recap: fewer than two finished games you were in. */
export function buildSessionRecap(history: GGame[], gameId: string, target: PlayerMatchTarget, friends: Friend[] = [], me: Partial<Friend> = {}): SessionRecap | null {
  const mine = history.map((g) => toRecapGame(g, target)).filter((g): g is RecapGame => !!g)
    .sort((a, b) => time(a.view.game) - time(b.view.game));
  const ids = new Set(sessionAround(mine.map((g) => g.view.game), gameId).map((g) => g.id));
  const games = mine.filter((g) => ids.has(g.id));
  if (games.length < 2) return null;
  const startAt = games[0].view.game.played_at;
  const earlier = mine.filter((g) => time(g.view.game) < time({ played_at: startAt }));

  const allRuns = new Map<string, RecapGame[]>();
  for (const g of mine) {
    const id = g.view.tournamentId;
    if (id) allRuns.set(id, [...(allRuns.get(id) ?? []), g]);
  }
  const chapters = chaptersOf(games, allRuns);

  // MMR: the ranked playlist played most. Never added up across playlists.
  const rankedIn = (mode: string, list: RecapGame[]) => list.filter((g) => g.view.category === "competitive" && g.view.game.game_mode === mode);
  const modes = [...new Set(games.filter((g) => g.view.category === "competitive").map((g) => g.view.game.game_mode))]
    .map((mode) => ({ mode, games: rankedIn(mode, games).length, track: trackOf(mode, games) }))
    .filter((m) => m.track).sort((a, b) => b.games - a.games);
  const top = modes[0];
  const rankAt = (g?: RecapGame): Rank | null =>
    g?.me.rank_tier && g.me.rank_tier !== "unranked" ? { tier: g.me.rank_tier, division: g.me.rank_division ?? null } : null;
  const mmr = top ? { ...top.track!, games: top.games, rank: rankAt(rankedIn(top.mode, games).pop()) } : null;
  const rankBefore = top ? rankAt(rankedIn(top.mode, earlier).pop()) : null;

  const mySeats = games.map((game) => ({ game, player: game.me }));
  const meRow = personOf("me", me.name || games[games.length - 1].me.player_name, me.avatarUrl ?? null, true, mySeats);
  const mates = new Map<string, { friend: Friend | null; seats: Seat[] }>();
  teammates(games, friends).forEach((rows, i) => rows.forEach(({ key, player, friend }) => {
    const m = mates.get(key) ?? { friend: null, seats: [] };
    m.friend ??= friend;
    m.seats.push({ game: games[i], player });
    mates.set(key, m);
  }));
  const people = [...mates]
    // Somebody you were matched with once isn't who you played with.
    .filter(([, m]) => m.friend || (m.seats.length >= 2 && m.seats.length * 2 >= games.length))
    .map(([key, m]) => ({ seats: m.seats, person: personOf(key, m.friend?.name ?? m.seats[m.seats.length - 1].player.player_name, m.friend?.avatarUrl ?? null, false, m.seats) }))
    .sort((a, b) => b.person.games - a.person.games || b.person.goals - a.person.goals);

  const moments = [
    ...momentsOf(meRow, mySeats, earlier),
    ...people.slice(0, 2).flatMap(({ person, seats }) => momentsOf(person, seats, [])),
  ];

  const duoFacts: string[] = [];
  const duo = people[0];
  if (duo) {
    if (duo.seats.length >= 3 && duo.seats.every((s) => s.game.view.teamSize === 2)) {
      const together = duo.seats.map((s) => s.game);
      const goals = together.reduce((n, g) => n + g.goalsFor, 0);
      const assisted = together.reduce((n, g) => n + g.me.assists, 0) + duo.person.assists;
      if (assisted >= 3) duoFacts.push(`You set each other up for ${assisted} of your ${goals} goals`);
    }
    if (meRow.topScore > 0 && meRow.topScore === duo.person.topScore) duoFacts.push(`Same top score: ${meRow.topScore} each`);
  }

  const wins = games.filter((g) => g.win).length;
  const base = { games, wins, losses: games.length - wins, chapters, mmr, moments };
  return {
    ...base,
    ...storyOf(base, people[0]?.person.name ?? null, rankBefore, earlier),
    startAt,
    endAt: games[games.length - 1].view.game.played_at,
    goalsFor: games.reduce((n, g) => n + g.goalsFor, 0),
    goalsAgainst: games.reduce((n, g) => n + g.goalsAgainst, 0),
    people: [meRow, ...people.map((p) => p.person)],
    duoFacts,
  };
}

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
export const recapDate = (r: Pick<SessionRecap, "startAt">) => format(new Date(r.startAt), "EEE, MMM d");
export const RECAP_SITE = "scoreboardrl.vercel.app";

/** The recap as plain text, for pasting into a chat. */
export function recapText(r: SessionRecap): string {
  const score = (g: RecapGame) => (g.scoreKnown ? `${g.goalsFor}–${g.goalsAgainst}` : g.win ? "win" : "loss");
  const mates = r.people.filter((p) => !p.isMe).slice(0, 2).map((p) => p.name).join(" and ");
  return [
    `${r.headline} (${recapDate(r)})`,
    `${r.wins}–${r.losses} over ${r.games.length} games${mates ? ` with ${mates}` : ""}`,
    ...r.chapters.map((c) => {
      const result = c.run?.label ?? `${c.wins}–${c.losses}${c.mmr ? `, ${c.mmr.from} → ${c.mmr.to} MMR` : ""}`;
      return `${c.title}: ${result} (${c.games.map(score).join(", ")})`;
    }),
    ...r.people.slice(0, 3).map((p) => `${p.name}: ${p.score.toLocaleString("en-US")} score (${Math.round(p.score / p.games)} a game), ${p.goals}G ${p.assists}A ${p.saves}SV${p.contribution ? `, contribution ${Math.round(p.contribution.perGame)} a game` : ""}`),
    ...r.moments.filter((m) => !m.text.startsWith("Top score")).map((m) => `${m.who}: ${m.text} (${m.where})`),
    RECAP_SITE,
  ].join("\n");
}
