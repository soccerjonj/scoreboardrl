import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Camera, ChevronRight } from "lucide-react";
import SeasonCountdownCard from "@/components/dashboard/SeasonCountdownCard";
import SessionCard from "@/components/dashboard/SessionCard";
import GameList from "@/components/game/GameList";
import PageSkeleton from "@/components/layout/PageSkeleton";
import TournamentBannerCard from "@/components/tournament/TournamentBannerCard";
import { buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { fetchUserGames } from "@/lib/fetchGames";
import { groupSessions, modeName, viewGame, type GGame } from "@/lib/gameView";
import { cardRows, type CardRank } from "@/lib/playerCard";
import { buildTarget } from "@/lib/playerMatch";
import { tierTextClass } from "@/lib/rankColors";
import { getRankIcon } from "@/lib/rankIcons";
import { rankName } from "@/lib/rankNames";
import { headlineRange, inSeason, useSeasons } from "@/lib/seasons";
import { SESSION_GAP_MS } from "@/lib/session";
import { buildSessionRecap } from "@/lib/sessionRecap";
import { summarize, toRows, winConditions } from "@/lib/statsEngine";
import { cn } from "@/lib/utils";

// Drawing the image needs a library nobody should wait for on Home.
const RecapSheet = lazy(() => import("@/components/recap/RecapSheet"));

const EXAMPLE = [952, 961, 970, 958, 967, 976, 985].map((mmr, i) => ({ id: String(i), mmr, win: i !== 3 }));
const MAIN = ["2v2", "3v3", "1v1"];

const Dashboard = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const { current: season } = useSeasons();

  const [loading, setLoading] = useState(true);
  const [ranks, setRanks] = useState<CardRank[]>([]);
  const [games, setGames] = useState<GGame[]>([]); // newest first
  const [rlName, setRlName] = useState<string | null>(null);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [recapOf, setRecapOf] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let gone = false;
    (async () => {
      setLoading(true);
      try {
        const [profile, rankRows, links, loaded] = await Promise.all([
          supabase.from("profiles").select("rl_account_name").eq("user_id", userId).single(),
          supabase.from("ranks").select("game_mode, rank_tier, rank_division, mmr").eq("user_id", userId).eq("game_type", "competitive"),
          supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted").or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
          fetchUserGames(userId),
        ]);
        if (profile.error) throw profile.error;
        if (rankRows.error) throw rankRows.error;
        if (gone) return;
        setRlName(profile.data?.rl_account_name ?? null);
        setRanks((rankRows.data ?? []).map((r) => ({ mode: r.game_mode, tier: r.rank_tier, division: r.rank_division, mmr: r.mmr })));
        setFriendIds(new Set((links.data ?? []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id))));
        setGames(loaded);
      } catch (err) {
        if (!gone) toast({ title: "Couldn't load your games", description: (err as Error).message, variant: "destructive" });
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
  }, [userId, toast]);

  const me = useMemo(() => buildTarget(userId, [rlName]), [userId, rlName]);

  const session = useMemo(() => {
    const latest = groupSessions(games, me)[0];
    if (!latest) return null;
    const played = [...latest.games].reverse();
    const recap = buildSessionRecap(games, latest.games[0].id, me);
    const main = recap?.mmr?.mode;
    return {
      recapId: latest.games[0].id,
      day: latest.label,
      startAt: played[0].played_at,
      live: Date.now() - Date.parse(latest.games[0].played_at) < SESSION_GAP_MS,
      games: played.map((g) => ({ id: g.id, win: g.result === "win", mmr: g.game_type === "competitive" && g.game_mode === main ? viewGame(g, me).me?.mmr ?? null : null })),
      mmr: recap?.mmr ? { net: recap.mmr.net, mode: modeName(recap.mmr.mode) } : null,
      headline: recap?.headline ?? null,
      mate: latest.with.length ? latest.with.join(" & ") : null,
    };
  }, [games, me]);

  // The same games and range every other screen's headline numbers use.
  const numbers = useMemo(() => {
    const rows = cardRows(toRows([...games].reverse().map((g) => ({ ...g, game_players: g.game_players.map((p) => ({ ...p, team: p.team ?? "" })) })), me));
    const range = headlineRange(rows.map((r) => r.at), season);
    const used = range === "season" ? rows.filter((r) => inSeason(season!, r.at)) : rows;
    const s = summarize(used);
    const tip = winConditions(used).find((c) => c.clear && c.winRate > s.winRate);
    return { ...s, title: range === "season" ? season!.name : "All time", tip };
  }, [games, me, season]);

  if (authLoading || loading) return <PageSkeleton />;
  if (!user) return null;

  if (!games.length) {
    return (
      <div className="mx-auto max-w-lg space-y-5 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Log your first game</h1>
          <p className="mt-1.5 text-muted-foreground">Take a photo of the scoreboard after a match. We read everyone's numbers, and you check them.</p>
        </div>
        <div className="space-y-2">
          <Link to="/log-game" className={cn(buttonVariants({ size: "lg" }), "w-full")}><Camera className="h-5 w-5" /> Snap a scoreboard</Link>
          <p className="text-center text-sm text-muted-foreground">Have photos already? Add a whole night at once.</p>
        </div>
        <div className="space-y-2 pt-2">
          <h2 className="text-base font-semibold">What you'll get</h2>
          <SessionCard example live={false} day="A good night" startAt={new Date().toISOString()} games={EXAMPLE} mmr={{ net: 43, mode: "2v2" }} headline="Six wins out of seven" mate={null} />
        </div>
      </div>
    );
  }

  const shownRanks = MAIN.map((m) => ranks.find((r) => r.mode === m)).filter((r): r is CardRank => !!r && (r.tier !== "unranked" || r.mmr != null));

  return (
    <div className="pb-4">
      <h1 className="sr-only">Home</h1>
      <div className="grid gap-6 md:grid-cols-[minmax(0,380px)_minmax(0,1fr)] md:gap-8">
        <div className="space-y-3 md:sticky md:top-20 md:self-start">
          {session && <SessionCard {...session} onRecap={() => setRecapOf(session.recapId)} />}

          {shownRanks.length > 0 ? (
            <Link to="/stats" aria-label="Your ranks. Open stats" className="grid divide-x divide-border rounded-xl border border-border bg-card hover:bg-secondary" style={{ gridTemplateColumns: `repeat(${shownRanks.length}, minmax(0, 1fr))` }}>
              {shownRanks.map((r) => (
                <span key={r.mode} className="flex flex-col items-center px-1 py-3 text-center">
                  <span className="text-xs text-muted-foreground">{r.mode}</span>
                  <img src={getRankIcon(r.tier)} alt="" className="my-1 h-11 w-11 object-contain" />
                  <span className="font-mono text-xl font-semibold leading-tight">{r.mmr?.toLocaleString("en-US") ?? "–"}</span>
                  <span className={cn("text-2xs font-medium", tierTextClass(r.tier))}>{rankName(r.tier, r.division)}</span>
                </span>
              ))}
            </Link>
          ) : (
            <Link to="/profile" className="flex h-12 items-center justify-between rounded-xl border border-border bg-card px-4 text-sm font-medium hover:bg-secondary">
              Add your rank to track MMR <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground" />
            </Link>
          )}

          <Link to="/stats" className="block rounded-xl border border-border bg-card px-4 py-3 hover:bg-secondary">
            <span className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{numbers.title} · {numbers.games} {numbers.games === 1 ? "game" : "games"}</span>
              <ChevronRight aria-hidden className="h-4 w-4" />
            </span>
            <span className="mt-1.5 grid grid-cols-4 gap-2">
              {[
                { label: "Win rate", value: `${Math.round(numbers.winRate * 100)}%` },
                { label: "Avg score", value: String(Math.round(numbers.perGame.score)) },
                { label: "Goals", value: numbers.perGame.goals.toFixed(1) },
                { label: "Saves", value: numbers.perGame.saves.toFixed(1) },
              ].map((n) => (
                <span key={n.label}>
                  <span className="block font-mono text-lg font-semibold leading-tight">{n.value}</span>
                  <span className="block text-2xs text-muted-foreground">{n.label}</span>
                </span>
              ))}
            </span>
            {numbers.tip && (
              <span className="mt-2.5 block border-t border-border pt-2.5 text-sm">
                You win <span className="font-mono font-semibold text-win">{Math.round(numbers.tip.winRate * 100)}%</span> when {numbers.tip.label.replace(/^You/, "you")}.
              </span>
            )}
          </Link>

          <SeasonCountdownCard />
          <TournamentBannerCard />
        </div>

        <section className="min-w-0">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent games</h2>
            <Link to="/games" className="-my-2 py-2 text-sm text-muted-foreground hover:text-foreground">See all {games.length}</Link>
          </div>
          <GameList
            games={games}
            subject={me}
            limit={8}
            colorOf={(p) => (p.user_id && friendIds.has(p.user_id) ? "hsl(var(--tier-platinum))" : null)}
            rlName={rlName}
            openGameId={searchParams.get("game")}
            onGameChange={(g) => setGames((prev) => prev.map((x) => (x.id === g.id ? g : x)))}
            onGameRemoved={(id) => setGames((prev) => prev.filter((x) => x.id !== id))}
            onRecap={setRecapOf}
          />
        </section>
      </div>

      {recapOf && (
        <Suspense fallback={null}>
          <RecapSheet gameId={recapOf} onClose={() => setRecapOf(null)} games={games} subject={me} rlName={rlName} />
        </Suspense>
      )}
    </div>
  );
};

export default Dashboard;
