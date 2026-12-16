import { format } from "date-fns";
import { Link } from "react-router-dom";
import { Camera, ChevronRight } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type SessionGame = { id: string; win: boolean; mmr: number | null };
type Props = {
  /** Still going: the last game was recent enough that the next one joins it. */
  live: boolean;
  /** "Tonight", "Yesterday", "Monday". */
  day: string;
  startAt: string;
  /** Oldest first. */
  games: SessionGame[];
  /** One playlist's change, never several added up. */
  mmr: { net: number; mode: string } | null;
  headline: string | null;
  mate: string | null;
  onRecap?: () => void;
  /** Made-up games, to show a new player what a night looks like. */
  example?: boolean;
};

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0");

/** Tonight while you're playing; your last session the rest of the time. */
export default function SessionCard({ live, day, startAt, games, mmr, headline, mate, onRecap, example }: Props) {
  const wins = games.filter((g) => g.win).length;
  const recap = onRecap && games.length > 1;
  return (
    <section aria-label={example ? "Example session" : live ? "This session" : "Your last session"} className={cn("overflow-hidden rounded-2xl border bg-card", live ? "border-primary/50" : "border-border")}>
      <div className="p-4">
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="truncate">{live || example ? day : `Last session · ${day}`}{mate && ` · with ${mate}`}</span>
          {example ? <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs">Example</span>
            : live ? <span className="shrink-0">Since {format(new Date(startAt), "h:mm a")}</span> : null}
        </div>
        <p className="mt-2 flex items-baseline gap-3">
          <span className="font-mono text-[56px] font-semibold leading-none tracking-[-0.04em]">{wins}–{games.length - wins}</span>
          {mmr && (
            <span>
              <span className={cn("font-mono text-2xl font-semibold", mmr.net > 0 ? "text-win" : mmr.net < 0 ? "text-loss" : "")}>{signed(mmr.net)}</span>
              <span className="ml-1.5 text-xs text-muted-foreground">{mmr.mode} MMR</span>
            </span>
          )}
        </p>
        {headline && <p className="mt-2 font-semibold leading-snug">{headline}</p>}
        <Games games={games} />
      </div>

      {live ? (
        <div className="space-y-1 px-4 pb-3">
          <Link to="/log-game" className={cn(buttonVariants({ size: "lg" }), "w-full")}><Camera className="h-5 w-5" /> Log next game</Link>
          {recap && <Button variant="ghost" className="h-11 w-full text-muted-foreground" onClick={onRecap}>See the recap so far</Button>}
        </div>
      ) : recap ? (
        <button type="button" onClick={onRecap} className="flex h-12 w-full items-center justify-between border-t border-border px-4 text-sm font-medium hover:bg-secondary">
          See the recap <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground" />
        </button>
      ) : null}
    </section>
  );
}

const W = 340, H = 56, PAD = 7;

/** Your MMR game by game when we know it; otherwise just the results. */
function Games({ games }: { games: SessionGame[] }) {
  const wins = games.filter((g) => g.win).length;
  const label = `${wins} ${wins === 1 ? "win" : "wins"} and ${games.length - wins} ${games.length - wins === 1 ? "loss" : "losses"}, in order`;
  const known = games.filter((g) => g.mmr != null);
  if (known.length < 3 || known.length < games.length) {
    return (
      <div role="img" aria-label={label} className="mt-4 flex gap-1">
        {games.map((g) => <span key={g.id} className={cn("h-3 max-w-8 flex-1 rounded-[3px]", g.win ? "bg-primary" : "border-[1.5px] border-[hsl(var(--subtle-foreground))]")} />)}
      </div>
    );
  }
  const values = known.map((g) => g.mmr!);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const points = known.map((g, i) => ({ ...g, x: PAD + (i / (known.length - 1)) * (W - PAD * 2), y: H - PAD - ((g.mmr! - lo) / (hi - lo || 1)) * (H - PAD * 2) }));
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="mt-3 block w-full">
      <polyline points={points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} strokeLinejoin="round" />
      {points.map((p) => <circle key={p.id} cx={p.x} cy={p.y} r={4.5} fill={p.win ? "hsl(var(--primary))" : "hsl(var(--card))"} stroke={p.win ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))"} strokeWidth={1.5} />)}
    </svg>
  );
}
