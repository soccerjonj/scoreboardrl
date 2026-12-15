import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import {
  TIME_BUCKETS, WEEKDAYS, bySessionIndex, closeGames, heatmap, histogram, playstyle, series, summarize, winConditions,
  type MetricKey, type Row, type Summary,
} from "@/lib/statsEngine";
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
};

export default function MeView({ rows, allRows, compareDays }: Props) {
  const [metric, setMetric] = useState<MetricKey>("mmr");
  const s = useMemo(() => summarize(rows), [rows]);
  const prev = useMemo(() => {
    const span = compareDays * 864e5;
    const now = Date.now();
    const p = allRows.filter((r) => r.at <= now - span && r.at > now - 2 * span);
    return p.length >= 3 ? summarize(p) : null;
  }, [allRows, compareDays]);
  const current = useMemo(() => summarize(allRows.filter((r) => r.at > Date.now() - compareDays * 864e5)), [allRows, compareDays]);

  const teamRows = useMemo(() => rows.filter((r) => r.teamSize > 1), [rows]);
  const style = playstyle(s.share, 1 / s.avgTeamSize);

  if (!rows.length) {
    return <Panel className="py-8 text-center text-sm text-muted-foreground">No games in this range yet. Try a wider time range or another playlist.</Panel>;
  }

  return (
    <div className="space-y-6">
      {/* Playstyle */}
      {teamRows.length >= 5 ? (
        <Panel tone="primary">
          <div className="text-2xs text-muted-foreground">Your playstyle</div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="text-lg font-semibold text-primary">{style}</span>
            <span className="font-mono text-2xs text-muted-foreground">{s.games} games</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{PLAYSTYLE_BLURB[style]}</p>
        </Panel>
      ) : (
        <Locked title="Your playstyle" have={teamRows.length} need={5} what="team games" />
      )}

      <TrendCard rows={rows} metric={metric} setMetric={setMetric} summary={s} />

      {/* Per-game tiles */}
      <Section title="Per game" aside={prev ? `last ${compareDays}d vs ${compareDays}d before` : undefined}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {([
            ["winRate", "Win rate", pct(s.winRate), prev && (current.winRate - prev.winRate) * 100, 0, "%"],
            ["score", "Score", Math.round(s.perGame.score).toString(), prev && current.perGame.score - prev.perGame.score, 0, ""],
            ["goals", "Goals", fmt(s.perGame.goals, 2), prev && current.perGame.goals - prev.perGame.goals, 2, ""],
            ["assists", "Assists", fmt(s.perGame.assists, 2), prev && current.perGame.assists - prev.perGame.assists, 2, ""],
            ["saves", "Saves", fmt(s.perGame.saves, 2), prev && current.perGame.saves - prev.perGame.saves, 2, ""],
            ["mvpRate", "MVP", pct(s.mvpRate), prev && (current.mvpRate - prev.mvpRate) * 100, 0, "%"],
          ] as const).map(([key, label, value, delta, digits, suffix]) => (
            <button
              key={key}
              onClick={() => { setMetric(key); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              className={cn("rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-muted-foreground/40", metric === key ? "border-primary/50" : "border-border")}
            >
              <div className="text-2xs text-muted-foreground">{label}</div>
              <div className="mt-0.5 flex items-baseline justify-between">
                <span className="font-mono text-base">{value}</span>
                {prev && current.games > 0 && <Delta value={delta as number} digits={digits} suffix={suffix} />}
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
          {prev && current.games > 0 && <Delta value={(current.shotAccuracy - prev.shotAccuracy) * 100} digits={0} suffix="%" />}
        </Panel>
      </Section>

      {rows.length >= 10 ? <ScoreSpread rows={rows} /> : <Locked title="Score spread" have={rows.length} need={10} />}
      {rows.length >= 15 ? <WinConditionsCard rows={rows} /> : <Locked title="What wins you games" have={rows.length} need={15} />}
      {rows.length >= 10 ? <CloseGamesCard rows={rows} /> : <Locked title="Close games" have={rows.length} need={10} />}
      {rows.length >= 30 ? <HeatmapCard rows={rows} /> : <Locked title="Best time to play" have={rows.length} need={30} />}
      {rows.length >= 15 ? <SessionCard rows={rows} /> : <Locked title="Game in session" have={rows.length} need={15} />}
    </div>
  );
}

function TrendCard({ rows, metric, setMetric, summary }: { rows: Row[]; metric: MetricKey; setMetric: (m: MetricKey) => void; summary: Summary }) {
  const data = useMemo(
    () => series(rows, metric).filter((d) => d.value != null).map((d) => ({ ...d, label: format(d.at, "MMM d") })),
    [rows, metric]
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
          <span className="font-mono text-2xl font-medium">{headline}</span>
          {data.length > 1 && (
            <span className="text-2xs text-muted-foreground">
              {metric === "mmr" ? <Delta value={last - first} digits={0} /> : <>10-game rolling avg</>}
            </span>
          )}
        </div>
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
            {metric === "mmr" ? "Log games with your MMR visible to chart it." : "Log a couple more games to see a trend."}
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
  return (
    <Section title="What wins you games" aside={`overall ${pct(base)}`}>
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
        {conds[0] && (
          <div className="flex gap-1.5 border-t border-border pt-2 text-xs text-muted-foreground">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
            <span>
              Biggest swing: when {conds[0].label.replace(/^You /, "you ").replace(/^You're/, "you're")}, you win {pct(conds[0].winRate)} vs {pct(base)} overall.
            </span>
          </div>
        )}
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

function HeatmapCard({ rows }: { rows: Row[] }) {
  const cells = heatmap(rows);
  let best: { d: number; b: number; r: number } | null = null;
  let worst: { d: number; b: number; r: number } | null = null;
  cells.forEach((day, d) => day.forEach((c, b) => {
    if (c.games < 4) return;
    const r = c.wins / c.games;
    if (!best || r > best.r) best = { d, b, r };
    if (!worst || r < worst.r) worst = { d, b, r };
  }));
  const name = (x: { d: number; b: number }) => `${WEEKDAYS[x.d]} ${TIME_BUCKETS[x.b].label.toLowerCase()}`;
  return (
    <Section title="Best time to play" aside="win rate">
      <Panel>
        <div className="grid grid-cols-[2.25rem_repeat(5,1fr)] gap-1 text-2xs">
          <span />
          {TIME_BUCKETS.map((t) => <span key={t.label} className="truncate text-center text-subtle">{t.label}</span>)}
          {cells.map((day, d) => (
            <div key={d} className="contents">
              <span className="text-subtle">{WEEKDAYS[d]}</span>
              {day.map((c, b) => (
                <span key={b} className="h-5 rounded" style={{ background: winTone(c.games ? c.wins / c.games : 0.5, c.games) }}
                  title={c.games ? `${WEEKDAYS[d]} ${TIME_BUCKETS[b].label}: ${c.wins}–${c.games - c.wins}` : "No games"} />
              ))}
            </div>
          ))}
        </div>
        {best && worst && best !== worst && (
          <p className="mt-2 text-xs text-muted-foreground">
            Best: <span className="text-win">{name(best)} {pct((best as { r: number }).r)}</span>. Worst: <span className="text-loss">{name(worst)} {pct((worst as { r: number }).r)}</span>.
          </p>
        )}
      </Panel>
    </Section>
  );
}

function SessionCard({ rows }: { rows: Row[] }) {
  const slots = bySessionIndex(rows, 6);
  const rated = slots.filter((s) => s.games >= 3);
  const early = slots.slice(0, 3).reduce((a, s) => ({ w: a.w + s.wins, g: a.g + s.games }), { w: 0, g: 0 });
  const late = slots.slice(4).reduce((a, s) => ({ w: a.w + s.wins, g: a.g + s.games }), { w: 0, g: 0 });
  const drop = early.g >= 5 && late.g >= 5 ? early.w / early.g - late.w / late.g : 0;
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
        {rated.length >= 2 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {drop > 0.08 ? `You win ${pct(drop)} less from game 5 on. Long sessions cost you.`
              : drop < -0.08 ? `You get better as you warm up: ${pct(-drop)} higher from game 5 on.`
              : "Your win rate holds steady through long sessions."}
          </p>
        )}
      </Panel>
    </Section>
  );
}
