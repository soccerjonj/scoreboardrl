import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Face } from "@/components/profile/PlaysWith";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { getLeaderboardCached } from "@/lib/leaderboardCache";
import { useSeasons } from "@/lib/seasons";
import { cn } from "@/lib/utils";

type Window = "season" | "7d" | "28d" | "all";
type Stat = "games" | "wins" | "goals" | "assists" | "saves" | "score";
type Entry = { user_id: string; rl_name: string; avatar_url: string | null; stat_value: number; rank: number };

const STATS: Array<{ v: Stat; label: string }> = [
  { v: "wins", label: "Wins" }, { v: "goals", label: "Goals" }, { v: "assists", label: "Assists" },
  { v: "saves", label: "Saves" }, { v: "score", label: "Points" }, { v: "games", label: "Games" },
];

/** Totals for everybody using the app, from games logged with a photo. */
export default function LeaderboardView() {
  const { user } = useAuth();
  const { current: season } = useSeasons();
  const [window, setWindow] = useState<Window>("season");
  const [stat, setStat] = useState<Stat>("wins");
  const [entries, setEntries] = useState<Entry[] | "failed" | null>(null);

  useEffect(() => {
    if (!user) return;
    let gone = false;
    setEntries(null);
    getLeaderboardCached(window, stat).then((d) => { if (!gone) setEntries((d ?? []) as Entry[]); }, () => { if (!gone) setEntries("failed"); });
    return () => { gone = true; };
  }, [user, window, stat]);

  const list = Array.isArray(entries) ? entries : [];
  const most = Math.max(1, ...list.map((e) => e.stat_value));
  const mine = list.find((e) => e.user_id === user?.id);

  return (
    <section className="space-y-3">
      <div className="flex gap-2">
        <Select value={stat} onValueChange={(v) => setStat(v as Stat)}>
          <SelectTrigger aria-label="Stat" className="flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>{STATS.map((s) => <SelectItem key={s.v} value={s.v}>Most {s.label.toLowerCase()}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={window} onValueChange={(v) => setWindow(v as Window)}>
          <SelectTrigger aria-label="Time range" className="flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="season">{season?.name ?? "This season"}</SelectItem>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="28d">Last 28 days</SelectItem>
            <SelectItem value="all">All time</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {entries === null ? <div className="h-40 animate-pulse rounded-xl bg-card" />
        : entries === "failed" ? <p className="py-8 text-center text-sm text-muted-foreground">Couldn't load the board. Pull down to try again.</p>
        : !list.length ? <p className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">Nobody's on this board yet. Log a game with a photo to be first.</p>
        : (
          <ol className="overflow-hidden rounded-xl border border-border bg-card">
            {list.map((e, i) => {
              const me = e.user_id === user?.id;
              return (
                <li key={e.user_id} className={cn(i > 0 && "border-t border-border")}>
                  <Link to={me ? "/profile" : `/profile/${e.user_id}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-secondary">
                    <span className="w-5 font-mono text-sm text-muted-foreground">{e.rank}</span>
                    <Face name={e.rl_name || "?"} url={e.avatar_url} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cn("truncate text-sm font-semibold", me && "text-primary")}>{me ? "You" : e.rl_name || "Unknown"}</span>
                        <span className="shrink-0 font-mono text-lg font-semibold">{e.stat_value.toLocaleString()}</span>
                      </span>
                      <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-border">
                        <span className="block h-full rounded-full" style={{ width: `${(e.stat_value / most) * 100}%`, background: me ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))" }} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      {mine && mine.rank > 8 && <p className="text-center text-sm text-muted-foreground">You're <span className="font-mono text-foreground">#{mine.rank}</span> with <span className="font-mono text-foreground">{mine.stat_value.toLocaleString()}</span>.</p>}
      {Array.isArray(entries) && list.length > 0 && !mine && <p className="text-center text-xs text-muted-foreground">You're not on this board yet. Games logged with a photo count.</p>}
    </section>
  );
}
