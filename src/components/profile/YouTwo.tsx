import { useMemo } from "react";
import { Link } from "react-router-dom";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { compareSquad, tally } from "@/lib/compare";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import { dynamicLine, squadRows, squadStats, type Row } from "@/lib/statsEngine";
import { togetherPath } from "@/lib/together";
import { Face } from "./PlaysWith";

type Props = {
  /** Your games from your own seat, oldest first. */
  rows: Row[];
  title: string;
  you: { name: string; avatarUrl: string | null };
  them: { userId: string; name: string; avatarUrl: string | null; target: PlayerMatchTarget };
};

const COMPARE_GAMES = 3;

/** How you and this player do on the same team. */
export default function YouTwo({ rows, title, you, them }: Props) {
  const data = useMemo(() => {
    const member = { key: "them", target: them.target };
    const together = squadRows(rows, [member]);
    if (!together.length) return null;
    const s = squadStats(together, [member]);
    const enough = together.length >= COMPARE_GAMES;
    return { s, line: enough ? dynamicLine(s.roles, { them: them.name }) : null, led: enough ? tally(compareSquad(together, [member]), 2) : null };
  }, [rows, them.target, them.name]);

  if (!data) return null;
  const { s, line, led } = data;
  return (
    <section>
      <div className="mb-2.5 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">You two</h2>
        <span className="text-xs text-muted-foreground">{title}</span>
      </div>
      <div className="space-y-3 rounded-xl border border-border bg-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex">
            <Face name={you.name} url={you.avatarUrl} className="h-11 w-11 ring-2 ring-card" />
            <Face name={them.name} url={them.avatarUrl} className="-ml-2.5 h-11 w-11 ring-2 ring-card" />
          </div>
          <p className="text-right">
            <span className="font-mono text-3xl font-semibold leading-none">{s.wins}–{s.games - s.wins}</span>
            <span className="block text-xs text-muted-foreground">on the same team</span>
          </p>
        </div>
        {line && <p className="text-sm">{line}</p>}
        {led && led[0] + led[1] > 0 && (
          <div>
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="text-primary">You lead {led[0]} {led[0] === 1 ? "stat" : "stats"}</span>
              <span className="text-tier-platinum">They lead {led[1]}</span>
            </div>
            <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full">
              {led[0] > 0 && <span className="bg-primary" style={{ flex: led[0] }} />}
              {led[1] > 0 && <span className="bg-tier-platinum" style={{ flex: led[1] }} />}
            </div>
          </div>
        )}
        <Link to={togetherPath([them.userId])} className={cn(buttonVariants({ size: "lg" }), "w-full")}>Compare everything</Link>
      </div>
    </section>
  );
}
