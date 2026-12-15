import { useEffect, useRef, useState } from "react";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { Trophy, ChevronDown, ChevronUp, Plus } from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";
import { ROUND_LABELS, ROUND_ORDER, TOURNAMENT_TYPE_LABELS, RoundKey } from "@/hooks/useTournamentSession";
import BracketTree, { RoundResult } from "@/components/tournament/BracketTree";
import StartTournamentSheet from "@/components/tournament/StartTournamentSheet";
import { cn } from "@/lib/utils";

type Tournament = {
  id: string;
  user_id: string;
  game_mode: string;
  tournament_type: string;
  status: string;
  outcome: string | null;
  current_round: string;
  created_at: string;
};

type TournamentGame = {
  id: string;
  tournament_id: string;
  game_id: string;
  round: string;
  game_number: number;
};

type GameResult = {
  id: string;
  result: string;
  played_at: string;
  game_mode: string;
  game_players: Array<{
    id: string;
    player_name: string;
    score: number;
    goals: number;
    assists: number;
    saves: number;
    shots: number;
    team: string | null;
    is_mvp: boolean;
    user_id: string | null;
  }>;
};

function highestRound(rounds: RoundResult[]): string {
  for (let i = ROUND_ORDER.length - 1; i >= 0; i--) {
    if (rounds.find((r) => r.round === ROUND_ORDER[i])) {
      return ROUND_LABELS[ROUND_ORDER[i]];
    }
  }
  return "Round 1";
}

function TournamentCard({ tournament, viewerId, autoExpand = false }: { tournament: Tournament; viewerId: string; autoExpand?: boolean }) {
  const [expanded, setExpanded] = useState(autoExpand);
  const [bracketRounds, setBracketRounds] = useState<RoundResult[]>([]);
  const [games, setGames] = useState<GameResult[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailLoaded, setDetailLoaded] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Auto-expand and scroll into view if the URL points at this tournament
  useEffect(() => {
    if (autoExpand) {
      setExpanded(true);
      loadDetail();
      // Wait a frame for layout, then scroll
      requestAnimationFrame(() => {
        cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoExpand]);

  const loadDetail = async () => {
    if (detailLoaded) return;
    setLoadingDetail(true);
    try {
      const { data: tgRows } = await supabase
        .from("tournament_games")
        .select("*")
        .eq("tournament_id", tournament.id)
        .order("created_at", { ascending: true });

      const rows = (tgRows ?? []) as TournamentGame[];
      const gameIds = rows.map((r) => r.game_id);
      if (gameIds.length === 0) { setDetailLoaded(true); return; }

      const { data: gamesData } = await supabase
        .from("games")
        .select("id, result, played_at, game_mode, game_players(id, player_name, score, goals, assists, saves, shots, team, is_mvp, user_id)")
        .in("id", gameIds);

      const gd = (gamesData ?? []) as GameResult[];
      const resultMap = new Map(gd.map((g) => [g.id, g.result as "win" | "loss"]));
      setGames(gd);

      // Build bracket rounds
      const roundsMap = new Map<string, RoundResult>();
      rows.forEach((tg) => {
        const res = resultMap.get(tg.game_id);
        if (!res) return;
        const existing = roundsMap.get(tg.round);
        if (existing) {
          existing.games.push({ result: res, game_number: tg.game_number });
        } else {
          roundsMap.set(tg.round, {
            round: tg.round as RoundKey,
            games: [{ result: res, game_number: tg.game_number }],
          });
        }
      });
      setBracketRounds(Array.from(roundsMap.values()));
    } finally {
      setLoadingDetail(false);
      setDetailLoaded(true);
    }
  };

  const handleToggle = () => {
    if (!expanded) loadDetail();
    setExpanded((p) => !p);
  };

  const isWinner = tournament.outcome === "winner";
  const isEliminated = tournament.outcome === "eliminated";
  const isActive = tournament.status === "active";

  // Aggregate stats
  // Our side only. The owner stands in when you're looking at a friend's run.
  const teamPlayers = games.flatMap((g) => {
    const us = [viewerId, tournament.user_id]
      .map((id) => g.game_players.find((p) => p.user_id === id))
      .find((p) => p?.team);
    return us ? g.game_players.filter((p) => p.team === us.team) : [];
  });
  const totalGames = games.length;
  const wins = games.filter((g) => g.result === "win").length;

  return (
    <Card ref={cardRef as any} className={cn(
      "overflow-hidden transition-all scroll-mt-20",
      isWinner && "border-gold/30",
      isEliminated && "border-border/40",
      isActive && "border-primary/30",
      autoExpand && "ring-2 ring-primary/30",
    )}>
      {/* Top stripe */}
      <div className={cn(
        "h-0.5 w-full",
        isWinner && "bg-gold",
        isEliminated && "bg-loss",
        isActive && "bg-primary",
      )} />

      <CardContent className="py-3 px-4">
        <button onClick={handleToggle} className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className={cn(
              "w-4 h-4 shrink-0",
              isWinner ? "text-gold" : isActive ? "text-primary" : "text-muted-foreground"
            )} />
            <div className="text-left min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display font-bold text-sm">
                  {tournament.game_mode} {TOURNAMENT_TYPE_LABELS[tournament.tournament_type as keyof typeof TOURNAMENT_TYPE_LABELS] ?? tournament.tournament_type}
                </span>
                {tournament.tournament_type !== "soccar" && (
                  <Badge variant="outline" className="text-2xs px-1.5 py-0 text-muted-foreground border-border/50">
                    Special
                  </Badge>
                )}
                {isWinner && (
                  <Badge className="text-2xs px-1.5 py-0 bg-gold/20 text-gold border-gold/30">
                    Champion
                  </Badge>
                )}
                {isEliminated && bracketRounds.length > 0 && (
                  <Badge variant="outline" className="text-2xs px-1.5 py-0 text-loss border-loss/30">
                    Out · {highestRound(bracketRounds)}
                  </Badge>
                )}
                {!isWinner && !isEliminated && !isActive && (
                  <Badge variant="outline" className="text-2xs px-1.5 py-0 text-muted-foreground border-border/50">
                    Not finished
                  </Badge>
                )}
                {isActive && (
                  <Badge variant="outline" className="text-2xs px-1.5 py-0 text-primary border-primary/30 animate-pulse">
                    Live
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {format(new Date(tournament.created_at), "MMM d, yyyy")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {totalGames > 0 && (
              <span className="text-xs text-muted-foreground font-mono">{wins}/{totalGames}</span>
            )}
            {loadingDetail ? (
              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
            ) : expanded ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </div>
        </button>

        {/* Expanded detail */}
        {expanded && (
          <div className="mt-4 space-y-4">
            {/* Bracket */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Bracket</p>
              {bracketRounds.length > 0 ? (
                <BracketTree rounds={bracketRounds} outcome={tournament.outcome} currentRound={isActive ? tournament.current_round : null} />
              ) : (
                <p className="text-xs text-muted-foreground">No games logged yet.</p>
              )}
            </div>

            {/* Aggregate stats */}
            {totalGames > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Team Stats</p>
                <div className="grid grid-cols-5 gap-2">
                  {[
                    { label: "Games", value: totalGames },
                    { label: "Wins", value: wins },
                    { label: "Goals", value: teamPlayers.reduce((s, p) => s + (p.goals ?? 0), 0) },
                    { label: "Assists", value: teamPlayers.reduce((s, p) => s + (p.assists ?? 0), 0) },
                    { label: "Saves", value: teamPlayers.reduce((s, p) => s + (p.saves ?? 0), 0) },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex flex-col items-center py-2 rounded-lg bg-background/60">
                      <span className="font-display font-bold text-base">{value}</span>
                      <span className="text-2xs text-muted-foreground">{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Game list */}
            {games.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Games</p>
                <div className="space-y-2">
                  {games.map((g) => {
                    const isWin = g.result === "win";
                    return (
                      <div key={g.id} className={cn(
                        "flex items-center gap-3 px-3 py-2 rounded-lg border",
                        isWin ? "border-win/20 bg-win/5" : "border-loss/20 bg-loss/5"
                      )}>
                        <span className={cn(
                          "text-xs font-display font-bold",
                          isWin ? "text-win" : "text-loss"
                        )}>
                          {isWin ? "WIN" : "LOSS"}
                        </span>
                        <span className="text-xs text-muted-foreground">{format(new Date(g.played_at), "h:mm a")}</span>
                        <div className="flex-1 flex flex-wrap gap-1">
                          {g.game_players.map((p) => (
                            <span key={p.id} className="text-2xs text-muted-foreground">
                              {p.player_name} ({p.score})
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Tournaments() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("focus");
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [loading, setLoading] = useState(true);
  const [showStart, setShowStart] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) { navigate("/auth"); return; }
    if (!user) return;

    (async () => {
      // Tournaments where I'm a participant (covers ones I joined as a partner)
      const { data: pRows } = await supabase
        .from("tournament_participants")
        .select("tournaments!inner(*)")
        .eq("user_id", user.id)
        .eq("status", "joined");

      const seen = new Set<string>();
      let rows: Tournament[] = [];
      (pRows as any[] ?? [])
        .map((r) => r.tournaments as Tournament)
        .filter((t) => t && !seen.has(t.id) && (seen.add(t.id), true))
        .forEach((t) => rows.push(t));

      // Defensive: also any tournaments where I'm the owner
      const { data: ownerRows } = await supabase
        .from("tournaments")
        .select("*")
        .eq("user_id", user.id);
      (ownerRows as Tournament[] ?? []).forEach((t) => {
        if (!seen.has(t.id)) { seen.add(t.id); rows.push(t); }
      });

      // If a deep-link points at a tournament we don't already have, try to
      // fetch it directly (RLS will gate access).
      if (focusId && !seen.has(focusId)) {
        const { data: t } = await supabase
          .from("tournaments")
          .select("*")
          .eq("id", focusId)
          .single();
        if (t) rows.push(t as Tournament);
      }

      // Sort newest-first, but keep the focused tournament pinned at top
      rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      if (focusId) {
        rows.sort((a, b) => (a.id === focusId ? -1 : b.id === focusId ? 1 : 0));
      }

      setTournaments(rows);
      setLoading(false);
    })();
  }, [user, authLoading, navigate, focusId]);

  if (authLoading || loading) {
    return (
      <AppLayout>
        <PageSkeleton />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold">Tournaments</h1>
            <p className="text-sm text-muted-foreground">Your daily tournament history</p>
          </div>
          <Button variant="hero" size="sm" className="gap-2" onClick={() => setShowStart(true)}>
            <Plus className="w-4 h-4" />
            Start
          </Button>
        </div>

        {tournaments.length === 0 ? (
          <Card className="border-dashed border-border/50">
            <CardContent className="py-12 text-center space-y-4">
              <Trophy className="w-10 h-10 text-muted-foreground/40 mx-auto" />
              <div>
                <p className="text-muted-foreground">No tournaments yet</p>
                <p className="text-xs text-muted-foreground/60 mt-1">Start a tournament session and log your games</p>
              </div>
              <Button variant="hero" className="gap-2" onClick={() => setShowStart(true)}>
                <Plus className="w-4 h-4" />
                Start Tournament
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {tournaments.map((t) => (
              <TournamentCard key={t.id} tournament={t} viewerId={user!.id} autoExpand={focusId === t.id} />
            ))}
          </div>
        )}
      </div>

      <StartTournamentSheet open={showStart} onOpenChange={setShowStart} />
    </AppLayout>
  );
}
