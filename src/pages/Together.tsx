import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ChevronLeft, Plus, X } from "lucide-react";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { Face } from "@/components/profile/PlaysWith";
import SquadDetail from "@/components/stats/SquadDetail";
import { MEMBER_COLORS, MEMBER_TEXT, WinRate, pct } from "@/components/stats/parts";
import { useStatsFilter } from "@/components/stats/useStatsFilter";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { useMyStats, type StatsGame } from "@/hooks/useMyStats";
import { supabase } from "@/integrations/supabase/client";
import { withWithout } from "@/lib/compare";
import { fetchUserGames } from "@/lib/fetchGames";
import type { GGame } from "@/lib/gameView";
import { buildTarget, type PlayerMatchTarget } from "@/lib/playerMatch";
import { memberLine, squadRows, teammates, type Row, type SquadMember } from "@/lib/statsEngine";
import { MAX_TOGETHER, parseTogether, togetherPath, togetherRecord } from "@/lib/together";
import { cn } from "@/lib/utils";

const BARS = 40;

/** You and one teammate, or a whole squad: your record, who does what, and every game together. */
const Together = () => {
  const { ids: param } = useParams<{ ids: string }>();
  const ids = useMemo(() => parseTogether(param), [param]);
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { loading, games, friends, me, name, avatarUrl, onGameChange, onGameRemoved } = useMyStats();
  const { rows, everyRows, rangeLabel, playlistLabel, range, apply, button, sheet, showAll } = useStatsFilter(games, me, "all");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  // Faces and names for people here who aren't friends (or haven't played with you yet).
  const [others, setOthers] = useState<Array<{ user_id: string; username: string; rl_account_name: string | null; avatar_url: string | null }>>([]);
  useEffect(() => {
    const accounts = ids.filter((id) => !id.startsWith("name:"));
    if (!accounts.length) return;
    let gone = false;
    void supabase.from("profiles").select("user_id, username, rl_account_name, avatar_url").in("user_id", accounts)
      .then(({ data }) => { if (!gone) setOthers(data ?? []); });
    return () => { gone = true; };
  }, [ids]);

  const everyone = useMemo(() => teammates(everyRows, friends, 1), [everyRows, friends]);
  const members = useMemo(() => ids.map((id) => {
    const profile = others.find((p) => p.user_id === id);
    const known = everyone.find((t) => t.id === id) ?? friends.find((f) => f.id === id);
    const label = known?.label ?? profile?.rl_account_name?.trim() ?? profile?.username ?? (id.startsWith("name:") ? id.slice(5) : "Player");
    const target = known?.target ?? (id.startsWith("name:") ? buildTarget(undefined, [id.slice(5)]) : buildTarget(id, [profile?.rl_account_name]));
    return { id, label, target, avatarUrl: profile?.avatar_url ?? null };
  }), [ids, others, everyone, friends]);

  // A teammate's own games, for "their stats without you". Fetched once per person, when asked for.
  const teammateGames = useRef(new Map<string, Promise<StatsGame[]>>());
  const loadTeammate = useCallback(async (target: PlayerMatchTarget) => {
    const id = target.userId;
    if (!id) return [];
    const cache = teammateGames.current;
    if (!cache.has(id)) cache.set(id, fetchUserGames<StatsGame & GGame>(id, 300));
    try {
      return apply(await cache.get(id)!, target);
    } catch (err) {
      cache.delete(id);
      throw err;
    }
  }, [apply]);
  const context = useMemo(() => ({ subject: me, rlName: name, loadTeammate, onGameChange, onGameRemoved }), [me, name, loadTeammate, onGameChange, onGameRemoved]);

  const squad: SquadMember[] = useMemo(() => members.map((m) => ({ key: m.id, target: m.target })), [members]);
  const shared = useMemo(() => squadRows(rows, squad), [rows, squad]);
  const allShared = useMemo(() => squadRows(everyRows, squad).length, [everyRows, squad]);
  const record = useMemo(() => togetherRecord(rows, members.map((m) => m.target)), [rows, members]);
  const lift = useMemo(() => withWithout(rows, members.map((m) => m.target)), [rows, members]);
  // People you've all been on a team with, to look at as a squad.
  const more = useMemo(() => (ids.length >= MAX_TOGETHER ? [] : everyone.filter((t) => !ids.includes(t.id))
    .map((t) => ({ ...t, shared: squadRows(everyRows, [...squad, { key: t.id, target: t.target }]).length }))
    .filter((t) => t.shared > 0 && (t.isFriend || t.shared > 2)).sort((a, b) => b.shared - a.shared)), [everyone, everyRows, squad, ids]);

  if (authLoading || loading) return <PageSkeleton />;
  if (!user || !ids.length) return null;

  const solo = members.length === 1 ? members[0] : null;
  const label = `You and ${members.map((m) => m.label).join(", ").replace(/, ([^,]*)$/, " and $1")}`;
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/friends"));

  return (
    <div className="pb-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button type="button" onClick={back} className="-ml-1.5 flex h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft aria-hidden className="h-5 w-5" /> Back
        </button>
        {button}
      </div>

      <div className="grid gap-6 md:grid-cols-[minmax(0,400px)_minmax(0,1fr)] md:gap-8">
        <div className="space-y-3 md:sticky md:top-20 md:self-start">
          <section aria-label={label} className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex shrink-0">
                  {[{ id: "me", label: name ?? "You", avatarUrl }, ...members].map((p, i) => (
                    <span key={p.id} className={cn("rounded-full border-2 p-0.5", i > 0 && "-ml-3 bg-card")} style={{ borderColor: MEMBER_COLORS[i] }}>
                      <Face name={p.label} url={p.avatarUrl} className={members.length > 1 ? "h-10 w-10" : "h-14 w-14"} />
                    </span>
                  ))}
                </div>
                <h1 className="min-w-0 text-lg font-semibold leading-tight [overflow-wrap:anywhere]">
                  <span className={MEMBER_TEXT[0]}>You</span>
                  {members.map((m, i) => <span key={m.id}><span className="text-muted-foreground"> + </span><span className={MEMBER_TEXT[i + 1]}>{m.label}</span></span>)}
                </h1>
              </div>

              <p className="mt-4 flex items-baseline justify-between gap-3">
                <span className="font-mono text-[52px] font-semibold leading-none tracking-[-0.04em]">{record.wins}–{record.games - record.wins}</span>
                {record.games > 0 && <WinRate wins={record.wins} games={record.games} className="text-2xl font-semibold" />}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {record.games} {record.games === 1 ? "game" : "games"} on the same team · {rangeLabel}{playlistLabel !== "All ranked" && ` · ${playlistLabel}`}
              </p>
              {record.games < allShared && showAll && (
                <button type="button" onClick={showAll} className="mt-1 text-left text-sm text-primary">Show all {allShared}, every mode</button>
              )}
            </div>

            {shared.length > 0 && <Bars rows={shared.slice(-BARS)} squad={squad} more={shared.length > BARS} />}

            {record.games > 0 && (
              <dl className="grid grid-cols-3 divide-x divide-border border-t border-border text-center">
                {[
                  { label: "MMR together", value: record.mmr == null ? "–" : `${record.mmr > 0 ? "+" : record.mmr < 0 ? "−" : ""}${Math.abs(record.mmr)}`, tone: !record.mmr ? "" : record.mmr > 0 ? "text-win" : "text-loss" },
                  { label: solo ? "Win rate apart" : "Without them", value: lift ? pct(lift.rows.find((r) => r.id === "win")!.apart) : "–", tone: "" },
                  { label: "Last played", value: format(record.last, "MMM d"), tone: "" },
                ].map((f) => (
                  <div key={f.label} className="flex flex-col-reverse px-1 py-2.5">
                    <dt className="text-xs text-muted-foreground">{f.label}</dt>
                    <dd className={cn("font-mono text-[19px] font-semibold leading-snug", f.tone)}>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          <div className="flex flex-wrap gap-2">
            {solo && !solo.id.startsWith("name:") && (
              <Link to={`/profile/${solo.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-10 flex-1")}>Their profile</Link>
            )}
            {members.length > 1 && members.map((m) => (
              <Button key={m.id} variant="outline" size="sm" className="h-10" onClick={() => navigate(togetherPath(ids.filter((x) => x !== m.id)), { replace: true })} aria-label={`Take out ${m.label}`}>
                {m.label} <X className="h-3.5 w-3.5" />
              </Button>
            ))}
            {more.length > 0 && (
              <Button variant="outline" size="sm" className="h-10 flex-1" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add a teammate</Button>
            )}
          </div>
        </div>

        <div className="min-w-0">
          {record.games === 0 && allShared === 0 ? (
            <div className="rounded-xl border border-border bg-card px-4 py-8 text-center">
              <p className="font-semibold">No games together yet</p>
              <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">Log a game you played on the same team and your record starts here.</p>
              <Link to="/log-game" className={cn(buttonVariants({ size: "lg" }), "mt-4")}>Log a game</Link>
            </div>
          ) : (
            <SquadDetail key={`${range}-${param}`} rows={rows} members={members} everyRows={everyRows} games={context} />
          )}
        </div>
      </div>

      {sheet(record.games)}
      <Sheet open={adding} onOpenChange={setAdding}>
        <SheetContent side="bottom" className="mx-auto max-w-lg">
          <SheetTitle>Add a teammate</SheetTitle>
          <SheetDescription>See how you all play as a squad.</SheetDescription>
          <div className="mt-3 divide-y divide-border">
            {more.map((t) => (
              <button key={t.id} type="button" onClick={() => { setAdding(false); navigate(togetherPath([...ids, t.id]), { replace: true }); }} className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-sm">
                <span className="truncate font-medium">{t.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{t.shared} {t.shared === 1 ? "game" : "games"}, all of you</span>
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

/** One bar per game: how many points you each put in. Losses are faded. */
function Bars({ rows, squad, more }: { rows: Row[]; squad: SquadMember[]; more: boolean }) {
  const points = rows.map((r) => [r.me.score, ...squad.map((m) => memberLine(r, m)?.score ?? 0)]);
  const totals = points.map((p) => p.reduce((a, b) => a + b, 0));
  const most = Math.max(1, ...totals);
  return (
    <div className="px-4 pb-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{more ? `Last ${BARS} games, points each` : "Every game, points each"}</span>
        <span>Faded = loss</span>
      </div>
      <div role="img" aria-label={`${rows.filter((r) => r.win).length} wins in the last ${rows.length} games`} className={cn("mt-2 flex h-[72px] items-end", rows.length > 30 ? "gap-0.5" : "gap-[3px]")}>
        {rows.map((r, i) => (
          <span key={r.game.id} className={cn("flex min-w-0 max-w-6 flex-1 flex-col-reverse gap-px overflow-hidden rounded-[2px]", !r.win && "opacity-30")} style={{ height: `${Math.max(8, (totals[i] / most) * 100)}%` }}>
            {points[i].map((p, k) => <span key={k} style={{ flexGrow: p, background: MEMBER_COLORS[k] }} />)}
          </span>
        ))}
      </div>
    </div>
  );
}

export default Together;
