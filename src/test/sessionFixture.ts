import type { GGame } from "@/lib/gameView";

type Line = [score: number, goals: number, assists: number, saves: number, shots: number];
type Row = {
  at: string; mode?: string; type?: string; win: boolean; me: Line; mate?: Line; mateName?: string; linked?: boolean;
  against: number; mvp?: "me" | "mate"; mmr?: [after: number, change: number]; rank?: [string, string]; run?: [id: string, round: string, n?: number];
};

const player = (name: string, user: string | null, team: string, [score, goals, assists, saves, shots]: Line, mvp = false) =>
  ({ user_id: user, player_name: name, team, score, goals, assists, saves, shots, is_mvp: mvp, contribution_score: 50 });

export const sessionGame = (r: Row, i = 0): GGame => ({
  id: `${r.at}#${i}`,
  played_at: r.at,
  game_mode: r.mode ?? "2v2",
  game_type: r.type ?? (r.run ? "tournament" : "competitive"),
  tournament_type: r.run ? "soccar" : null,
  result: r.win ? "win" : "loss",
  created_by: "me",
  tournament_games: r.run ? { tournament_id: r.run[0], round: r.run[1], game_number: r.run[2] ?? 1 } : null,
  game_players: [
    { ...player("soccerjonj", "me", "blue", r.me, r.mvp === "me"), mmr: r.mmr?.[0] ?? null, mmr_change: r.mmr?.[1] ?? null, rank_tier: r.rank?.[0] ?? null, rank_division: r.rank?.[1] ?? null },
    ...(r.mate ? [player(r.mateName ?? "TwitchAnthoFN", r.linked === false ? null : "antho", "blue", r.mate, r.mvp === "mate")] : []),
    player("Opponent", null, "orange", [400, r.against, 0, 1, r.against + 2]),
  ],
});

/** A real evening: two tournaments and some ranked, all with the same friend. */
export const REAL_NIGHT: GGame[] = ([
  { at: "2026-12-15T22:57:00Z", win: false, me: [299, 0, 0, 2, 3], mate: [140, 0, 0, 0, 1], against: 6, mmr: [942, -12], rank: ["diamond_2", "II"] },
  { at: "2026-12-15T23:09:00Z", win: false, me: [437, 0, 1, 2, 3], mate: [352, 2, 0, 1, 3], against: 4, run: ["A", "round_1"], mateName: "TwitchAnthofFN", linked: false },
  { at: "2026-12-15T23:25:00Z", win: true, me: [727, 3, 1, 1, 4], mate: [292, 1, 1, 1, 2], against: 3, run: ["B", "round_1"], mvp: "me" },
  { at: "2026-12-15T23:36:00Z", win: false, me: [796, 2, 0, 6, 4], mate: [422, 1, 1, 1, 6], against: 4, run: ["B", "round_2"] },
  { at: "2026-12-15T23:44:00Z", win: false, me: [265, 0, 0, 1, 5], mate: [567, 3, 0, 0, 5], against: 4, mmr: [931, -11], rank: ["diamond_2", "II"] },
  { at: "2026-12-15T23:52:00Z", win: true, me: [392, 1, 1, 1, 3], mate: [796, 3, 1, 4, 4], against: 2, mmr: [942, 11], rank: ["diamond_2", "II"], mvp: "mate" },
  { at: "2026-12-15T23:59:00Z", win: false, me: [525, 2, 0, 1, 5], mate: [146, 0, 1, 0, 1], against: 3, mmr: [931, -11], rank: ["diamond_2", "II"] },
  { at: "2026-12-16T00:07:00Z", win: false, me: [348, 1, 0, 0, 7], mate: [268, 1, 0, 1, 2], against: 5, mmr: [920, -11], rank: ["diamond_2", "I"] },
] satisfies Row[]).map(sessionGame);
