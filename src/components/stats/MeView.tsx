import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import {
  TIME_BUCKETS, WEEKDAYS, bySessionIndex, closeGames, heatmap, histogram, mmrTracks, playstyle, series, sessionTrend, standoutTimes, summarize, winConditions,
  type MetricKey, type Row, type Summary,
} from "@/lib/statsEngine";
import { modeLabelOf } from "@/lib/gameView";
import { Delta, Donut, Locked, Meter, Panel, Section, WinRate, fmt, pct, winTone } from "./parts";

const METRICS: Array<{ key: MetricKey; label: string }> = [
  { key: "mmr", label: "MMR" },
  { key: "winRate", label: "Win %" },
  { key: "score", label: "Score" },
  { key: "goals", label: "Goals" },
  { key: "assists", label: "Assists" },
  { key: "saves", label: "Saves" },
  { key: "shots", label: "Shots" },
  { key: "mvpRate", label: "MVP %" },
];

const PLAYSTYLE_BLURB: Record<string, string> = {
  Striker: "You finish the chances. Your share of team goals is well above an even split.",
  Sharpshooter: "You score more than your share from fewer shots. Efficient finisher.",
  Playmaker: "You set up your teammates. Your share of team assists leads your line.",
  Anchor: "You hold the back. Your share of team saves leads your line.",
  Carry: "Above your share in goals, assists and saves. You do a bit of everything.",
  "All-rounder": "Your numbers sit close to an even split. Balanced and adaptable.",
  Solo: "1v1 only, so there's no team to compare against.",
};

type Props = {
  rows: Row[];
  /** Same playlist filter, any date — used for period comparisons. */
  allRows: Row[];
  compareDays: number;
  /** Every game in any playlist, for counting a game's place in its session. */
  everyRows?: Row[];
  /** Showing one day: totals, times on the chart, and nothing that a day can't unlock. */
  today?: boolean;
};

/** Fewer games than this on either side and a "vs before" arrow is mostly luck. */
const MIN_COMPARE = 10;

export default function MeView({ rows, allRows, compareDays, everyRows, today }: Props) {
  const [metric, setMetric] = useState<MetricKey>("mmr");
  const s = useMemo(() => summarize(rows), [rows]);
  // A day is too few games for an up or down arrow, so show your usual beside it:
  // earlier games in the modes played today.
  const usual = useMemo(() => {
    if (!today || !rows.length) return null;
    const modes = new Set(rows.map((r) => r.game.game_mode));
    const before = allRows.filter((r) => r.at < rows[0].at && modes.has(r.game.game_mode));
    return before.length >= MIN_COMPARE ? summarize(before) : null;
  }, [today, rows, allRows]);
  const prev = useMemo(() => {
    if (today) return null;
    const span = compareDays * 864e5;
    const now = Date.now();
    const p = allRows.filter((r) => r.at <= now - span && r.at > now - 2 * span);
    return p.length >= MIN_COMPARE && allRows.filter((r) => r.at > now - span).length >= MIN_COMPARE ? summarize(p) : null;
  }, [allRows, compareDays, today]);
  const current = useMemo(() => summarize(allRows.filter((r) => r.at > Date.now() - compareDays * 864e5)), [allRows, compareDays]);

  const teamRows = useMemo(() => rows.filter((r) => r.teamSize > 1), [rows]);
  const style = playstyle(s.share, 1 / s.avgTeamSize);

  if (!rows.length) {
    return <Panel className="py-8 text-center text-sm text-muted-foreground">{today ? "No games today in this playlist yet." : "No games in this range yet. Try a wider time range or another playlist."}</Panel>;
  }

  return (
    <div className="space-y-6">
      {today && <DayTotals rows={rows} />}

      {/* Playstyle */}
      {today ? null : teamRows.length >= 5 ? (
        <Panel tone="primary">
          <div className="text-2xs text-muted-foreground">Your playstyle</div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="text-lg font-semibold text-primary">{style}</span>
            <span className="text-2xs text-muted-foreground">
              {teamRows.length < 20 && "Early read · "}<span className="font-mono">{teamRows.length}</span> team games
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{PLAYSTYLE_BLURB[style]}</p>
        </Panel>
      ) : (
        <Locked title="Your playstyle" have={teamRows.length} need={5} what="team games" />
      )}

      <TrendCard rows={rows} metric={metric} setMetric={setMetric} summary={s} today={today} />

      {/* Per-game tiles */}
      <Section title="Per game" aside={prev ? `last ${compareDays}d vs ${compareDays}d before` : usual ? `usual is from ${usual.games} earlier games` : undefined}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {([
            ["winRate", "Win rate", pct(s.winRate), prev && (current.winRate - prev.winRate) * 100, 0, "%", usual && pct(usual.winRate)],
            ["score", "Score", Math.round(s.perGame.score).toString(), prev && current.perGame.score - prev.perGame.score, 0, "", usual && Math.round(usual.perGame.score).toString()],
            ["goals", "Goals", fmt(s.perGame.goals, 2), prev && current.perGame.goals - prev.perGame.goals, 2, "", usual && fmt(usual.perGame.goals, 2)],
            ["assists", "Assists", fmt(s.perGame.assists, 2), prev && current.perGame.assists - prev.perGame.assists, 2, "", usual && fmt(usual.perGame.assists, 2)],
            ["saves", "Saves", fmt(s.perGame.saves, 2), prev && current.perGame.saves - prev.perGame.saves, 2, "", usual && fmt(usual.perGame.saves, 2)],
            ["mvpRate", "MVP", pct(s.mvpRate), prev && (current.mvpRate - prev.mvpRate) * 100, 0, "%", usual && pct(usual.mvpRate)],
          ] as const).map(([key, label, value, delta, digits, suffix, usually]) => (
            <button
              key={key}
              onClick={() => { setMetric(key); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              className={cn("rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-muted-foreground/40", metric === key ? "border-primary/50" : "border-border")}
            >
              <div className="text-2xs text-muted-foreground">{label}</div>
              <div className="mt-0.5 flex items-baseline justify-between">
                <span className="font-mono text-base">{value}</span>
                {prev && <Delta value={delta as number} digits={digits} suffix={suffix} />}
                {usually && <span className="text-2xs text-muted-foreground">usually <span className="font-mono">{usually}</span></span>}
              </div>
            </button>
          ))}
        </div>
      </Section>

      {/* Share of team */}
      {teamRows.length >= 5 ? (
        <Section title="Your share of the team" aside={`${pct(1 / s.avgTeamSize)} = even split`}>
          <Panel className="space-y-2">
            {(["goals", "assists", "saves", "shots"] as const).map((k) => (
              <div key={k} className="flex items-center gap-2 text-xs">
                <span className="w-14 capitalize">{k}</span>
                <Meter value={s.share![k]} tick={1 / s.avgTeamSize} />
                <span className={cn("w-10 text-right font-mono", s.share![k] > 1 / s.avgTeamSize + 0.05 ? "text-primary" : "")}>{pct(s.share![k])}</span>
              </div>
            ))}
          </Panel>
        </Section>
      ) : null}

      {/* Shooting + score spread */}
      <Section title="Shooting">
        <Panel className="flex items-center gap-3">
          <Donut value={s.shotAccuracy} />
          <div className="flex-1">
            <div className="font-mono text-lg">{pct(s.shotAccuracy)}</div>
            <div className="text-2xs text-muted-foreground">
              Shot accuracy · {fmt(s.perGame.goals, 2)} goals from {fmt(s.perGame.shots, 2)} shots a game
            </div>
          </div>
          {prev && <Delta value={(current.shotAccuracy - prev.shotAccuracy) * 100} digits={0} suffix="%" />}
        </Panel>
      </Section>

      {rows.length >= 10 ? <ScoreSpread rows={rows} /> : !today && <Locked title="Score spread" have={rows.length} need={10} />}
      {rows.length >= 15 ? <WinConditionsCard rows={rows} /> : !today && <Locked title="Your record when…" have={rows.length} need={15} />}
      {rows.length >= 10 ? <CloseGamesCard rows={rows} /> : !today && <Locked title="Close games" have={rows.length} need={10} />}
      {today ? null : rows.length >= 30 ? <HeatmapCard rows={rows} /> : <Locked title="Best time to play" have={rows.length} need={30} />}
      {today ? null : rows.length >= 15 ? <SessionCard rows={rows} everyRows={everyRows} /> : <Locked title="Game in session" have={rows.length} need={15} />}
    </div>
  );
}

/** What a day adds up to, where averages of a few games say less. */
function DayTotals({ rows }: { rows: Row[] }) {
  return (
    <Panel className="grid grid-cols-4 gap-2">
      {(["goals", "assists", "saves", "shots"] as const).map((k) => (
        <div key={k}>
          <div className="font-mono text-2xl font-medium tabular-nums">{rows.reduce((n, r) => n + r.me[k], 0)}</div>
          <div className="text-2xs capitalize text-muted-foreground">{k}</div>
        </div>
      ))}
    </Panel>
  );
}

function TrendCard({ rows, metric, setMetric, summary, today }: { rows: Row[]; metric: MetricKey; setMetric: (m: MetricKey) => void; summary: Summary; today?: boolean }) {
  const tracks = useMemo(() => mmrTracks(rows), [rows]);
  const [picked, setPicked] = useState<string | null>(null);
  const track = tracks.find((t) => t.key === picked) ?? tracks[0];
  const trackLabel = (t: (typeof tracks)[number]) => modeLabelOf({ game_mode: t.mode, game_type: t.gameType, tournament_type: t.rows[0].game.tournament_type });
  const data = useMemo(
    () => {
      const points = series(metric === "mmr" ? track?.rows ?? [] : rows, metric).filter((d) => d.value != null)
        .map((d) => ({ ...d, label: format(d.at, today ? "h:mm a" : "MMM d") }));
      // Start a day from the MMR you came in with, or its first game goes uncounted.
      const opener = today && metric === "mmr" ? track?.rows[0].me : null;
      return opener?.mmr != null && opener.mmr_change != null
        ? [{ at: track!.rows[0].at - 1, value: opener.mmr - opener.mmr_change, label: "Start" }, ...points]
        : points;
    },
    [rows, metric, track, today]
  );
  const isPct = metric === "winRate" || metric === "mvpRate";
  const first = data[0]?.value ?? 0;
  const last = data[data.length - 1]?.value ?? 0;
  const headline =
    metric === "mmr" ? (last ? Math.round(last).toLocaleString() : "–")
    : metric === "winRate" ? pct(summary.winRate)
    : metric === "mvpRate" ? pct(summary.mvpRate)
    : metric === "score" ? Math.round(summary.perGame.score).toString()
    : fmt(summary.perGame[metric], 2);

  return (
    <div className="space-y-2">
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Chart metric">
        {METRICS.map((m) => (
          <button
            key={m.key}
            role="tab"
            aria-selected={metric === m.key}
            onClick={() => setMetric(m.key)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              metric === m.key ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      <Panel>
        <div className="flex items-baseline justify-between">
          <span>
            <span className="font-mono text-2xl font-medium">{headline}</span>
            {metric === "mmr" && tracks.length === 1 && <span className="ml-2 text-xs text-muted-foreground">{trackLabel(track)}</span>}
          </span>
          {data.length > 1 && (
            <span className="text-2xs text-muted-foreground">
              {metric === "mmr" ? <Delta value={last - first} digits={0} /> : <>{today ? "average so far" : "10-game rolling avg"}</>}
            </span>
          )}
        </div>
        {metric === "mmr" && tracks.length > 1 && (
          <div role="group" aria-label="MMR playlist" className="mt-2 flex flex-wrap gap-1.5">
            {tracks.map((t) => (
              <button
                key={t.key}
                onClick={() => setPicked(t.key)}
                aria-pressed={t === track}
                className={cn(
                  "h-8 rounded-full border px-3 text-xs transition-colors",
                  t === track ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {trackLabel(t)}
              </button>
            ))}
          </div>
        )}
        {data.length > 1 ? (
          <ChartContainer config={{ value: { label: METRICS.find((m) => m.key === metric)!.label, color: "hsl(var(--primary))" } }} className="mt-2 h-40 w-full">
            <AreaChart data={data} margin={{ left: 0, right: 4, top: 6, bottom: 0 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={36} tick={{ fontSize: 11 }} />
              <YAxis width={34} tickLine={false} axisLine={false} domain={["auto", "auto"]} tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => (isPct ? `${Math.round(v)}%` : metric === "score" || metric === "mmr" ? Math.round(v).toString() : v.toFixed(1))} />
              <ChartTooltip content={<ChartTooltipContent indicator="line" formatter={(v) => (isPct ? `${Number(v).toFixed(0)}%` : Number(v).toFixed(metric === "mmr" || metric === "score" ? 0 : 2))} />} />
              <Area dataKey="value" type="monotone" stroke="hsl(var(--primary))" strokeWidth={2} fill="hsl(var(--primary))" fillOpacity={0.08} dot={false} />
            </AreaChart>
          </ChartContainer>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            {metric === "mmr" ? (data.length ? "One more game in this playlist and you'll see a trend." : "Log games with your MMR visible to chart it.") : "Log a couple more games to see a trend."}
          </p>
        )}
      </Panel>
    </div>
  );
}

function ScoreSpread({ rows }: { rows: Row[] }) {
  const scores = rows.map((r) => r.me.score);
  const h = histogram(scores, 8);
  const sorted = [...scores].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
  const best = sorted[sorted.length - 1];
  const topBin = h.bins.findIndex((b) => b.count === h.max);
  return (
    <Section title="Score spread">
      <Panel>
        <div className="flex h-14 items-end gap-1" aria-hidden>
          {h.bins.map((b, i) => (
            <div key={i} className="flex-1 rounded-sm" style={{
              height: `${Math.max(4, (b.count / h.max) * 100)}%`,
              background: i === h.bins.length - 1 ? "hsl(var(--gold))" : i === topBin ? "hsl(var(--muted-foreground))" : "hsl(var(--border))",
            }} />
          ))}
        </div>
        <div className="mt-1 flex justify-between font-mono text-2xs text-subtle">
          <span>{h.bins[0]?.from}</span><span>{best}</span>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Your usual game is <span className="font-mono text-foreground">{q(0.25)}–{q(0.75)}</span>. Your best is <span className="font-mono text-gold">{best}</span>.
        </p>
      </Panel>
    </Section>
  );
}

function WinConditionsCard({ rows }: { rows: Row[] }) {
  const conds = winConditions(rows, 5, 5);
  const base = summarize(rows).winRate;
  if (!conds.length) return null;
  const swing = conds.find((c) => c.clear);
  return (
    <Section title="Your record when…" aside={`overall ${pct(base)}`}>
      <Panel className="space-y-2">
        {conds.map((c) => (
          <div key={c.label} className="flex items-center justify-between gap-2 text-xs">
            <span>{c.label}</span>
            <span className="flex items-center gap-2">
              <span className="font-mono text-2xs text-subtle">{c.wins}–{c.games - c.wins}</span>
              <WinRate wins={c.wins} games={c.games} className="w-9 text-right" />
            </span>
          </div>
        ))}
        <div className="flex gap-1.5 border-t border-border pt-2 text-xs text-muted-foreground">
          {swing ? (
            <>
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
              <span>Clearest pattern: when {swing.label.replace(/^You/, "you")}, you win {pct(swing.winRate)} vs {pct(base)} overall.</span>
            </>
          ) : (
            <span>Nothing here stands out from luck yet. More games will tell.</span>
          )}
        </div>
      </Panel>
    </Section>
  );
}

function CloseGamesCard({ rows }: { rows: Row[] }) {
  const c = closeGames(rows);
  return (
    <Section title="Close games" aside={c.grade ? <>Clutch rating <span className="font-mono text-foreground">{c.grade}</span></> : undefined}>
      <Panel className="space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span>Decided by 1 goal</span>
          <span className="flex items-center gap-2"><span className="font-mono text-subtle">{c.close.wins}–{c.close.losses}</span><WinRate wins={c.close.wins} games={c.close.games} className="w-9 text-right" /></span>
        </div>
        <div className="flex items-center justify-between">
          <span>Won or lost by 3+</span>
          <span className="flex items-center gap-2"><span className="font-mono text-subtle">{c.blowout.wins}–{c.blowout.losses}</span><WinRate wins={c.blowout.wins} games={c.blowout.games} className="w-9 text-right" /></span>
        </div>
      </Panel>
    </Section>
  );
}

/** Slots with fewer games stay grey, so one lucky win isn't a bright 100%. */
const HEAT_MIN = 4;
/** Softer than `winTone` so the number on top stays readable. */
const heatTone = (r: number) => `hsl(var(--${r >= 0.5 ? "win" : "loss"}) / ${Math.min(0.45, 0.12 + Math.abs(r - 0.5) * 1.2)})`;

function HeatmapCard({ rows }: { rows: Row[] }) {
  const cells = heatmap(rows);
  const { best, worst } = standoutTimes(cells);
  const name = (x: { d: number; b: number }) => `${WEEKDAYS[x.d]} ${TIME_BUCKETS[x.b].label.toLowerCase()}`;
  return (
    <Section title="Best time to play" aside="win %">
      <Panel>
        <div className="grid grid-cols-[2.25rem_repeat(5,1fr)] gap-1 text-2xs">
          <span />
          {TIME_BUCKETS.map((t) => <span key={t.label} className="truncate text-center text-subtle">{t.label}</span>)}
          {cells.map((day, d) => (
            <div key={d} className="contents">
              <span className="self-center text-subtle">{WEEKDAYS[d]}</span>
              {day.map((c, b) => (
                <span key={b} role="img"
                  aria-label={`${WEEKDAYS[d]} ${TIME_BUCKETS[b].label.toLowerCase()}: ${c.games ? `${c.wins} wins, ${c.games - c.wins} losses` : "no games"}`}
                  className={cn("flex h-6 items-center justify-center rounded font-mono", c.games < HEAT_MIN && "bg-secondary text-muted-foreground")}
                  style={c.games < HEAT_MIN ? undefined : { background: heatTone(c.wins / c.games) }}>
                  {c.games > 0 && Math.round((c.wins / c.games) * 100)}
                </span>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {best && <>You win more on <span className="text-win">{name(best)}s: {pct(best.winRate)}</span> over {best.games} games. </>}
          {worst && <>You win less on <span className="text-loss">{name(worst)}s: {pct(worst.winRate)}</span> over {worst.games} games. </>}
          {!best && !worst && "No time of week stands out from luck yet. "}
          Grey slots have under {HEAT_MIN} games.
        </p>
      </Panel>
    </Section>
  );
}

function SessionCard({ rows, everyRows }: { rows: Row[]; everyRows?: Row[] }) {
  const slots = bySessionIndex(rows, 6, everyRows);
  const trend = sessionTrend(slots);
  return (
    <Section title="Game in session" aside="win rate by game number">
      <Panel>
        <div className="flex h-16 items-end gap-1.5">
          {slots.map((s, i) => (
            <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1">
              <span className="font-mono text-2xs text-muted-foreground">{s.games >= 3 ? pct(s.wins / s.games) : ""}</span>
              <div className="w-full rounded-sm" style={{ height: s.games ? `${Math.max(8, (s.wins / s.games) * 40)}px` : "4px", background: s.games >= 3 ? winTone(s.wins / s.games, s.games) : "hsl(var(--secondary))" }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between font-mono text-2xs text-subtle">
          {slots.map((_, i) => <span key={i} className="flex-1 text-center">{i === slots.length - 1 ? `${i + 1}+` : i + 1}</span>)}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {!trend ? "Too early to tell if long sessions help or hurt you."
            : !trend.clear ? "No clear change in your win rate through long sessions."
            : trend.change < 0 ? `Your win rate drops ${Math.round(-trend.change * 100)} points from game 5 on.`
            : `Your win rate climbs ${Math.round(trend.change * 100)} points from game 5 on.`}
        </p>
      </Panel>
    </Section>
  );
}
