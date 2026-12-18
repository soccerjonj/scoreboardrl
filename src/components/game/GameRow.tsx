import { format } from "date-fns";
import { cn } from "@/lib/utils";
import type { GameView, GPlayer } from "@/lib/gameView";

type Props = {
  view: GameView;
  /** Colour for a teammate's dot, or null to leave them out of the "with" line. */
  colorOf?: (p: GPlayer) => string | null;
  isPB?: boolean;
  onClick: () => void;
  /** Show the date instead of the time (lists that aren't grouped by session). */
  showDate?: boolean;
  /** Said instead of your line when you aren't on the scoreboard. */
  missing?: string;
  /** Teammates you were playing with on purpose, named even if they aren't friends in the app. */
  regulars?: GPlayer[];
};

/** One game in a list: score, your line, who you played with, MMR. The whole row opens the detail sheet. */
export default function GameRow({ view, colorOf, isPB, onClick, showDate, missing = "Not in this game", regulars = [] }: Props) {
  const { me, win, goalsFor, goalsAgainst, mates, teamSize, modeLabel, mmrChange, game } = view;
  const named = mates.map((p) => ({ p, color: colorOf?.(p) ?? null })).filter((x) => x.color || regulars.includes(x.p));
  const at = new Date(game.played_at);
  const withLine = teamSize === 1 ? null
    : named.length ? named.map((x) => x.p.player_name).join(", ")
    : mates.length ? "randoms" : null;

  return (
    <button
      onClick={onClick}
      className="grid w-full grid-cols-[3px_2.75rem_1fr_auto] items-center gap-3 rounded-lg bg-card py-2.5 pr-3 text-left transition-colors hover:bg-secondary/60 active:bg-secondary"
      aria-label={`${win ? "Win" : "Loss"} ${goalsFor} to ${goalsAgainst}, ${modeLabel}, ${format(at, "MMM d h:mm a")}`}
    >
      <span className={cn("h-9 self-center rounded-r-sm", win ? "bg-win" : "bg-loss")} aria-hidden />
      <span className="font-mono text-base">{goalsFor}–{goalsAgainst}</span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm">
          {me ? <span className="truncate">{me.goals}G {me.assists}A {me.saves}SV</span> : <span className="text-muted-foreground">{missing}</span>}
          {me?.is_mvp && <span className="text-2xs font-medium text-gold">MVP</span>}
          {isPB && <span className="text-2xs font-medium text-primary">PB</span>}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
          <span className="shrink-0">{modeLabel}</span>
          {withLine && (
            <>
              <span aria-hidden>·</span>
              {named.filter((x) => x.color).map((x, i) => <span key={i} className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: x.color! }} aria-hidden />)}
              <span className="truncate">{withLine}</span>
            </>
          )}
          <span aria-hidden>·</span>
          <span className="shrink-0">{showDate ? format(at, "MMM d") : format(at, "h:mm")}</span>
        </span>
      </span>
      <span className={cn("font-mono text-sm", mmrChange == null ? "text-subtle" : mmrChange >= 0 ? "text-win" : "text-loss")}>
        {mmrChange == null ? "–" : `${mmrChange >= 0 ? "+" : "−"}${Math.abs(mmrChange)}`}
      </span>
    </button>
  );
}
