import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { differenceInCalendarDays, format } from "date-fns";
import { ChevronRight, MoreHorizontal, UserPlus } from "lucide-react";
import FindPlayers, { useInvite } from "@/components/friends/FindPlayers";
import FriendButton from "@/components/friends/FriendButton";
import Race from "@/components/friends/Race";
import SquadTab from "@/components/friends/SquadTab";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { Face } from "@/components/profile/PlaysWith";
import { SplitBar, WinRate } from "@/components/stats/parts";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Segments } from "@/components/ui/segments";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { handleOf, personName, useFriends } from "@/hooks/useFriends";
import { useHiddenTeammates } from "@/hooks/useHiddenTeammates";
import { useMyStats } from "@/hooks/useMyStats";
import { useNotifications } from "@/hooks/useNotifications";
import { cardRows } from "@/lib/playerCard";
import { buildTarget } from "@/lib/playerMatch";
import { getRankIcon } from "@/lib/rankIcons";
import { rankName } from "@/lib/rankNames";
import { teammates, toRows } from "@/lib/statsEngine";
import { togetherPath, togetherRecord } from "@/lib/together";

type Tab = "friends" | "squad" | "leaderboard";
const TABS: Array<{ v: Tab; label: string }> = [{ v: "friends", label: "Duos" }, { v: "squad", label: "Squads" }, { v: "leaderboard", label: "Race" }];

const lastPlayed = (at: number) => {
  const days = differenceInCalendarDays(Date.now(), at);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : format(at, "MMM d");
};

const Friends = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.v === params.get("tab"))?.v ?? "friends";
  const f = useFriends();
  const stats = useMyStats();
  const { hidden } = useHiddenTeammates();
  const { notifications } = useNotifications();
  const invite = useInvite();
  const [finding, setFinding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  // The same games every other record counts: ranked and Soccar tournaments.
  const rows = useMemo(() => cardRows(toRows(stats.games, stats.me)), [stats.games, stats.me]);
  const list = useMemo(() => {
    const mates = f.friends.map((id) => {
      const p = f.people.get(id);
      return { id, label: personName(p), avatarUrl: p?.avatar_url ?? null, target: buildTarget(id, [p?.rl_account_name, p?.username]) };
    });
    const everyone = teammates(rows, mates);
    const line = (id: string, label: string, target: (typeof everyone)[number]["target"], avatarUrl: string | null) =>
      ({ id, label, avatarUrl, ...togetherRecord(rows, [target]) });
    const friends = mates.map((x) => line(x.id, x.label, everyone.find((t) => t.id === x.id)?.target ?? x.target, x.avatarUrl))
      .sort((a, b) => b.games - a.games || a.label.localeCompare(b.label));
    const regulars = everyone.filter((t) => !t.isFriend && !hidden.includes(t.id)).slice(0, 6).map((t) => line(t.id, t.label, t.target, null));
    return { friends, regulars };
  }, [rows, f.friends, f.people, hidden]);

  if (authLoading || f.loading || stats.loading) return <PageSkeleton />;
  if (!user) return null;

  const toConfirm = notifications.filter((n) => !n.read && n.type === "game_shared" && (n.payload as { requires_approval?: boolean } | null)?.requires_approval).length;
  const me = { user_id: user.id, username: "", rl_account_name: stats.name, avatar_url: stats.avatarUrl };
  const friendPeople = f.friends.map((id) => f.people.get(id)).filter((p) => !!p);

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Friends</h1>
        <button type="button" onClick={() => setFinding(true)} className="flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium hover:bg-secondary">
          <UserPlus aria-hidden className="h-4 w-4" /> Add
        </button>
      </div>
      <Segments label="Friends" value={tab} onChange={(t) => setParams(t === "friends" ? {} : { tab: t }, { replace: true })} options={TABS} />

      {tab === "leaderboard" && <Race me={me} friends={friendPeople} onInvite={() => void invite()} />}
      {tab === "squad" && <SquadTab rows={rows} friends={friendPeople.map((p) => ({ userId: p.user_id, rlName: personName(p), avatarUrl: p.avatar_url }))} />}

      {tab === "friends" && (
        <div className="space-y-5">
          {toConfirm > 0 && (
            <Link to="/notifications" className="flex items-center justify-between rounded-xl border border-primary/40 bg-card px-4 py-3 text-sm">
              <span>{toConfirm === 1 ? "You were tagged in a game" : `You were tagged in ${toConfirm} games`}</span>
              <span className="flex items-center font-medium text-primary">Confirm <ChevronRight aria-hidden className="h-4 w-4" /></span>
            </Link>
          )}

          {f.incoming.map((id) => {
            const p = f.people.get(id);
            return (
              <div key={id} className="space-y-3 rounded-xl border border-gold/40 bg-card p-4">
                <Link to={`/profile/${id}`} className="flex items-center gap-3">
                  <Face name={personName(p)} url={p?.avatar_url ?? null} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{personName(p)}</span>
                    <span className="block text-xs text-muted-foreground">Wants to be friends</span>
                  </span>
                </Link>
                <FriendButton id={id} friends={f} wide />
              </div>
            );
          })}

          {list.friends.length === 0 ? (
            <div className="space-y-4 rounded-xl border border-border bg-card p-4">
              <div>
                <p className="font-semibold">Bring your teammates</p>
                <p className="mt-1 text-sm text-muted-foreground">Once you're friends, one photo logs the game for both of you, and your record together builds itself.</p>
              </div>
              <FindPlayers friends={f} />
            </div>
          ) : (
            <div className="space-y-2">
              {list.friends.map((d) => {
                const rank = f.ranks.get(d.id);
                return (
                  <div key={d.id} className="relative rounded-xl border border-border bg-card">
                    <Link to={togetherPath([d.id])} className="block rounded-xl p-3.5 hover:bg-secondary">
                      <span className="flex items-center gap-3 pr-8">
                        <Face name={d.label} url={d.avatarUrl} className="h-12 w-12" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-semibold">{d.label}</span>
                            {rank && <img src={getRankIcon(rank)} alt={rankName(rank, null)} className="h-6 w-6 shrink-0 object-contain" />}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{d.games > 0 ? `${d.games} ${d.games === 1 ? "game" : "games"}, last ${lastPlayed(d.last)}` : handleOf(f.people.get(d.id)) ?? "Friend"}</span>
                        </span>
                        {d.games > 0 && (
                          <span className="shrink-0 text-right">
                            <span className="block font-mono text-2xl font-semibold leading-none">{d.wins}–{d.games - d.wins}</span>
                            <WinRate wins={d.wins} games={d.games} className="text-xs" />
                          </span>
                        )}
                      </span>
                      {d.games > 0 ? (
                        <span className="mt-3 block">
                          <SplitBar parts={[d.share, 1 - d.share]} />
                          <span className="mt-1.5 flex justify-between gap-3 text-xs text-muted-foreground">
                            <span className="shrink-0">You score <span className="font-mono text-primary">{Math.round(d.share * 100)}%</span></span>
                            <span className="truncate">{d.label} <span className="font-mono text-tier-platinum">{100 - Math.round(d.share * 100)}%</span></span>
                          </span>
                        </span>
                      ) : <span className="mt-2 block text-sm text-muted-foreground">No games together yet. The next one you log starts your record.</span>}
                    </Link>
                    <DropdownMenu>
                      <DropdownMenuTrigger aria-label={`Options for ${d.label}`} className="absolute right-1 top-3 flex h-12 w-9 items-center justify-center text-muted-foreground hover:text-foreground"><MoreHorizontal className="h-4 w-4" /></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => navigate(`/profile/${d.id}`)}>View profile</DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setRemoving(d.id)}>Remove friend</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                );
              })}
            </div>
          )}

          {list.regulars.length > 0 && (
            <section>
              <h2 className="text-base font-semibold">You also play with</h2>
              <p className="mb-2.5 text-xs text-muted-foreground">Regular teammates who aren't your friends here yet</p>
              <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {list.regulars.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 pr-3.5">
                    <Link to={togetherPath([r.id])} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3.5">
                      <Face name={r.label} url={null} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{r.label}</span>
                        <span className="block text-xs text-muted-foreground"><span className="font-mono">{r.wins}–{r.games - r.wins}</span> together</span>
                      </span>
                    </Link>
                    {r.id.startsWith("name:") ? <button type="button" onClick={() => void invite()} className="h-9 shrink-0 px-2 text-sm font-medium text-primary">Invite</button> : <FriendButton id={r.id} friends={f} />}
                  </div>
                ))}
              </div>
            </section>
          )}

          {f.outgoing.length > 0 && (
            <section>
              <h2 className="mb-2 text-base font-semibold">Waiting for an answer</h2>
              <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {f.outgoing.map((id) => (
                  <div key={id} className="flex items-center gap-3 px-3.5 py-2.5">
                    <Face name={personName(f.people.get(id))} url={f.people.get(id)?.avatar_url ?? null} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{personName(f.people.get(id))}</span>
                    <FriendButton id={id} friends={f} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <Sheet open={finding} onOpenChange={setFinding}>
        <SheetContent side="bottom" className="mx-auto max-w-lg">
          <SheetTitle>Add a friend</SheetTitle>
          <SheetDescription className="mb-3">Search by in-game name, or send them a link.</SheetDescription>
          <FindPlayers friends={f} />
        </SheetContent>
      </Sheet>

      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {personName(f.people.get(removing ?? ""))}?</AlertDialogTitle>
            <AlertDialogDescription>Your games together stay. They'll have to accept each game you tag them in from now on.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (removing) void f.remove(removing); }}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Friends;
