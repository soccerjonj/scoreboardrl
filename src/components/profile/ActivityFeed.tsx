import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import GameList from "@/components/game/GameList";
import { buildTarget } from "@/lib/playerMatch";
import type { GGame } from "@/lib/gameView";
import type { ActivityGame } from "@/types/profile";

type Props = {
  games: ActivityGame[];
  /** Whose profile this is. */
  currentUserId?: string | null;
  /** The viewer's friends, highlighted when they were on the profile owner's team. */
  viewerFriendIds?: Set<string>;
  /** How the profile owner is named in the game detail ("You" on your own profile). */
  subjectLabel?: string;
  /** Link to the full list (own profile only). */
  seeAllHref?: string;
};

const INITIAL_VISIBLE = 5;

/** Profile activity rows lack player ids, so the detail sheet is read-only here. */
const toGGame = (g: ActivityGame): GGame => ({
  id: g.id,
  played_at: g.playedAt,
  game_mode: g.gameMode,
  game_type: g.gameType,
  tournament_type: g.tournamentType ?? null,
  result: g.result,
  tournament_games: g.tournamentId ? [{ tournament_id: g.tournamentId }] : [],
  game_players: g.allPlayers.map((p) => ({
    user_id: p.userId,
    player_name: p.playerName,
    team: p.team,
    score: p.score,
    goals: p.goals,
    assists: p.assists,
    saves: p.saves,
    shots: p.shots,
    is_mvp: p.isMvp,
    contribution_score: p.contributionScore,
  })),
});

export default function ActivityFeed({ games, currentUserId = null, viewerFriendIds, subjectLabel, seeAllHref }: Props) {
  const { user } = useAuth();
  const [showAll, setShowAll] = useState(false);
  const converted = useMemo(
    () => games.map(toGGame).sort((a, b) => new Date(b.played_at).getTime() - new Date(a.played_at).getTime()),
    [games]
  );
  const subject = useMemo(() => buildTarget(currentUserId, []), [currentUserId]);
  if (!games.length) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Recent games</h2>
        {seeAllHref && <Link to={seeAllHref} className="text-xs text-muted-foreground hover:text-foreground">See all</Link>}
      </div>
      <GameList
        games={converted}
        subject={subject}
        subjectLabel={subjectLabel}
        limit={showAll ? undefined : INITIAL_VISIBLE}
        colorOf={(p) =>
          !p.user_id ? null
          : p.user_id === user?.id && p.user_id !== currentUserId ? "hsl(var(--primary))"
          : viewerFriendIds?.has(p.user_id) ? "hsl(var(--tier-platinum))" : null}
        readOnly
      />
      {!seeAllHref && games.length > INITIAL_VISIBLE && (
        <button onClick={() => setShowAll((v) => !v)} className="h-10 w-full rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground">
          {showAll ? "Show less" : `Show ${games.length - INITIAL_VISIBLE} more`}
        </button>
      )}
    </div>
  );
}
