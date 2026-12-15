import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Camera, Plus, ChevronRight, Info } from "lucide-react";
import TournamentBannerCard from "@/components/tournament/TournamentBannerCard";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { calculateContributionScores } from "@/lib/carryScore";
import { getRankIcon } from "@/lib/rankIcons";
import { tierTextClass } from "@/lib/rankColors";
import AppLayout from "@/components/layout/AppLayout";
import { isStandardGame } from "@/lib/gameModes";
import GameList from "@/components/game/GameList";
import { fetchUserGames } from "@/lib/fetchGames";
import SessionSummaryBanner from "@/components/dashboard/SessionSummaryBanner";
import SeasonCountdownCard from "@/components/dashboard/SeasonCountdownCard";
import type { FriendProfileInfo } from "@/lib/sessionSummary";

// ─── CountUp component ────────────────────────────────────────────────────────
const CountUp = ({ to, decimals = 0, suffix = "", duration = 700 }: { to: number; decimals?: number; suffix?: string; duration?: number }) => {
  const [val, setVal] = useState(0);
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
      setVal(parseFloat((eased * to).toFixed(decimals)));
      if (p < 1) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [to, decimals, duration]);
  return <>{val.toFixed(decimals)}{suffix}</>;
};

type GameMode     = Database["public"]["Enums"]["game_mode"];
type RankTier     = Database["public"]["Enums"]["rank_tier"];
type RankDivision = Database["public"]["Enums"]["rank_division"];
type GamePlayerRow = Database["public"]["Tables"]["game_players"]["Row"];
type GameRow       = Database["public"]["Tables"]["games"]["Row"];
type GameWithPlayers = GameRow & { game_players: GamePlayerRow[] };

type RankData = {
  game_mode:      GameMode;
  rank_tier:      RankTier;
  rank_division:  RankDivision | null;
  mmr:            number | null;
};

const rankDisplayName = (tier: RankTier): string =>
  tier === "unranked"
    ? "Unranked"
    : tier.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

const gameModeLabels: Record<GameMode, string> = {
  "1v1": "1v1", "2v2": "2v2", "3v3": "3v3", "4v4": "4v4",
  "rumble_3v3": "Rumble", "hoops_2v2": "Hoops", "snowday_3v3": "Snow Day",
  "dropshot_3v3": "Dropshot", "heatseeker_2v2": "Heatseeker",
};
const normalizeName  = (v?: string | null) => v?.trim().toLowerCase() ?? "";


const Dashboard = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  const [loading, setLoading]             = useState(true);
  const [ranks, setRanks]                 = useState<RankData[]>([]);
  const [games, setGames]                 = useState<GameWithPlayers[]>([]);

  const [heroMode, setHeroMode] = useState<GameMode | null>(null);
  const [rlName, setRlName]               = useState<string | null>(null);
  const [showContribInfo, setShowContribInfo] = useState(false);
  const [friendIds, setFriendIds]             = useState<Set<string>>(new Set());
  // Profile lookup map for the Session Summary's "Played With" section
  const [friendProfiles, setFriendProfiles]   = useState<Map<string, FriendProfileInfo>>(new Map());

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      setLoading(true);
      try {
        const [profileRes, ranksRes, friendsRes] = await Promise.all([
          supabase.from("profiles").select("rl_account_name, username").eq("user_id", user.id).single(),
          supabase.from("ranks").select("game_mode, rank_tier, rank_division, mmr").eq("user_id", user.id).eq("game_type", "competitive"),
          supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted").or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`),
        ]);

        if (profileRes.error) throw profileRes.error;
        if (ranksRes.error)   throw ranksRes.error;

        const friendIdSet = new Set<string>();
        (friendsRes.data || []).forEach((r) => {
          const fid = r.sender_id === user.id ? r.receiver_id : r.sender_id;
          if (fid) friendIdSet.add(fid);
        });
        setFriendIds(friendIdSet);

        // Fetch friend profile info (display name + avatar) so the Session
        // Summary card can render rich "Played With" rows. Fire-and-forget;
        // missing entries fall back to the player_name from the game row.
        if (friendIdSet.size > 0) {
          const { data: friendProfileRows } = await supabase
            .from("profiles")
            .select("user_id, username, rl_account_name, avatar_url")
            .in("user_id", Array.from(friendIdSet));
          const map = new Map<string, FriendProfileInfo>();
          (friendProfileRows ?? []).forEach((p: any) => {
            map.set(p.user_id, {
              displayName: p.rl_account_name ?? p.username ?? "Friend",
              avatarUrl: p.avatar_url ?? null,
            });
          });
          setFriendProfiles(map);
        }

        const loadedGames = await fetchUserGames<GameWithPlayers>(user.id);

        setRlName(profileRes.data?.rl_account_name ?? null);
        setRanks((ranksRes.data || []) as RankData[]);
        setGames(loadedGames);
      } catch (err: any) {
        toast({ title: "Failed to load", description: err.message, variant: "destructive" });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user, toast]);

  const userTarget = useMemo(() => {
    const names = [normalizeName(rlName)].filter(Boolean);
    return { userId: user?.id, names };
  }, [user?.id, rlName]);

  // ── Recalculate contribution scores for all games on every load ──────────────
  const backfillCarryScores = useCallback(async (loadedGames: GameWithPlayers[]) => {
    if (!user) return;

    const needsBackfill = loadedGames.filter((game) =>
      (game.game_players ?? []).every((p) => p.team != null)
    );

    if (needsBackfill.length === 0) return;

    // Build a flat map of player_row_id → new contribution_score
    const playerScoreUpdates = new Map<string, number>();

    for (const game of needsBackfill) {
      const playersForCalc = (game.game_players ?? []).map((p) => ({
        name:    p.player_name,
        team:    p.team as "blue" | "orange",
        score:   p.score,
        goals:   p.goals,
        assists: p.assists,
        saves:   p.saves,
        shots:   p.shots,
      }));

      const contributionMap = calculateContributionScores(playersForCalc);

      await Promise.all(
        (game.game_players ?? []).map((row) => {
          const contributionScore = contributionMap.get(normalizeName(row.player_name)) ?? 1;
          playerScoreUpdates.set(row.id, contributionScore);
          return supabase
            .from("game_players")
            .update({ contribution_score: contributionScore })
            .eq("id", row.id);
        })
      );
    }

    // Patch in-memory state directly — no re-fetch, no dataset mismatch
    setGames((prev) =>
      prev.map((game) => ({
        ...game,
        game_players: (game.game_players ?? []).map((p) => {
          const updated = playerScoreUpdates.get(p.id);
          return updated !== undefined ? { ...p, contribution_score: updated } : p;
        }),
      }))
    );
  }, [user]);

  useEffect(() => {
    if (!loading && games.length > 0) {
      backfillCarryScores(games);
    }
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps


  // ── Quick stats ─────────────────────────────────────────────────────────────
  const quickStats = useMemo(() => {
    let totalGames = 0, wins = 0, totalScore = 0, totalGoals = 0, mvps = 0;
    let totalContrib = 0, contribGames = 0;
    const results: string[] = [];
    games.forEach((game) => {
      // Only count standard games in quick stats (competitive 1v1/2v2/3v3 + tournament Soccar 2v2/3v3)
      if (!isStandardGame(game as any)) return;
      const userRow = game.game_players?.find(
        (p) => (userTarget.userId && p.user_id === userTarget.userId) || userTarget.names.includes(normalizeName(p.player_name))
      );
      if (!userRow) return;
      totalGames++;
      if (game.result === "win") wins++;
      totalScore += userRow.score;
      totalGoals += userRow.goals;
      if (userRow.is_mvp) mvps++;
      const ts = game.game_mode === "1v1" ? 1 : (game.game_mode === "2v2" || game.game_mode === "hoops_2v2" || game.game_mode === "heatseeker_2v2") ? 2 : 3;
      const cs = userRow.contribution_score ?? 0;
      if (cs > 0 && ts > 1) { totalContrib += cs * ts; contribGames++; }
      results.push(game.result);
    });

    // Current streak: direction + consecutive count from most recent game
    let currentStreakCount = 0;
    let currentStreakType: "win" | "loss" | null = null;
    if (results.length > 0) {
      currentStreakType = results[0] === "win" ? "win" : "loss";
      for (const r of results) {
        if (r === currentStreakType) currentStreakCount++;
        else break;
      }
    }

    return {
      totalGames,
      wins,
      winRate:     totalGames ? Math.round((wins / totalGames) * 100) : 0,
      avgScore:    totalGames ? Math.round(totalScore / totalGames) : 0,
      goalsPerGame: totalGames ? totalGoals / totalGames : 0,
      mvpRate:     totalGames ? Math.round((mvps / totalGames) * 100) : 0,
      currentStreakCount,
      currentStreakType,
      avgContributionScore: contribGames ? totalContrib / contribGames : null,
    };
  }, [games, userTarget]);

  const recentStreak = useMemo(
    () => games.slice(0, 5).map((g) => (g.result === "win" ? "W" : "L")),
    [games]
  );

  if (authLoading || loading) {
    return (
      <AppLayout>
        <PageSkeleton />
      </AppLayout>
    );
  }

  if (!user) return null;

  return (
    <AppLayout>
      <div className="space-y-6">
        {/* Greeting — the Log button lives in the tab bar on mobile */}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">{games.length === 0 ? "Welcome" : "Welcome back"}</p>
            <h1 className="text-2xl font-semibold tracking-tight truncate">{rlName ?? "Player"}</h1>
          </div>
          <Link to="/log-game" className="hidden md:block">
            <Button className="gap-2">
              <Plus className="w-4 h-4" />
              Log game
            </Button>
          </Link>
        </div>

        {games.length === 0 ? (
          /* First run: one job — log a game */
          <Card className="overflow-hidden">
            <CardContent className="p-6 space-y-5">
              <div className="w-12 h-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
                <Camera className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-semibold tracking-tight">Log your first game</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Finish a match, snap the scoreboard, and we'll pull everyone's stats. Your trends, streaks and
                  contribution score build from there.
                </p>
              </div>
              <ol className="space-y-2 text-sm">
                {["Take a photo of the post-match scoreboard", "Check the numbers", "Save. That's it"].map((t, i) => (
                  <li key={t} className="flex items-center gap-3">
                    <span className="w-6 h-6 shrink-0 rounded-full bg-secondary border border-border flex items-center justify-center font-mono text-xs">{i + 1}</span>
                    {t}
                  </li>
                ))}
              </ol>
              <Link to="/log-game" className="block">
                <Button size="lg" className="w-full gap-2">
                  <Camera className="w-5 h-5" /> Snap a scoreboard
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          (() => {
            const modes = (["1v1", "2v2", "3v3"] as GameMode[]).filter((m) => ranks.some((r) => r.game_mode === m));
            const preferred = (["2v2", "3v3", "1v1"] as GameMode[]).find((m) => ranks.find((r) => r.game_mode === m && r.mmr != null)) ?? modes[0];
            const mode = heroMode && modes.includes(heroMode) ? heroMode : preferred;
            const rank = ranks.find((r) => r.game_mode === mode);
            const tier = rank?.rank_tier ?? "unranked";
            const div = rank?.rank_division;
            const streak = quickStats.currentStreakCount > 0
              ? `${quickStats.currentStreakCount}${quickStats.currentStreakType === "win" ? "W" : "L"}`
              : "—";

            return (
              <Card>
                <CardContent className="p-5 space-y-5">
                  {/* Rank + MMR */}
                  {rank ? (
                    <div className="flex items-center gap-4">
                      <img src={getRankIcon(tier)} alt="" className="w-14 h-14 object-contain shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className={cn("text-sm font-semibold", tierTextClass(tier))}>
                          {rankDisplayName(tier)}{div && tier !== "unranked" ? ` · Div ${div}` : ""}
                        </p>
                        <p className="font-mono text-4xl font-semibold tabular-nums tracking-tight leading-none mt-1">
                          {rank.mmr ?? "—"}
                          <span className="text-sm font-sans font-medium text-muted-foreground ml-1.5">MMR</span>
                        </p>
                      </div>
                      {modes.length > 1 && (
                        <div className="flex flex-col gap-1 shrink-0" role="tablist" aria-label="Playlist">
                          {modes.map((m) => (
                            <button
                              key={m}
                              role="tab"
                              aria-selected={m === mode}
                              onClick={() => setHeroMode(m)}
                              className={cn(
                                "h-8 px-2.5 rounded-md font-mono text-xs transition-colors",
                                m === mode ? "bg-secondary text-foreground border border-border" : "text-muted-foreground hover:text-foreground"
                              )}
                            >
                              {gameModeLabels[m]}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Link to="/profile" className="flex items-center justify-between rounded-lg border border-dashed border-border px-4 h-12 text-sm text-muted-foreground hover:text-foreground">
                      Add your rank to track MMR <ChevronRight className="w-4 h-4" />
                    </Link>
                  )}

                  {/* Form */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground mr-1.5">Last {recentStreak.length}</span>
                    {recentStreak.map((r, i) => (
                      <span
                        key={i}
                        aria-label={r === "W" ? "Win" : "Loss"}
                        className={cn(
                          "w-7 h-7 rounded-md flex items-center justify-center font-mono text-xs font-semibold",
                          r === "W" ? "bg-win/15 text-win" : "bg-loss/15 text-loss"
                        )}
                      >
                        {r}
                      </span>
                    ))}
                  </div>

                  {/* Key numbers */}
                  <div className="grid grid-cols-4 divide-x divide-border rounded-lg bg-secondary border border-border">
                    {[
                      { label: "Win rate", value: `${quickStats.winRate}%` },
                      { label: "Avg score", value: String(quickStats.avgScore) },
                      { label: "Streak", value: streak, cls: quickStats.currentStreakType === "win" ? "text-win" : quickStats.currentStreakType === "loss" ? "text-loss" : "" },
                      { label: "Contrib", value: quickStats.avgContributionScore !== null ? String(Math.round(quickStats.avgContributionScore)) : "—", info: true },
                    ].map((s) => (
                      <div key={s.label} className="px-2 py-3 text-center">
                        <p className={cn("font-mono text-lg font-semibold tabular-nums leading-none", s.cls)}>{s.value}</p>
                        {s.info ? (
                          <button onClick={() => setShowContribInfo(true)} className="text-2xs text-muted-foreground mt-1.5 inline-flex items-center gap-0.5 hover:text-foreground">
                            {s.label} <Info className="w-3 h-3" />
                          </button>
                        ) : (
                          <p className="text-2xs text-muted-foreground mt-1.5">{s.label}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })()
        )}

        <TournamentBannerCard />
        <SeasonCountdownCard />

        {/* Session Summary — appears when the current play session (games
            within 3h of each other) has ≥2 logged games. Dismissible per-
            game so it doesn't nag during a long session. */}
        <SessionSummaryBanner
          games={games}
          userTarget={userTarget}
          friendProfiles={friendProfiles}
          rlName={rlName}
        />

        {/* Recent games */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent games</h2>
            {games.length > 0 && (
              <Link to="/games" className="text-xs text-muted-foreground hover:text-foreground">See all {games.length}</Link>
            )}
          </div>
          <GameList
            games={games}
            subject={userTarget}
            limit={8}
            colorOf={(p) => (p.user_id && friendIds.has(p.user_id) ? "hsl(var(--tier-platinum))" : null)}
            rlName={rlName}
            openGameId={searchParams.get("game")}
            onGameChange={(g) => setGames((prev) => prev.map((x) => (x.id === g.id ? (g as GameWithPlayers) : x)))}
            onGameRemoved={(id) => setGames((prev) => prev.filter((x) => x.id !== id))}
            empty={<p className="py-6 text-center text-sm text-muted-foreground">Your games will show up here.</p>}
          />
        </div>
      </div>

      <Dialog open={showContribInfo} onOpenChange={setShowContribInfo}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Contribution Score</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground pt-1">
                <p>
                  Measures how much you contributed relative to your teammates — based on score, goals, assists, and saves. Normalized so <span className="font-semibold text-foreground">equal contribution = 100</span> in every game mode.
                </p>
                <div className="space-y-1.5 rounded-lg bg-muted/30 p-3">
                  <div className="flex justify-between"><span className="font-semibold text-foreground">{">"} 100</span><span>carried more than your share</span></div>
                  <div className="flex justify-between"><span className="font-semibold text-foreground">100</span><span>pulled your exact weight</span></div>
                  <div className="flex justify-between"><span className="font-semibold text-foreground">{"<"} 100</span><span>teammates covered your slack</span></div>
                </div>
                <p className="text-xs">Not shown in 1v1 — no teammates to compare against.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default Dashboard;
