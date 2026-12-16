import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, Trophy } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { isStandardGame } from "@/lib/gameModes";
import { buildTarget, type PlayerMatchTarget } from "@/lib/playerMatch";
import { toRows, type EGame } from "@/lib/statsEngine";
import { fetchUserGames } from "@/lib/fetchGames";
import type { GGame } from "@/lib/gameView";
import { startOfToday } from "@/lib/session";
import { inSeason, seasonAt, useSeasons } from "@/lib/seasons";
import MeView from "@/components/stats/MeView";
import SquadView, { type SquadFriend } from "@/components/stats/SquadView";
import RecordsView from "@/components/stats/RecordsView";

type Tab = "me" | "squad" | "records";
/** "season" is the current one; "s24" is a past one. */
type Range = "today" | "season" | "30d" | "7d" | "all" | `s${number}`;
type Playlist = "all" | "1v1" | "2v2" | "3v3" | "other" | "any";

type GameRow = EGame & { game_type: string; tournament_type: string | null };
type FriendProfile = { user_id: string; username: string; rl_account_name: string | null };

const TABS: Array<{ v: Tab; label: string }> = [
  { v: "me", label: "Me" },
  { v: "squad", label: "Squad" },
  { v: "records", label: "Records" },
];
const PLAYLISTS: Array<{ v: Playlist; label: string }> = [
  { v: "all", label: "All ranked" },
  { v: "1v1", label: "1v1" },
  { v: "2v2", label: "2v2" },
  { v: "3v3", label: "3v3" },
  { v: "other", label: "Other modes" },
  { v: "any", label: "Every mode" },
];

const inPlaylist = (g: GameRow, playlist: Playlist): boolean => {
  if (playlist === "any") return true;
  const std = isStandardGame(g);
  return playlist === "all" ? std : playlist === "other" ? !std : std && g.game_mode === playlist;
};

const Stats = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [games, setGames] = useState<GameRow[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [rlName, setRlName] = useState<string | null>(null);
  const { seasons, current: season } = useSeasons();
  // null = not chosen yet: "season" once it has enough games, otherwise all time
  // (a season that started this week would leave every chart empty).
  const [pickedRange, setRange] = useState<Range | null>(null);
  const [playlist, setPlaylist] = useState<Playlist>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Teammates hidden from Squad live in the auth user's metadata so the choice
  // follows the account across devices without a schema change.
  const [hiddenTeammates, setHiddenTeammates] = useState<string[] | null>(null);
  const hidden = hiddenTeammates ?? ((user?.user_metadata?.hidden_teammates as string[] | undefined) ?? []);
  const saveHidden = async (ids: string[]) => {
    const before = hidden;
    setHiddenTeammates(ids);
    const { error } = await supabase.auth.updateUser({ data: { hidden_teammates: ids } });
    if (error) {
      setHiddenTeammates(before);
      toast({ title: "Couldn't save that change", description: error.message, variant: "destructive" });
    }
  };

  const tab = (searchParams.get("tab") as Tab) || (searchParams.get("friend") ? "squad" : "me");
  const squad = useMemo(() => (searchParams.get("friend") ?? "").split(",").filter(Boolean).slice(0, 2), [searchParams]);
  const setParams = (next: { tab?: Tab; friend?: string[] }) => {
    const p = new URLSearchParams(searchParams);
    if (next.tab) p.set("tab", next.tab);
    if (next.friend) {
      if (next.friend.length) p.set("friend", next.friend.join(","));
      else p.delete("friend");
    }
    setSearchParams(p, { replace: true });
  };

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      setLoading(true);
      try {
        const [profileRes, friendsRes, loaded] = await Promise.all([
          supabase.from("profiles").select("rl_account_name").eq("user_id", user.id).single(),
          supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted").or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`),
          fetchUserGames<GameRow & GGame>(user.id, 2000),
        ]);
        if (profileRes.error) throw profileRes.error;

        const friendIds = (friendsRes.data ?? []).map((r) => (r.sender_id === user.id ? r.receiver_id : r.sender_id)).filter(Boolean);
        const fp = friendIds.length
          ? (await supabase.from("profiles").select("user_id, username, rl_account_name").in("user_id", friendIds)).data ?? []
          : [];
        setRlName(profileRes.data?.rl_account_name ?? null);
        setFriends(fp);
        setGames(loaded.reverse()); // stats engine wants oldest first
      } catch (err) {
        toast({ title: "Couldn't load stats", description: (err as Error).message, variant: "destructive" });
      } finally {
        setLoading(false);
      }
    })();
  }, [user, toast]);

  const me = useMemo(() => buildTarget(user?.id, [rlName]), [user?.id, rlName]);
  const squadFriends: SquadFriend[] = useMemo(
    () => friends.map((f) => ({
      id: f.user_id,
      label: f.rl_account_name?.trim() || f.username,
      target: buildTarget(f.user_id, [f.rl_account_name, f.username]),
    })),
    [friends]
  );

  const playlistGames = useMemo(() => games.filter((g) => inPlaylist(g, playlist)), [games, playlist]);
  const allRows = useMemo(() => toRows(playlistGames, me), [playlistGames, me]);
  const everyRows = useMemo(() => toRows(games, me), [games, me]);
  const seasonStart = season?.startsAt ?? 0;
  // Past seasons with games in them, newest first.
  const pastSeasons = useMemo(() => {
    const played = new Set(everyRows.map((r) => seasonAt(seasons, r.at)?.number));
    return seasons.filter((s) => s.number !== season?.number && played.has(s.number));
  }, [everyRows, seasons, season?.number]);
  const range: Range = pickedRange ?? (allRows.filter((r) => r.at >= seasonStart).length >= 15 ? "season" : "all");
  const pastSeason = pastSeasons.find((s) => `s${s.number}` === range);
  const inRange = useMemo(() => {
    if (pastSeason) return (at: number) => inSeason(pastSeason, at);
    const now = Date.now();
    const from = range === "today" ? startOfToday() : range === "7d" ? now - 7 * 864e5 : range === "30d" ? now - 30 * 864e5 : range === "season" ? seasonStart : 0;
    return (at: number) => at >= from;
  }, [range, seasonStart, pastSeason]);
  const rows = useMemo(() => allRows.filter((r) => inRange(r.at)), [allRows, inRange]);

  // A teammate's own games, for "their stats without you". Only fetched when
  // that view is opened, once per person, and filtered like the user's.
  const teammateGames = useRef(new Map<string, Promise<GameRow[]>>());
  const loadTeammate = useCallback(async (target: PlayerMatchTarget) => {
    const id = target.userId;
    if (!id) return [];
    const cache = teammateGames.current;
    if (!cache.has(id)) cache.set(id, fetchUserGames<GameRow & GGame>(id, 300));
    try {
      const theirs = await cache.get(id)!;
      return toRows(theirs.filter((g) => inPlaylist(g, playlist)), target).filter((r) => inRange(r.at));
    } catch (err) {
      cache.delete(id);
      throw err;
    }
  }, [playlist, inRange]);

  // Legacy deep links into the old Stats > Tournaments tab.
  if (searchParams.get("view") === "tournaments") {
    const focus = searchParams.get("focus");
    return <Navigate to={focus ? `/tournaments?focus=${focus}` : "/tournaments"} replace />;
  }
  if (authLoading || loading) return <PageSkeleton />;
  if (!user) return null;

  const today = range === "today";
  const wins = rows.filter((r) => r.win).length;
  const rangeLabel = today ? "Today" : pastSeason ? pastSeason.name : range === "season" ? (season?.name ?? "Season") : range === "all" ? "All time" : range.toUpperCase();
  const playlistLabel = PLAYLISTS.find((p) => p.v === playlist)!.label;

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Stats</h1>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setFiltersOpen(true)}
            className="flex h-9 items-center gap-1 rounded-full border border-border px-3 text-xs text-muted-foreground hover:text-foreground"
            aria-label={`Filters: ${rangeLabel}, ${playlistLabel}`}
          >
            {rangeLabel} · {playlistLabel} <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          </button>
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
            onClick={() => setParams({ tab: v })}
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
          friends={squadFriends}
          selected={squad}
          onSelect={(ids) => setParams({ friend: ids })}
          onShowAll={range === "all" && playlist === "any" ? undefined : () => { setRange("all"); setPlaylist("any"); }}
          hidden={hidden}
          onHiddenChange={saveHidden}
          games={{
            subject: me,
            rlName,
            loadTeammate,
            onGameChange: (g) => setGames((prev) => prev.map((x) => (x.id === g.id ? (g as unknown as GameRow) : x))),
            onGameRemoved: (id) => setGames((prev) => prev.filter((x) => x.id !== id)),
          }}
        />
      )}
      {tab === "records" && <RecordsView rows={rows} title={today ? "Best of today" : undefined} />}

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom">
          <SheetHeader><SheetTitle>Filter stats</SheetTitle></SheetHeader>
          <div className="mt-4 space-y-5 pb-2">
            <FilterGroup label="Time range" value={range} onChange={(v) => setRange(v as Range)} options={[
              { v: "today", label: "Today" },
              { v: "season", label: season?.name ?? "Season" },
              { v: "30d", label: "30 days" },
              { v: "7d", label: "7 days" },
              { v: "all", label: "All time" },
              ...pastSeasons.map((s) => ({ v: `s${s.number}`, label: s.name })),
            ]} />
            <FilterGroup label="Playlist" value={playlist} onChange={(v) => setPlaylist(v as Playlist)} options={PLAYLISTS} />
            <button onClick={() => setFiltersOpen(false)} className="h-12 w-full rounded-lg bg-primary text-sm font-medium text-primary-foreground">
              Show {rows.length} {rows.length === 1 ? "game" : "games"}
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

function FilterGroup({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: Array<{ v: string; label: string }>;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.v}
            onClick={() => onChange(o.v)}
            aria-pressed={value === o.v}
            className={cn(
              "h-10 rounded-full border px-4 text-sm transition-colors",
              value === o.v ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default Stats;
