import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";

/** Fixed colour per seat so a person never needs a legend: you, then up to three friends. */
export const MEMBER_COLORS = ["hsl(var(--primary))", "hsl(var(--tier-platinum))", "hsl(var(--tier-champion))", "hsl(var(--team-orange))"];
export const MEMBER_TEXT = ["text-primary", "text-tier-platinum", "text-tier-champion", "text-team-orange"];

export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;
export const fmt = (x: number, digits = 1) =>
  Number.isInteger(x) && digits <= 1 ? x.toLocaleString() : x.toFixed(digits);

export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside && <span className="text-2xs text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

export function Panel({ children, className, tone }: { children: ReactNode; className?: string; tone?: "primary" | "win" | "loss" | "gold" | "platinum" }) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-3",
        tone === "primary" ? "border-primary/35"
        : tone === "win" ? "border-win/35"
        : tone === "loss" ? "border-loss/35"
        : tone === "gold" ? "border-gold/35"
        : tone === "platinum" ? "border-tier-platinum/35"
        : "border-border",
        className
      )}
    >
      {children}
    </div>
  );
}

/** Shown instead of a section until there are enough games for it to mean anything. */
export function Locked({ title, have, need, what = "games" }: { title: string; have: number; need: number; what?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2.5 text-muted-foreground">
      <Lock className="h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-sm text-foreground/80">{title}</div>
        <div className="text-2xs">Unlocks after {need} {what} · {Math.max(0, need - have)} to go</div>
      </div>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-secondary">
        <div className="h-full bg-muted-foreground" style={{ width: `${Math.min(100, (have / need) * 100)}%` }} />
      </div>
    </div>
  );
}

export function Delta({ value, digits = 1, suffix = "", invert = false }: { value: number | null | undefined; digits?: number; suffix?: string; invert?: boolean }) {
  if (value == null || !isFinite(value)) return null;
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return <span className="font-mono text-2xs text-muted-foreground">±0{suffix}</span>;
  const good = invert ? rounded < 0 : rounded > 0;
  return (
    <span className={cn("font-mono text-2xs", good ? "text-win" : "text-loss")}>
      {rounded > 0 ? "+" : "−"}
      {Math.abs(rounded).toFixed(digits)}
      {suffix}
    </span>
  );
}

/** Horizontal bar with an optional "even split" tick. */
export function Meter({ value, max = 1, color = MEMBER_COLORS[0], tick }: { value: number; max?: number; color?: string; tick?: number }) {
  return (
    <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: color }} />
      {tick != null && <div className="absolute inset-y-[-2px] w-px bg-muted-foreground" style={{ left: `${(tick / max) * 100}%` }} />}
    </div>
  );
}

/** Segmented 100% bar, one segment per member. */
export function SplitBar({ parts, height = "h-2" }: { parts: number[]; height?: string }) {
  const total = parts.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className={cn("flex gap-px overflow-hidden rounded-full", height)}>
      {parts.map((p, i) => (
        <div key={i} style={{ flex: p / total, background: MEMBER_COLORS[i] }} />
      ))}
    </div>
  );
}

export function Donut({ value, size = 48 }: { value: number; size?: number }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--secondary))" strokeWidth={6} />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--primary))" strokeWidth={6}
        strokeDasharray={`${c * Math.max(0, Math.min(1, value))} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} strokeLinecap="round"
      />
    </svg>
  );
}

/** Win-rate colour scale for heatmap cells and bars. */
export function winTone(winRate: number, games: number): string {
  if (!games) return "hsl(var(--secondary))";
  const a = Math.min(1, 0.25 + Math.abs(winRate - 0.5) * 2.5);
  return winRate >= 0.5 ? `hsl(var(--win) / ${a})` : `hsl(var(--loss) / ${a})`;
}

export function WinRate({ wins, games, className }: { wins: number; games: number; className?: string }) {
  const r = games ? wins / games : 0;
  return (
    <span className={cn("font-mono", r >= 0.55 ? "text-win" : r < 0.45 ? "text-loss" : "text-foreground", className)}>
      {games ? pct(r) : "–"}
    </span>
  );
}
