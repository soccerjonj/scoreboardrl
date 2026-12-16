import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { StatsGame } from "@/hooks/useMyStats";
import { isStandardGame } from "@/lib/gameModes";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import { headlineRange, inSeason, seasonAt, useSeasons } from "@/lib/seasons";
import { startOfToday } from "@/lib/session";
import { toRows } from "@/lib/statsEngine";
import { cn } from "@/lib/utils";

/** "season" is the current one; "s24" is a past one. */
export type Range = "today" | "season" | "30d" | "7d" | "all" | `s${number}`;
type Playlist = "all" | "1v1" | "2v2" | "3v3" | "other" | "any";

const PLAYLISTS: Array<{ v: Playlist; label: string }> = [
  { v: "all", label: "All ranked" },
  { v: "1v1", label: "1v1" },
  { v: "2v2", label: "2v2" },
  { v: "3v3", label: "3v3" },
  { v: "other", label: "Other modes" },
  { v: "any", label: "Every mode" },
];

const inPlaylist = (g: StatsGame, playlist: Playlist): boolean => {
  if (playlist === "any") return true;
  const std = isStandardGame(g);
  return playlist === "all" ? std : playlist === "other" ? !std : std && g.game_mode === playlist;
};

/** The time range and playlist being looked at, and your games through them. */
export function useStatsFilter(games: StatsGame[], me: PlayerMatchTarget, start: Range | null = null) {
  const { seasons, current: season } = useSeasons();
  // null = not chosen yet: "season" once it has enough games, otherwise all time
  // (a season that started this week would leave every chart empty).
  const [pickedRange, setRange] = useState<Range | null>(start);
  const [playlist, setPlaylist] = useState<Playlist>("all");
  const [open, setOpen] = useState(false);

  const allRows = useMemo(() => toRows(games.filter((g) => inPlaylist(g, playlist)), me), [games, playlist, me]);
  const everyRows = useMemo(() => toRows(games, me), [games, me]);
  const seasonStart = season?.startsAt ?? 0;
  // Past seasons with games in them, newest first.
  const pastSeasons = useMemo(() => {
    const played = new Set(everyRows.map((r) => seasonAt(seasons, r.at)?.number));
    return seasons.filter((s) => s.number !== season?.number && played.has(s.number));
  }, [everyRows, seasons, season?.number]);
  const range: Range = pickedRange ?? headlineRange(allRows.map((r) => r.at), season);
  const pastSeason = pastSeasons.find((s) => `s${s.number}` === range);
  const inRange = useMemo(() => {
    if (pastSeason) return (at: number) => inSeason(pastSeason, at);
    const now = Date.now();
    const from = range === "today" ? startOfToday() : range === "7d" ? now - 7 * 864e5 : range === "30d" ? now - 30 * 864e5 : range === "season" ? seasonStart : 0;
    return (at: number) => at >= from;
  }, [range, seasonStart, pastSeason]);
  const rows = useMemo(() => allRows.filter((r) => inRange(r.at)), [allRows, inRange]);
  /** Somebody else's games through the same filters. */
  const apply = useMemo(() => (theirs: StatsGame[], who: PlayerMatchTarget) => toRows(theirs.filter((g) => inPlaylist(g, playlist)), who).filter((r) => inRange(r.at)), [playlist, inRange]);

  const rangeLabel = range === "today" ? "Today" : pastSeason ? pastSeason.name : range === "season" ? (season?.name ?? "Season") : range === "all" ? "All time" : range.toUpperCase();
  const playlistLabel = PLAYLISTS.find((p) => p.v === playlist)!.label;

  const button = (
    <button
      onClick={() => setOpen(true)}
      className="flex h-9 items-center gap-1 rounded-full border border-border px-3 text-xs text-muted-foreground hover:text-foreground"
      aria-label={`Filters: ${rangeLabel}, ${playlistLabel}`}
    >
      {rangeLabel} · {playlistLabel} <ChevronDown className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
  /** `count` is how many games the page is showing. */
  const sheet = (count = rows.length) => (
    <Sheet open={open} onOpenChange={setOpen}>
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
          <button onClick={() => setOpen(false)} className="h-12 w-full rounded-lg bg-primary text-sm font-medium text-primary-foreground">
            Show {count} {count === 1 ? "game" : "games"}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
  const showAll = range === "all" && playlist === "any" ? undefined : () => { setRange("all"); setPlaylist("any"); };
  return { rows, allRows, everyRows, range, pastSeason, rangeLabel, playlistLabel, apply, button, sheet, showAll };
}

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
