import { useMemo, useState } from "react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import GameSheet from "@/components/game/GameSheet";
import { averagesByMode, type GGame } from "@/lib/gameView";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import type { Trophy } from "@/lib/playerCard";
import { getRankIcon } from "@/lib/rankIcons";
import { tierTextClass } from "@/lib/rankColors";

type Props = { trophies: Trophy[]; games: GGame[]; subject: PlayerMatchTarget; subjectLabel?: string; next?: string | null };

const dateOf = (at: number) => format(at, new Date(at).getFullYear() === new Date().getFullYear() ? "MMM d" : "MMM d, yyyy");

/** Best-ever numbers. Tapping one opens the game it happened in. */
export default function Trophies({ trophies, games, subject, subjectLabel, next }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const averages = useMemo(() => averagesByMode(games, subject), [games, subject]);

  return (
    <section>
      <h2 className="mb-2.5 text-base font-semibold">Trophies</h2>
      <div className="grid grid-cols-2 gap-2">
        {trophies.map((t) => {
          const i = t.gameId ? games.findIndex((g) => g.id === t.gameId) : -1;
          const body = (
            <>
              <span className={cn("col-span-2 flex h-[30px] items-center gap-1.5 font-semibold", t.tier ? cn("text-base", tierTextClass(t.tier)) : "font-mono text-[26px] text-gold")}>
                {t.tier && <img src={getRankIcon(t.tier)} alt="" className="h-7 w-7 object-contain" />}
                {t.value}
              </span>
              <span className="text-[13px]">{t.label}</span>
              {t.at && <span className="text-xs text-muted-foreground">{dateOf(t.at)}</span>}
            </>
          );
          const box = "grid grid-cols-[1fr_auto] items-end gap-x-2 rounded-[10px] border border-border bg-card px-3 py-2.5 text-left";
          return i >= 0
            ? <button key={t.id} type="button" onClick={() => setOpen(i)} className={cn(box, "hover:bg-secondary active:scale-[0.98]")}>{body}</button>
            : <div key={t.id} className={box}>{body}</div>;
        })}
        {!trophies.length && ["best score", "most goals", "most saves", "win streak"].map((label) => (
          <div key={label} className="rounded-[10px] border border-dashed border-border px-3 py-2.5">
            <span className="block font-mono text-[26px] font-semibold leading-[30px] text-subtle">–</span>
            <span className="text-[13px] text-muted-foreground">{label}</span>
          </div>
        ))}
      </div>
      {next && <p className="mt-2.5 text-[13px] text-muted-foreground"><span className="font-semibold text-foreground">Next:</span> {next}</p>}
      <GameSheet games={games} index={open} onIndexChange={setOpen} subject={subject} subjectLabel={subjectLabel} averages={averages} readOnly />
    </section>
  );
}
