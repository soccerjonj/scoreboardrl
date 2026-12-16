import { useEffect } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Trophy } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useHiddenTeammates } from "@/hooks/useHiddenTeammates";
import { useMyStats } from "@/hooks/useMyStats";
import { parseTogether, togetherPath } from "@/lib/together";
import PageSkeleton from "@/components/layout/PageSkeleton";
import MeView from "@/components/stats/MeView";
import SquadView from "@/components/stats/SquadView";
import RecordsView from "@/components/stats/RecordsView";
import { useStatsFilter } from "@/components/stats/useStatsFilter";

type Tab = "me" | "squad" | "records";
const TABS: Array<{ v: Tab; label: string }> = [
  { v: "me", label: "Me" },
  { v: "squad", label: "Squad" },
  { v: "records", label: "Records" },
];

const Stats = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { loading, games, friends, me } = useMyStats();
  const { rows, allRows, everyRows, range, pastSeason, rangeLabel, playlistLabel, button, sheet, showAll } = useStatsFilter(games, me);
  const { hidden, saveHidden } = useHiddenTeammates();

  const tab = (searchParams.get("tab") as Tab) || "me";
  const setTab = (next: Tab) => setSearchParams(next === "me" ? {} : { tab: next }, { replace: true });

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  // Old links: a teammate's stats used to be inside this page, and so did tournaments.
  const friend = parseTogether(searchParams.get("friend") ?? undefined);
  if (friend.length) return <Navigate to={togetherPath(friend)} replace />;
  if (searchParams.get("view") === "tournaments") {
    const focus = searchParams.get("focus");
    return <Navigate to={focus ? `/tournaments?focus=${focus}` : "/tournaments"} replace />;
  }
  if (authLoading || loading) return <PageSkeleton />;
  if (!user) return null;

  const today = range === "today";
  const wins = rows.filter((r) => r.win).length;

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Stats</h1>
        <div className="flex items-center gap-1">
          {button}
          <Link to="/tournaments" className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground" aria-label="Tournament history">
            <Trophy className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-3 rounded-lg border border-border bg-secondary p-1" role="tablist">
        {TABS.map(({ v, label }) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={cn(
              "h-9 rounded-md text-sm font-medium transition-colors",
              tab === v ? "border border-border bg-card text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <p className="text-2xs text-muted-foreground">
        <span className="font-mono text-foreground">{rows.length}</span> {rows.length === 1 ? "game" : "games"}{rows.length > 0 && <> · <span className="font-mono text-foreground">{wins}–{rows.length - wins}</span></>} · {rangeLabel} · {playlistLabel}
      </p>

      {tab === "me" && <MeView rows={rows} allRows={pastSeason ? [] : allRows} compareDays={range === "7d" ? 7 : 30} everyRows={everyRows} today={today} />}
      {tab === "squad" && (
        <SquadView
          rows={rows}
          everyRows={everyRows}
          friends={friends}
          onPick={(id) => navigate(togetherPath([id]))}
          onShowAll={showAll}
          hidden={hidden}
          onHiddenChange={saveHidden}
        />
      )}
      {tab === "records" && <RecordsView rows={rows} title={today ? "Best of today" : undefined} />}
      {sheet()}
    </div>
  );
};

export default Stats;
