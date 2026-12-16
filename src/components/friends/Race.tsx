import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import LeaderboardView from "@/components/leaderboard/LeaderboardView";
import { Face } from "@/components/profile/PlaysWith";
import { Segments } from "@/components/ui/segments";
import { personName, type Person } from "@/hooks/useFriends";
import { signed } from "@/lib/sessionRecap";
import { loadRace, raceOrder, raceStart, type RaceLine, type RaceMetric } from "@/lib/race";
import { cn } from "@/lib/utils";

const METRICS: Array<{ v: RaceMetric; label: string }> = [{ v: "mmr", label: "MMR gained" }, { v: "wins", label: "Wins" }, { v: "games", label: "Games" }];

/** This week among friends, or the board for everyone. */
export default function Race({ me, friends, onInvite }: { me: Person; friends: Person[]; onInvite: () => void }) {
  const [scope, setScope] = useState<"friends" | "everyone">(friends.length ? "friends" : "everyone");
  return (
    <div className="space-y-4">
      <Segments<"friends" | "everyone"> label="Who" value={scope} onChange={setScope} options={[{ v: "friends", label: "Friends" }, { v: "everyone", label: "Everyone" }]} />
      {scope === "everyone" ? <LeaderboardView /> : friends.length ? <Week me={me} friends={friends} /> : (
        <p className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          Add a friend to race them each week. <button type="button" onClick={onInvite} className="font-medium text-primary">Send an invite link</button>
        </p>
      )}
    </div>
  );
}

function Week({ me, friends }: { me: Person; friends: Person[] }) {
  const [by, setBy] = useState<RaceMetric>("mmr");
  const [lines, setLines] = useState<RaceLine[] | "failed" | null>(null);
  const people = useMemo(() => new Map([me, ...friends].map((p) => [p.user_id, p])), [me, friends]);
  useEffect(() => {
    let gone = false;
    loadRace([...people.keys()]).then((l) => { if (!gone) setLines(l); }, () => { if (!gone) setLines("failed"); });
    return () => { gone = true; };
  }, [people]);

  if (lines === "failed") return <p className="py-8 text-center text-sm text-muted-foreground">Couldn't load this week. Pull down to try again.</p>;
  if (!lines) return <div className="h-40 animate-pulse rounded-xl bg-card" />;
  const daysLeft = Math.max(1, Math.ceil((raceStart().getTime() + 7 * 864e5 - Date.now()) / 864e5));
  const most = Math.max(1, ...lines.map((l) => Math.abs(l[by] ?? 0)));
  const ordered = raceOrder(lines, by);
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-semibold">This week</h2>
        <span className="text-xs text-muted-foreground">{daysLeft === 1 ? "Last day" : `${daysLeft} days left`}</span>
      </div>
      <div className="flex gap-2">
        {METRICS.map((m) => (
          <button key={m.v} type="button" aria-pressed={by === m.v} onClick={() => setBy(m.v)}
            className={cn("h-9 rounded-full border px-3.5 text-xs font-medium", by === m.v ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground")}>{m.label}</button>
        ))}
      </div>
      <ol className="overflow-hidden rounded-xl border border-border bg-card">
        {ordered.map((l, i) => {
          const p = people.get(l.userId)!;
          const mine = l.userId === me.user_id;
          const value = l[by];
          const none = l.games === 0 || value == null;
          return (
            <li key={l.userId} className={cn(i > 0 && "border-t border-border")}>
              <Link to={mine ? "/profile" : `/with/${l.userId}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-secondary">
                <span className="w-4 font-mono text-sm text-muted-foreground">{none ? "–" : i + 1}</span>
                <Face name={personName(p)} url={p.avatar_url} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn("truncate text-sm font-semibold", mine && "text-primary")}>{mine ? "You" : personName(p)}</span>
                    {none ? <span className="shrink-0 text-xs text-muted-foreground">{l.games ? "No MMR recorded" : "No games yet"}</span>
                      : <span className={cn("shrink-0 font-mono text-lg font-semibold", by === "mmr" && (value > 0 ? "text-win" : value < 0 ? "text-loss" : ""))}>{by === "mmr" ? signed(value) : value}</span>}
                  </span>
                  <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-border">
                    {!none && <span className="block h-full rounded-full" style={{ width: `${(Math.abs(value) / most) * 100}%`, background: by === "mmr" && value < 0 ? "hsl(var(--loss))" : mine ? "hsl(var(--primary))" : "hsl(var(--tier-platinum))" }} />}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground">Starts over every Monday. Counts games logged in the app.</p>
    </section>
  );
}
