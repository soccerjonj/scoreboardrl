import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import {
  averagesByMode, groupSessions, personalBestIds, viewGame,
  type GGame, type GPlayer, type StatAverages,
} from "@/lib/gameView";
import { fetchGame } from "@/lib/fetchGames";
import { seasonAt, type Season } from "@/lib/seasons";
import GameRow from "./GameRow";
import GameSheet from "./GameSheet";

type Props = {
  /** Newest first. */
  games: GGame[];
  subject: PlayerMatchTarget;
  subjectLabel?: string;
  /** How many games to show (the sheet can still step through all of them). */
  limit?: number;
  /** Group rows under session headers with record and MMR. */
  grouped?: boolean;
  colorOf?: (p: GPlayer) => string | null;
  /** Games used for "vs your average" and PB tags; defaults to `games`. */
  history?: GGame[];
  averages?: Record<string, StatAverages>;
  readOnly?: boolean;
  rlName?: string | null;
  onGameChange?: (g: GGame) => void;
  onGameRemoved?: (id: string) => void;
  /** Open this game's sheet once it's in the list (deep links from notifications). */
  openGameId?: string | null;
  empty?: React.ReactNode;
  /** Given seasons (newest first), put a heading where each one begins. */
  seasons?: Season[];
  /** Offer a recap of each session, given one of its games. */
  onRecap?: (gameId: string) => void;
};

/** The season a session was played in, from its newest game. */
const seasonName = (seasons: Season[], s: { games: GGame[] }) =>
  seasonAt(seasons, s.games[0].played_at)?.name ?? "Earlier seasons";

export default function GameList({
  games, subject, subjectLabel, limit, grouped = true, colorOf, history, averages, readOnly, rlName,
  onGameChange, onGameRemoved, openGameId, empty, seasons, onRecap,
}: Props) {
  const [open, setOpen] = useState<number | null>(null);
  /** A linked game that isn't in the list: a tag that hasn't been accepted yet, or an old one. */
  const [other, setOther] = useState<GGame | null>(null);
  const linked = useRef<string | null>(null);
  const shown = useMemo(() => (limit ? games.slice(0, limit) : games), [games, limit]);
  const avg = useMemo(() => averages ?? averagesByMode(history ?? games, subject), [averages, history, games, subject]);
  const pbs = useMemo(() => personalBestIds(history ?? games, subject), [history, games, subject]);
  // Session headers always describe the whole session, even when the limit
  // cuts its rows short.
  const sessions = useMemo(() => {
    if (!grouped) return null;
    let budget = limit ?? Infinity;
    const out = [];
    for (const s of groupSessions(games, subject)) {
      if (budget <= 0) break;
      out.push({ ...s, visible: s.games.slice(0, budget) });
      budget -= s.games.length;
    }
    return out;
  }, [grouped, games, limit, subject]);

  useEffect(() => {
    if (!openGameId || linked.current === openGameId) return;
    linked.current = openGameId; // once per link, so later edits don't reopen it
    const i = games.findIndex((g) => g.id === openGameId);
    if (i >= 0) setOpen(i);
    else if (subject.userId) fetchGame(openGameId, subject.userId).then(setOther, () => {});
  }, [openGameId, games, subject.userId]);

  const otherSheet = (
    <GameSheet
      games={other ? [other] : []}
      index={other ? 0 : null}
      onIndexChange={(i) => { if (i === null) setOther(null); }}
      subject={subject}
      subjectLabel={subjectLabel}
      averages={avg}
      readOnly
      rlName={rlName}
    />
  );

  if (!games.length) return <>{empty ?? null}{otherSheet}</>;

  const row = (g: GGame, regulars?: GPlayer[]) => (
    <GameRow
      key={g.id}
      regulars={regulars}
      view={viewGame(g, subject)}
      colorOf={colorOf}
      isPB={pbs.has(g.id)}
      onClick={() => setOpen(games.indexOf(g))}
      showDate={!grouped}
    />
  );

  return (
    <>
      {sessions ? (
        <div className="space-y-4">
          {sessions.map((s, i) => {
            const season = seasons && seasonName(seasons, s);
            return (
            <div key={s.key} className="space-y-1">
              {season && season !== (i > 0 ? seasonName(seasons, sessions[i - 1]) : null) && (
                <h2 className={cn("border-b border-border px-0.5 pb-2 mb-3 text-base font-semibold", i > 0 && "pt-4")}>{season}</h2>
              )}
              <div className="flex items-baseline justify-between gap-3 px-0.5 pb-0.5">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{s.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{s.with.length ? `With ${s.with.join(" & ")}` : "Solo queue"}</span>
                </span>
                <span className="shrink-0 text-2xs text-muted-foreground">
                  <span className={cn("font-mono", s.wins >= s.losses ? "text-win" : "text-loss")}>{s.wins}–{s.losses}</span>
                  {s.mmr != null && s.mmr !== 0 && (
                    <> · <span className={cn("font-mono", s.mmr > 0 ? "text-win" : "text-loss")}>{s.mmr > 0 ? "+" : "−"}{Math.abs(s.mmr)}</span></>
                  )}
                  {onRecap && s.games.length > 1 && (
                    <button type="button" onClick={() => onRecap(s.key)} className="-my-2 ml-1 py-2 pl-2 text-xs font-medium text-primary">Recap</button>
                  )}
                </span>
              </div>
              {s.visible.map((g) => row(g, s.partyIn[g.id]))}
            </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-1">{shown.map((g) => row(g))}</div>
      )}
      <GameSheet
        games={games}
        index={open}
        onIndexChange={setOpen}
        subject={subject}
        subjectLabel={subjectLabel}
        averages={avg}
        readOnly={readOnly}
        rlName={rlName}
        onGameChange={onGameChange}
        onGameRemoved={onGameRemoved}
      />
      {otherSheet}
    </>
  );
}
