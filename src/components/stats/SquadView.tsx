import { useMemo, useState } from "react";
import { ChevronRight, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { matchesTarget } from "@/lib/playerMatch";
import { summarize, teammates, type Row, type Teammate } from "@/lib/statsEngine";
import { Panel, Section, WinRate, pct } from "./parts";
import type { SquadFriend } from "./SquadDetail";

type Props = {
  rows: Row[];
  /** Every logged game, ignoring filters — used to find who you play with. */
  everyRows: Row[];
  friends: SquadFriend[];
  /** Open the page for you and this person. */
  onPick: (id: string) => void;
  /** Widen the filters to all time and every mode; omitted when already widest. */
  onShowAll?: () => void;
  /** Teammate ids the user has hidden from Squad. Hidden people count as randoms. */
  hidden?: string[];
  onHiddenChange?: (ids: string[]) => void;
};

export default function SquadView({ rows, everyRows, friends, onPick, onShowAll, hidden = [], onHiddenChange }: Props) {
  const [managing, setManaging] = useState(false);
  // People you've teamed with (friends, plus regulars who aren't friends yet),
  // found from every game so nobody vanishes just because of the filters.
  const everyone = useMemo(() => teammates(everyRows, friends), [everyRows, friends]);
  const people = useMemo(() => everyone.filter((p) => !hidden.includes(p.id)), [everyone, hidden]);
  const manage = onHiddenChange ? (
    <ManageSheet
      open={managing}
      onOpenChange={setManaging}
      people={everyone}
      hidden={hidden}
      onChange={onHiddenChange}
    />
  ) : null;
  const together = useMemo(() => {
    const out: Record<string, { games: number; wins: number }> = {};
    for (const f of people) {
      const hit = rows.filter((r) => r.mates.some((p) => matchesTarget(p, f.target)));
      out[f.id] = { games: hit.length, wins: hit.filter((r) => r.win).length };
    }
    return out;
  }, [rows, people]);
  const ordered = useMemo(
    () => [...people].sort((a, b) => together[b.id].games - together[a.id].games || b.games - a.games),
    [people, together]
  );

  if (!people.length) {
    if (everyone.length) {
      return (
        <Panel className="space-y-3 py-8 text-center text-sm text-muted-foreground">
          <p>You've hidden everyone you play with.</p>
          <button onClick={() => setManaging(true)} className="text-primary">Manage squad</button>
          {manage}
        </Panel>
      );
    }
    return (
      <Panel className="py-8 text-center text-sm text-muted-foreground">
        {friends.length
          ? "No games with your friends yet. Log a game you played together and it shows up here."
          : "Add friends, or keep logging games with the same teammates, to compare how you play together."}
      </Panel>
    );
  }

  return (
    <div className="space-y-3">
      <BestTeammates rows={rows} people={ordered} together={together} onPick={onPick} onShowAll={onShowAll} />
      {onHiddenChange && (
        <button onClick={() => setManaging(true)} className="flex h-10 items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden /> Choose who's listed{hidden.length > 0 && ` (${hidden.length} hidden)`}
        </button>
      )}
      {manage}
    </div>
  );
}

function BestTeammates({ rows, people, together, onPick, onShowAll }: {
  rows: Row[]; people: Teammate[]; together: Record<string, { games: number; wins: number }>;
  onPick: (id: string) => void; onShowAll?: () => void;
}) {
  const withRandoms = rows.filter((r) => r.teamSize > 1 && !people.some((f) => r.mates.some((p) => matchesTarget(p, f.target))));
  const solo = summarize(withRandoms);
  const played = people.filter((f) => together[f.id].games > 0)
    .sort((a, b) => together[b.id].wins / together[b.id].games - together[a.id].wins / together[a.id].games);
  const hidden = people.length - played.length;
  return (
    <Section title="Who you win with" aside="win rate together">
      <Panel className="divide-y divide-border p-0">
        {played.map((f, i) => {
          const t = together[f.id];
          return (
            <button key={f.id} onClick={() => onPick(f.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-secondary/50">
              <span className="w-4 font-mono text-2xs text-subtle">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">
                You + {f.label}
                {!f.isFriend && <span className="ml-1.5 text-2xs text-subtle">regular</span>}
              </span>
              <span className="font-mono text-2xs text-subtle">{t.wins}–{t.games - t.wins}</span>
              <WinRate wins={t.wins} games={t.games} className="w-10 text-right" />
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden />
            </button>
          );
        })}
        {withRandoms.length > 0 && (
          <div className="flex items-center gap-3 px-3 py-2.5 text-sm text-muted-foreground">
            <span className="w-4" />
            <span className="flex-1">With randoms</span>
            <span className="font-mono text-2xs text-subtle">{solo.wins}–{solo.games - solo.wins}</span>
            <span className="w-10 text-right font-mono">{pct(solo.winRate)}</span>
            <span className="w-3.5" />
          </div>
        )}
        {!played.length && <p className="px-3 py-6 text-center text-xs text-muted-foreground">No games with teammates in this range.</p>}
        {hidden > 0 && onShowAll && (
          <button onClick={onShowAll} className="w-full px-3 py-2.5 text-left text-xs text-muted-foreground hover:text-foreground">
            {hidden} more {hidden === 1 ? "teammate has" : "teammates have"} games outside these filters. <span className="text-primary">Show all</span>
          </button>
        )}
      </Panel>
    </Section>
  );
}

function ManageSheet({ open, onOpenChange, people, hidden, onChange }: {
  open: boolean; onOpenChange: (o: boolean) => void; people: Teammate[]; hidden: string[]; onChange: (ids: string[]) => void;
}) {
  const shown = people.filter((p) => !hidden.includes(p.id));
  const off = people.filter((p) => hidden.includes(p.id));
  const row = (p: Teammate, isHidden: boolean) => (
    <div key={p.id} className="flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className={cn("truncate text-sm", isHidden && "text-muted-foreground")}>{p.label}</div>
        <div className="text-2xs text-subtle">{p.games} {p.games === 1 ? "game" : "games"} together · {p.isFriend ? "friend" : "regular"}</div>
      </div>
      <button
        onClick={() => onChange(isHidden ? hidden.filter((id) => id !== p.id) : [...hidden, p.id])}
        className="flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs text-muted-foreground hover:text-foreground"
      >
        {isHidden ? <><Eye className="h-3.5 w-3.5" aria-hidden /> Show</> : <><EyeOff className="h-3.5 w-3.5" aria-hidden /> Hide</>}
      </button>
    </div>
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>Manage squad</SheetTitle>
          <SheetDescription>Hidden people count as randoms in your stats. Bring them back any time.</SheetDescription>
        </SheetHeader>
        <div className="mt-3 divide-y divide-border overflow-y-auto">
          {shown.map((p) => row(p, false))}
        </div>
        {off.length > 0 && (
          <>
            <div className="mt-4 text-xs text-muted-foreground">Hidden</div>
            <div className="divide-y divide-border">{off.map((p) => row(p, true))}</div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
