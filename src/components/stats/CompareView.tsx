import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import RecentTournaments, { type RecentTournament } from "@/components/profile/RecentTournaments";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import {
  bestFinish, compareSquad, leader, mmrSplit, playType, splits, stepsUp, tally, teamStats, timeOfDay, tournamentRuns, weekday, withWithout,
  type CompareGroup, type CompareRow, type Lift, type Split,
} from "@/lib/compare";
import { TIME_BUCKETS, WEEKDAYS, lineups, squadRows, type Row, type SquadMember } from "@/lib/statsEngine";
import { modeName } from "@/lib/gameView";
import { Delta, MEMBER_COLORS, MEMBER_TEXT, Panel, Section, SplitBar, WinRate, pct } from "./parts";

type Tab = "highlights" | "all" | CompareGroup | "when" | "together";
const TABS: Array<{ v: Tab; label: string }> = [
  { v: "highlights", label: "Highlights" },
  { v: "together", label: "Together" },
  { v: "attack", label: "Attack" },
  { v: "defence", label: "Defence" },
  { v: "versus", label: "Who wins" },
  { v: "carrying", label: "Carrying" },
  { v: "consistency", label: "Consistency" },
  { v: "records", label: "Records" },
  { v: "fun", label: "Fun" },
  { v: "when", label: "When" },
  { v: "all", label: "All" },
];
const GROUPS = TABS.filter((t) => !["highlights", "all", "when", "together"].includes(t.v)) as Array<{ v: CompareGroup; label: string }>;

type Props = {
  /** Games with the whole squad on your team, oldest first. */
  rows: Row[];
  /** All your games in the current filters. */
  allRows: Row[];
  /** All your games, ignoring filters. */
  everyRows: Row[];
  members: SquadMember[];
  names: Record<string, string>;
  me?: PlayerMatchTarget;
  onOpenGame?: (id: string) => void;
  /** Loads a teammate's own games, filtered like yours, for "their stats without you". */
  loadTeammate?: (target: PlayerMatchTarget) => Promise<Row[]>;
};

export default function CompareView({ rows, allRows, everyRows, members, names, me, onOpenGame, loadTeammate }: Props) {
  const [tab, setTab] = useState<Tab>("highlights");
  const compared = useMemo(() => compareSquad(rows, members), [rows, members]);
  const labels = ["You", ...members.map((m) => names[m.key])];
  const score = useMemo(() => tally(compared, members.length + 1), [compared, members]);
  const top = Math.max(...score);
  const leaders = score.filter((s) => s === top).length;
  const team = useMemo(() => teamStats(rows), [rows]);
  const shown = tab === "all" ? compared : compared.filter((r) => (tab === "highlights" ? r.highlight : r.group === tab));

  return (
    <Section title="Head to head" aside={`${rows.length} games`}>
      {/* Running tally across every stat with a winner */}
      <Panel className="space-y-2">
        <div className="grid items-end gap-2 text-center" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
          {labels.map((l, i) => (
            <div key={i} className="min-w-0">
              <div className={cn("truncate text-xs font-medium", MEMBER_TEXT[i])}>{l}</div>
              <div className={cn("font-mono text-3xl font-medium", score[i] < top && "text-muted-foreground")}>{score[i]}</div>
            </div>
          ))}
        </div>
        <SplitBar parts={score} />
        <p className="text-center text-2xs text-muted-foreground">
          {leaders > 1 ? "Level on stats won" : `${labels[score.indexOf(top)]} ${score[0] === top ? "lead" : "leads"} on stats won`}. Counts every stat below that has a winner.
        </p>
      </Panel>

      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Stat groups">
        {TABS.map((t) => (
          <button
            key={t.v}
            role="tab"
            aria-selected={tab === t.v}
            onClick={(e) => { setTab(t.v); e.currentTarget.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" }); }}
            className={cn(
              "h-9 shrink-0 rounded-full border px-3 text-xs font-medium transition-colors",
              tab === t.v ? "border-transparent bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "when" ? (
        <WhenTables rows={rows} everyRows={everyRows} members={members} labels={labels} />
      ) : tab === "together" ? (
        <Together rows={rows} allRows={allRows} everyRows={everyRows} members={members} names={names} labels={labels} me={me} loadTeammate={loadTeammate} />
      ) : (
        <div className="space-y-3">
          {tab === "all"
            ? GROUPS.map((g) => {
                const group = shown.filter((r) => r.group === g.v);
                return group.length > 0 && (
                  <div key={g.v} className="space-y-1.5">
                    <h3 className="text-xs font-medium text-muted-foreground">{g.label}</h3>
                    <Table rows={group} labels={labels} onOpenGame={onOpenGame} />
                  </div>
                );
              })
            : shown.length > 0
              ? <Table rows={shown} labels={labels} onOpenGame={onOpenGame} />
              : <Panel className="py-6 text-center text-xs text-muted-foreground">Nothing here yet. Keep playing together.</Panel>}
          {(tab === "defence" || tab === "all") && (
            <Tiles title="Defence as a team" items={[
              { label: "Goals conceded", value: team.conceded.toFixed(1), note: "per game" },
              { label: "Shots faced", value: team.shotsFaced.toFixed(1), note: "per game" },
              { label: "Clean sheets", value: String(team.cleanSheets), note: pct(team.cleanSheets / rows.length) },
            ]} />
          )}
          {(tab === "records" || tab === "all") && (
            <Tiles title="Records as a team" items={[
              { label: "Win streak", value: String(team.winStreak), note: team.winStreak === 1 ? "game" : "games" },
              ...(team.biggestWin ? [{ label: "Biggest win", value: team.biggestWin.score, note: "tap to open", onClick: onOpenGame && (() => onOpenGame(team.biggestWin!.gameId)) }] : []),
            ]} />
          )}
        </div>
      )}
    </Section>
  );
}

// ── Table ──────────────────────────────────────────────────────────────────

function Table({ rows, labels, onOpenGame }: { rows: CompareRow[]; labels: string[]; onOpenGame?: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const trio = labels.length > 2; // or more
  const won = tally(rows, labels.length);
  const cols = labels.length > 3 ? "grid-cols-[1fr_3rem_3rem_3rem_3rem]" : trio ? "grid-cols-[1fr_3.5rem_3.5rem_3.5rem]" : "grid-cols-[4.75rem_1fr_4.75rem]";
  const head = labels.map((l, i) => (
    <span key={i} className={cn("flex min-w-0 gap-1 font-medium", MEMBER_TEXT[i], (trio || i > 0) && "justify-end")}>
      <span className="truncate">{l}</span> <span className="font-mono opacity-70">{won[i]}</span>
    </span>
  ));
  return (
    <Panel className="p-0">
      <div className={cn("grid gap-2 border-b border-border px-3 py-2 text-2xs", trio ? cols : "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]")}>
        {trio ? <><span className="text-muted-foreground">Stats won</span>{head}</> : <>{head[0]}<span className="text-center text-muted-foreground">stats won</span>{head[1]}</>}
      </div>
      <div className="divide-y divide-border">
        {rows.map((r) => {
          const lead = leader(r);
          const value = (i: number) => {
            const cls = cn("font-mono", trio ? "text-right text-xs" : cn("text-sm", i ? "text-right" : "text-left"),
              lead === i ? cn(MEMBER_TEXT[i], "font-medium") : lead === null || lead === "tie" ? "text-foreground" : "text-muted-foreground");
            const id = r.gameIds?.[i];
            return id && onOpenGame
              ? <button key={i} onClick={() => onOpenGame(id)} aria-label={`${labels[i]}: ${r.display[i]}. Open that game`} className={cn(cls, "underline decoration-dotted underline-offset-4")}>{r.display[i]}</button>
              : <span key={i} className={cls}><span className="sr-only">{labels[i]}: </span>{r.display[i]}</span>;
          };
          const label = (
            <button
              onClick={() => setOpen(open === r.id ? null : r.id)}
              aria-expanded={open === r.id}
              className={cn("text-xs text-foreground/90 after:absolute after:inset-0 after:content-['']", trio ? "text-left" : "text-center")}
            >
              {r.label}
            </button>
          );
          return (
            <div key={r.id} className="px-3 py-2.5">
              {/* The label's hit area covers the row; record values sit above it. */}
              <div className={cn("relative grid items-center gap-2 [&>button:not([aria-expanded])]:z-10", cols)}>
                {trio ? <>{label}{labels.map((_, i) => value(i))}</> : <>{value(0)}{label}{value(1)}</>}
              </div>
              {r.ranges ? <RangeStrips ranges={r.ranges} /> : !trio && <SplitLine row={r} />}
              {open === r.id && <p className={cn("pt-1.5 text-2xs text-muted-foreground", !trio && "text-center")}>{r.hint}</p>}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/** Thin bar split between two people. Only where a bigger share is better. */
function SplitLine({ row }: { row: CompareRow }) {
  const [a, b] = row.values;
  if (row.better !== "high" || a == null || b == null || a < 0 || b < 0 || a + b === 0) return null;
  return <div className="mt-1.5 opacity-80" aria-hidden><SplitBar parts={[a, b]} height="h-1" /></div>;
}

function RangeStrips({ ranges }: { ranges: Array<[number, number] | null> }) {
  const max = Math.max(...ranges.map((r) => r?.[1] ?? 0)) * 1.1 || 1;
  return (
    <div className="mt-1.5 space-y-1" aria-hidden>
      {ranges.map((r, i) => (
        <div key={i} className="relative h-1.5 rounded-full bg-secondary">
          {r && <div className="absolute inset-y-0 rounded-full" style={{ left: `${(r[0] / max) * 100}%`, width: `${((r[1] - r[0]) / max) * 100}%`, background: MEMBER_COLORS[i] }} />}
        </div>
      ))}
    </div>
  );
}

function Tiles({ title, items }: { title: string; items: Array<{ label: string; value: ReactNode; note?: string; onClick?: () => void }> }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className={cn("grid gap-2", items.length === 3 ? "grid-cols-3" : items.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
        {items.map((t) => {
          const body = (
            <>
              <div className="text-2xs text-muted-foreground">{t.label}</div>
              <div className="font-mono text-lg font-medium">{t.value}</div>
              {t.note && <div className="text-2xs text-subtle">{t.note}</div>}
            </>
          );
          return t.onClick
            ? <button key={t.label} onClick={t.onClick} className="rounded-xl border border-border bg-card p-3 text-center hover:bg-secondary/60">{body}</button>
            : <div key={t.label} className="rounded-xl border border-border bg-card p-3 text-center">{body}</div>;
        })}
      </div>
    </div>
  );
}

// ── When and where ─────────────────────────────────────────────────────────

function WhenTables({ rows, everyRows, members, labels }: { rows: Row[]; everyRows: Row[]; members: SquadMember[]; labels: string[] }) {
  const every = useMemo(() => squadRows(everyRows, members), [everyRows, members]);
  const tables = useMemo(() => [
    { title: "Mode", note: "all your games together", data: splits(every, members, (r) => modeName(r.game.game_mode)) },
    { title: "Ranked, casual or tournament", note: "all your games together", data: splits(every, members, playType) },
    { title: "Time of day", note: "current filters", data: splits(rows, members, timeOfDay, TIME_BUCKETS.map((t) => t.label)) },
    { title: "Day of the week", note: "current filters", data: splits(rows, members, weekday, WEEKDAYS) },
  ], [every, rows, members]);
  const any = tables.some((t) => t.data.length);
  return (
    <div className="space-y-4 pt-1">
      {!any && <Panel className="py-6 text-center text-xs text-muted-foreground">Needs at least 3 games in the same slot.</Panel>}
      {tables.filter((t) => t.data.length).map((t) => <SplitTable key={t.title} {...t} labels={labels} />)}
      {any && <p className="text-2xs text-subtle">Numbers under names are average score. Slots with under 3 games are left out.</p>}
    </div>
  );
}

function SplitTable({ title, note, data, labels }: { title: string; note: string; data: Split[]; labels: string[] }) {
  const cols = labels.length > 3 ? "grid-cols-[1fr_2.25rem_2.5rem_2.5rem_2.5rem_2.5rem]" : labels.length === 3 ? "grid-cols-[1fr_2.5rem_2.75rem_2.75rem_2.75rem]" : "grid-cols-[1fr_3rem_3.5rem_3.5rem]";
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between"><h3 className="text-xs font-medium text-muted-foreground">{title}</h3><span className="text-2xs text-subtle">{note}</span></div>
      <Panel className="divide-y divide-border p-0">
        <div className={cn("grid gap-2 px-3 py-2 text-2xs text-muted-foreground", cols)}>
          <span />
          <span className="text-right">Wins</span>
          {labels.map((l, i) => <span key={i} className={cn("truncate text-right", MEMBER_TEXT[i])}>{l}</span>)}
        </div>
        {data.map((s) => {
          const shown = s.scores.map(Math.round);
          const best = Math.max(...shown);
          return (
            <div key={s.label} className={cn("grid items-center gap-2 px-3 py-2.5 text-xs", cols)}>
              <span className="min-w-0 truncate">{s.label} <span className="font-mono text-2xs text-subtle">{s.games}</span></span>
              <WinRate wins={s.wins} games={s.games} className="text-right" />
              {shown.map((v, i) => (
                <span key={i} className={cn("text-right font-mono", v === best ? "text-foreground" : "text-muted-foreground")}>{v}</span>
              ))}
            </div>
          );
        })}
      </Panel>
    </div>
  );
}

// ── Together vs apart ──────────────────────────────────────────────────────

const listNames = (xs: string[]) => xs.join(" and ");

function Together({ rows, allRows, everyRows, members, names, labels, me, loadTeammate }: {
  rows: Row[]; allRows: Row[]; everyRows: Row[]; members: SquadMember[]; names: Record<string, string>; labels: string[];
  me?: PlayerMatchTarget; loadTeammate?: Props["loadTeammate"];
}) {
  const [theirs, setTheirs] = useState<Record<string, Row[] | "failed">>({});
  useEffect(() => {
    if (!loadTeammate) return;
    let live = true;
    for (const m of members) {
      if (!m.target.userId) continue;
      loadTeammate(m.target)
        .then((r) => live && setTheirs((t) => ({ ...t, [m.key]: r })))
        .catch(() => live && setTheirs((t) => ({ ...t, [m.key]: "failed" })));
    }
    return () => { live = false; };
  }, [members, loadTeammate]);

  const mine = useMemo(() => withWithout(allRows, members.map((m) => m.target)), [allRows, members]);
  const mmr = useMemo(() => mmrSplit(allRows, members), [allRows, members]);
  const cover = useMemo(() => stepsUp(rows, members), [rows, members]);
  const squadNames = listNames(members.map((m) => names[m.key]));
  const trio = members.length === 2;

  const missing = useMemo(() => {
    if (!trio) return [];
    const lu = lineups(allRows.filter((r) => r.teamSize >= 3), members);
    const out = lu.slice(0, 3).map((l, i) => ({ label: i === 0 ? "All three" : `Without ${names[members.find((m) => !l.members.includes(m.key))!.key]}`, games: l.games, wins: l.wins }));
    const [a, b] = members;
    const base = theirs[a.key];
    if (me && Array.isArray(base)) {
      const l = lineups(base.filter((r) => r.teamSize >= 3), [{ key: "me", target: me }, b]).find((x) => x.members.length === 1 && x.members[0] === b.key);
      if (l) out.push({ label: "Without you", games: l.games, wins: l.wins });
    }
    return out.filter((l) => l.games >= 3);
  }, [trio, allRows, members, names, theirs, me]);

  const perGame = (s: { games: number; total: number }) => (s.games ? s.total / s.games : 0);
  const signed = (v: number, d = 0) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`;

  return (
    <div className="space-y-4 pt-1">
      {mmr.together.games > 0 && (
        <Tiles title="Your MMR" items={[
          { label: trio ? "As a trio" : `With ${squadNames}`, value: signed(mmr.together.total), note: `${signed(perGame(mmr.together), 1)} a game` },
          ...(mmr.apart.games ? [{ label: trio ? "Without them" : `Without ${squadNames}`, value: signed(mmr.apart.total), note: `${signed(perGame(mmr.apart), 1)} a game` }] : []),
        ]} />
      )}

      <LiftTable title={`You, with and without ${squadNames}`} lift={mine} color={MEMBER_TEXT[0]}
        empty={`Needs at least 3 games each with and without ${squadNames} in the same mode.`} />

      {members.map((m, i) => {
        const t = theirs[m.key];
        const others = [me, ...members.filter((x) => x.key !== m.key).map((x) => x.target)].filter(Boolean) as PlayerMatchTarget[];
        const who = listNames(["you", ...members.filter((x) => x.key !== m.key).map((x) => names[x.key])]);
        return (
          <LiftTable key={m.key} title={`${names[m.key]}, with and without ${who}`} color={MEMBER_TEXT[i + 1]}
            lift={Array.isArray(t) && me ? withWithout(t, others) : null}
            empty={!m.target.userId ? `${names[m.key]} needs a linked ScoreboardRL account for this one.`
              : t === "failed" ? `Couldn't load ${names[m.key]}'s games. Try again in a moment.`
              : !t && loadTeammate ? `Loading ${names[m.key]}'s games…`
              : `${names[m.key]} needs at least 3 games each with and without ${who} in the same mode.`} />
        );
      })}

      {cover.some(Boolean) && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">Who steps up</h3>
          <Panel className="space-y-2.5">
            {cover.map((c, i) => c && (
              <div key={i} className="grid grid-cols-[4rem_1fr_2.5rem] items-center gap-2 text-xs">
                <span className={cn("truncate font-medium", MEMBER_TEXT[i])}>{labels[i]}</span>
                <div className="h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: pct(c.rate), background: MEMBER_COLORS[i] }} /></div>
                <span className="text-right font-mono">{pct(c.rate)}</span>
              </div>
            ))}
            <p className="text-2xs text-subtle">How often each of you beats your own average when {trio ? "somebody else" : "the other"} has a below-average game.</p>
          </Panel>
        </div>
      )}

      {missing.length > 1 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">When somebody's missing</h3>
          <Panel className="divide-y divide-border p-0">
            {missing.map((l) => (
              <div key={l.label} className="flex items-center justify-between px-3 py-2.5 text-xs">
                <span>{l.label}</span>
                <span className="flex items-center gap-2"><span className="font-mono text-2xs text-subtle">{l.wins}–{l.games - l.wins}</span><WinRate wins={l.wins} games={l.games} className="w-9 text-right" /></span>
              </div>
            ))}
          </Panel>
        </div>
      )}

      {me?.userId && <TournamentsTogether rows={everyRows} members={members} userId={me.userId} />}
    </div>
  );
}

/** Every tournament with at least one game where the whole squad was on your team. */
function TournamentsTogether({ rows, members, userId }: { rows: Row[]; members: SquadMember[]; userId: string }) {
  const runs = useMemo(() => tournamentRuns(squadRows(rows, members)), [rows, members]);
  const [loaded, setLoaded] = useState<RecentTournament[] | "failed" | null>(null);
  useEffect(() => {
    if (!runs.length) return;
    let live = true;
    setLoaded(null);
    supabase
      .from("tournaments")
      .select("id, game_mode, tournament_type, status, outcome, current_round, created_at")
      .in("id", runs.slice(0, 200).map((r) => r.id)) // ids go in the URL, which has a length limit
      .order("created_at", { ascending: false })
      .then(({ data, error }) => { if (live) setLoaded(error ? "failed" : ((data ?? []) as RecentTournament[])); });
    return () => { live = false; };
  }, [runs]);

  if (!runs.length) return null;
  const list = Array.isArray(loaded) ? loaded : [];
  const games = runs.reduce((a, r) => a + r.games, 0);
  const wins = runs.reduce((a, r) => a + r.wins, 0);
  const titles = list.filter((t) => t.outcome === "winner").length;
  return (
    <div className="space-y-2">
      <Tiles title="Tournaments together" items={[
        { label: "Entered", value: String(runs.length), note: titles ? `${titles} won` : "all time" },
        { label: "Games", value: `${wins}–${games - wins}`, note: pct(wins / games) },
        { label: "Best finish", value: <span className="font-sans text-sm leading-7">{bestFinish(list) ?? "–"}</span>, note: loaded === null ? "loading" : "all time" },
      ]} />
      {loaded === "failed" && <p className="text-xs text-muted-foreground">Couldn't load the tournament list. Try again in a moment.</p>}
      {list.length > 0 && <RecentTournaments tournaments={list} profileUserId={userId} isOwnProfile hideHeader />}
    </div>
  );
}

function LiftTable({ title, lift, empty, color }: { title: string; lift: Lift | null; empty: string; color: string }) {
  const show = (v: number, kind: Lift["rows"][number]["kind"]) =>
    kind === "pct" ? pct(v) : kind === "score" ? String(Math.round(v)) : kind === "mmr" ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}` : v.toFixed(2);
  return (
    <div className="space-y-1.5">
      <h3 className={cn("text-xs font-medium", color)}>{title}</h3>
      {!lift ? (
        <Panel className="text-xs text-muted-foreground">{empty}</Panel>
      ) : (
        <Panel className="divide-y divide-border p-0">
          <div className="grid grid-cols-[1fr_3.5rem_3.5rem_3.5rem] gap-2 px-3 py-2 text-right text-2xs text-muted-foreground">
            <span /><span>With <span className="font-mono">{lift.withGames}</span></span><span>Without <span className="font-mono">{lift.withoutGames}</span></span><span>Change</span>
          </div>
          {lift.rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[1fr_3.5rem_3.5rem_3.5rem] items-center gap-2 px-3 py-2.5 text-right text-xs">
              <span className="text-left">{r.label}</span>
              <span className="font-mono">{show(r.together, r.kind)}</span>
              <span className="font-mono text-muted-foreground">{show(r.apart, r.kind)}</span>
              <Delta value={(r.together - r.apart) * (r.kind === "pct" ? 100 : 1)} digits={r.kind === "rate" ? 2 : r.kind === "mmr" ? 1 : 0} suffix={r.kind === "pct" ? "%" : ""} />
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}
