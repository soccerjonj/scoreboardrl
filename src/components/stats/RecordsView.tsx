import { useMemo } from "react";
import { format } from "date-fns";
import { Flame, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { records, type Row } from "@/lib/statsEngine";
import { Panel, Section } from "./parts";

const UNIT: Record<string, string> = {
  "Win streak": "wins in a row",
  "MVP streak": "MVPs in a row",
  "Best session": "MMR in one session",
  "Biggest win": "goal margin",
};

export default function RecordsView({ rows, title = "Personal bests" }: { rows: Row[]; title?: string }) {
  const recs = useMemo(() => records(rows), [rows]);
  // A record set in the most recent session (last 3h of play) gets flagged as new.
  const lastAt = rows[rows.length - 1]?.at ?? 0;
  const isNew = (at?: number) => !!at && lastAt - at < 3 * 3600_000 && Date.now() - lastAt < 7 * 864e5;
  const current = useMemo(() => {
    let w = 0;
    for (let i = rows.length - 1; i >= 0 && rows[i].win; i--) w++;
    return w;
  }, [rows]);

  if (!recs.length) {
    return <Panel className="py-8 text-center text-sm text-muted-foreground">Log a few games to start setting records.</Panel>;
  }
  const [hero, ...rest] = recs;

  return (
    <div className="space-y-5">
      {current >= 3 && (
        <Panel tone="win" className="flex items-center gap-2 text-sm">
          <Flame className="h-4 w-4 text-win" aria-hidden />
          <span>You're on a <span className="font-mono text-win">{current}</span>-game win streak</span>
        </Panel>
      )}
      <Panel tone="gold">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs text-gold"><Trophy className="h-3.5 w-3.5" aria-hidden />{hero.label}</span>
          {isNew(hero.at) && <span className="rounded-full bg-primary px-2 py-0.5 text-2xs font-medium text-primary-foreground">New</span>}
        </div>
        <div className="mt-1 font-mono text-3xl font-medium">{hero.value.toLocaleString()}</div>
        {hero.at && <div className="text-2xs text-muted-foreground">{format(hero.at, "MMM d, yyyy")}</div>}
      </Panel>
      <Section title={title}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rest.map((r) => (
            <Panel key={r.label} className={cn("p-2.5", isNew(r.at) && "border-primary/50")}>
              <div className="flex items-center justify-between text-2xs text-muted-foreground">
                <span>{r.label}</span>
                {isNew(r.at) && <span className="text-primary">New</span>}
              </div>
              <div className={cn("mt-0.5 font-mono text-lg", r.label.includes("streak") && "text-win", r.label === "MVP streak" && "text-gold")}>
                {r.label === "Best session" ? `+${r.value}` : r.value.toLocaleString()}
              </div>
              <div className="text-2xs text-subtle">
                {r.at ? format(r.at, "MMM d") : ""}{UNIT[r.label] ? `${r.at ? " · " : ""}${UNIT[r.label]}` : ""}
              </div>
            </Panel>
          ))}
        </div>
      </Section>
    </div>
  );
}
