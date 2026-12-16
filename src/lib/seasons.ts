import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Rocket League seasons. Which one is current, and which one a game belongs
 * to, comes from dates and never from a flag somebody has to remember to flip.
 *
 * The dates known at build time are here so the app is right even if the
 * `seasons` table is behind; rows in the table add to them and win over them.
 */
export type Season = { number: number; name: string; startsAt: number; endsAt: number | null };
export type SeasonRow = { number: number; name: string; starts_at: string; ends_at: string | null };

const KNOWN: SeasonRow[] = [
  { number: 22, name: "Season 22", starts_at: "2026-03-11T17:00:00Z", ends_at: "2026-06-10T17:00:00Z" },
  { number: 23, name: "Season 23", starts_at: "2026-06-10T17:00:00Z", ends_at: "2026-09-23T16:00:00Z" },
  { number: 24, name: "Season 24", starts_at: "2026-09-23T16:00:00Z", ends_at: "2026-12-14T17:00:00Z" },
  { number: 25, name: "Season 25", starts_at: "2026-12-14T17:00:00Z", ends_at: null },
];

/** Known seasons plus the table's, newest first. */
export function mergeSeasons(rows: SeasonRow[]): Season[] {
  const byNumber = new Map(KNOWN.map((s) => [s.number, s]));
  for (const r of rows) byNumber.set(r.number, { ...r, ends_at: r.ends_at ?? byNumber.get(r.number)?.ends_at ?? null });
  const sorted = [...byNumber.values()]
    .map((s) => ({ number: s.number, name: s.name, startsAt: Date.parse(s.starts_at), endsAt: s.ends_at ? Date.parse(s.ends_at) : null }))
    .sort((a, b) => b.startsAt - a.startsAt);
  // A season is over the moment the next one starts, whatever its own end says.
  return sorted.map((s, i) => (i === 0 ? s : { ...s, endsAt: sorted[i - 1].startsAt }));
}

/** The season running at a moment; null before the first one we know. */
export const seasonAt = (seasons: Season[], at: number | string | Date): Season | null => {
  const time = new Date(at).getTime();
  return seasons.find((s) => s.startsAt <= time) ?? null;
};

export const inSeason = (season: Season, at: number | string): boolean => {
  const time = new Date(at).getTime();
  return time >= season.startsAt && (season.endsAt === null || time < season.endsAt);
};

/**
 * The games a screen's headline numbers are about: this season, or all time
 * until the season has enough games to say anything. One rule for every screen,
 * so the same stat never shows two different values.
 */
export const SEASON_MIN_GAMES = 15;
export function headlineRange(times: Array<number | string>, season: Season | null): "season" | "all" {
  return season && times.filter((t) => inSeason(season, t)).length >= SEASON_MIN_GAMES ? "season" : "all";
}

let loaded: Season[] | null = null;
let loading: Promise<Season[]> | null = null;

/** One request per visit, shared by every screen that shows a season. */
function loadSeasons(): Promise<Season[]> {
  loading ??= (async () => {
    const { data, error } = await supabase.from("seasons").select("number, name, starts_at, ends_at");
    if (error || !data) {
      loading = null; // try again next time
      return mergeSeasons([]);
    }
    // Signed-out requests come back empty; don't remember that as the answer.
    if (data.length) loaded = mergeSeasons(data);
    else loading = null;
    return mergeSeasons(data);
  })();
  return loading;
}

/** Seasons newest first, and the one running now. */
export function useSeasons(): { seasons: Season[]; current: Season | null } {
  const [seasons, setSeasons] = useState(() => loaded ?? mergeSeasons([]));
  useEffect(() => {
    if (loaded) return;
    let stale = false;
    loadSeasons().then((s) => { if (!stale) setSeasons(s); }, () => {});
    return () => { stale = true; };
  }, []);
  return { seasons, current: seasonAt(seasons, Date.now()) };
}
