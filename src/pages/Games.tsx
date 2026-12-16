import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import PageSkeleton from "@/components/layout/PageSkeleton";
import GameList from "@/components/game/GameList";
import { fetchUserGames } from "@/lib/fetchGames";
import { buildTarget } from "@/lib/playerMatch";
import { isStandardGame } from "@/lib/gameModes";
import type { GGame } from "@/lib/gameView";
import { seasonAt, useSeasons } from "@/lib/seasons";

const RecapSheet = lazy(() => import("@/components/recap/RecapSheet"));

type Result = "all" | "win" | "loss";
type Mode = "all" | "1v1" | "2v2" | "3v3" | "other";
const PAGE = 30;

export default function Games() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [games, setGames] = useState<GGame[]>([]);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [rlName, setRlName] = useState<string | null>(null);
  const [result, setResult] = useState<Result>("all");
  const [mode, setMode] = useState<Mode>("all");
  /** Season number, 0 for games older than any we know, or every season. */
  const [season, setSeason] = useState<number | "all">("all");
  const { seasons } = useSeasons();
  const [limit, setLimit] = useState(PAGE);
  const [recapOf, setRecapOf] = useState<string | null>(searchParams.get("recap"));

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const [loaded, profile, friends] = await Promise.all([
          fetchUserGames(user.id, 1000),
          supabase.from("profiles").select("rl_account_name").eq("user_id", user.id).single(),
          supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted").or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`),
        ]);
        setGames(loaded);
        setRlName(profile.data?.rl_account_name ?? null);
        setFriendIds(new Set((friends.data ?? []).map((r) => (r.sender_id === user.id ? r.receiver_id : r.sender_id))));
      } catch (err) {
        toast({ title: "Couldn't load games", description: (err as Error).message, variant: "destructive" });
      } finally {
        setLoading(false);
      }
    })();
  }, [user, toast]);

  const subject = useMemo(() => buildTarget(user?.id, [rlName]), [user?.id, rlName]);
  const filtered = useMemo(() => games.filter((g) => {
    if (result !== "all" && g.result !== result) return false;
    if (season !== "all" && (seasonAt(seasons, g.played_at)?.number ?? 0) !== season) return false;
    if (mode === "all") return true;
    if (mode === "other") return !isStandardGame(g);
    return g.game_mode === mode && isStandardGame(g);
  }), [games, result, mode, season, seasons]);
  // Only offer seasons there are games in, newest first.
  const played = useMemo(
    () => [...new Set(games.map((g) => seasonAt(seasons, g.played_at)?.number ?? 0))].sort((a, b) => b - a),
    [games, seasons]
  );

  useEffect(() => setLimit(PAGE), [result, mode, season]);

  if (authLoading || loading) return <PageSkeleton />;

  const chip = (on: boolean) => cn(
    "h-8 shrink-0 rounded-full border px-3 text-xs transition-colors",
    on ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"
  );

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center gap-2">
        <Link to="/dashboard" aria-label="Back to home" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground md:hidden">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold">Games</h1>
        <span className="ml-auto font-mono text-xs text-muted-foreground">{filtered.length}</span>
      </div>

      {played.length > 1 && (
        <div role="group" aria-label="Season" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(["all", ...played] as const).map((n) => (
            <button key={n} onClick={() => setSeason(n)} aria-pressed={season === n} className={chip(season === n)}>
              {n === "all" ? "All seasons" : n === 0 ? "Earlier" : `Season ${n}`}
            </button>
          ))}
        </div>
      )}

      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(["all", "win", "loss"] as const).map((r) => (
          <button key={r} onClick={() => setResult(r)} aria-pressed={result === r} className={chip(result === r)}>
            {r === "all" ? "All results" : r === "win" ? "Wins" : "Losses"}
          </button>
        ))}
        <span className="mx-1 w-px shrink-0 bg-border" aria-hidden />
        {(["all", "1v1", "2v2", "3v3", "other"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={chip(mode === m)}>
            {m === "all" ? "All modes" : m === "other" ? "Other" : m}
          </button>
        ))}
      </div>

      <GameList
        games={filtered}
        history={games}
        subject={subject}
        limit={limit}
        seasons={seasons}
        onRecap={setRecapOf}
        colorOf={(p) => (p.user_id && friendIds.has(p.user_id) ? "hsl(var(--tier-platinum))" : null)}
        rlName={rlName}
        openGameId={searchParams.get("game")}
        onGameChange={(g) => setGames((prev) => prev.map((x) => (x.id === g.id ? g : x)))}
        onGameRemoved={(id) => setGames((prev) => prev.filter((x) => x.id !== id))}
        empty={<p className="py-10 text-center text-sm text-muted-foreground">{games.length ? "No games match these filters." : "No games logged yet."}</p>}
      />

      {filtered.length > limit && (
        <button onClick={() => setLimit((n) => n + PAGE)} className="h-11 w-full rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground">
          Show more ({filtered.length - limit} left)
        </button>
      )}

      {recapOf && (
        <Suspense fallback={null}>
          <RecapSheet gameId={recapOf} onClose={() => setRecapOf(null)} games={games} subject={subject} rlName={rlName} />
        </Suspense>
      )}
    </div>
  );
}
