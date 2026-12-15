import { useMemo, useState } from "react";
import GameSheet from "@/components/game/GameSheet";
import { averagesByMode, type GGame } from "@/lib/gameView";
import { format } from "date-fns";
import { ArrowLeftRight, Check, ChevronRight, Crown, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { matchesTarget, type PlayerMatchTarget } from "@/lib/playerMatch";
import {
  dynamicLine, lineups, memberLine, squadConditions, squadRows, squadStats, summarize, teammates,
  type Row, type SquadMember, type StatKey, type Teammate,
} from "@/lib/statsEngine";
import { Locked, MEMBER_COLORS, MEMBER_TEXT, Panel, Section, WinRate, fmt, pct } from "./parts";

export type SquadFriend = { id: string; label: string; target: PlayerMatchTarget };

type Props = {
  rows: Row[];
  /** Every logged game, ignoring filters — used to find who you play with. */
  everyRows: Row[];
  friends: SquadFriend[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  /** Widen the filters to all time and every mode; omitted when already widest. */
  onShowAll?: () => void;
  /** Teammate ids the user has hidden from Squad. Hidden people count as randoms. */
  hidden?: string[];
  onHiddenChange?: (ids: string[]) => void;
  /** Lets "Recent games together" open the shared game detail sheet. */
  games?: GameContext;
};

export type GameContext = {
  subject: PlayerMatchTarget;
  rlName: string | null;
  onGameChange?: (g: GGame) => void;
  onGameRemoved?: (id: string) => void;
};

const H2H: Array<{ key: StatKey | "mvpRate"; label: string; digits: number }> = [
  { key: "score", label: "Score", digits: 0 },
  { key: "goals", label: "Goals", digits: 2 },
  { key: "assists", label: "Assists", digits: 2 },
  { key: "saves", label: "Saves", digits: 2 },
  { key: "shots", label: "Shots", digits: 2 },
  { key: "mvpRate", label: "MVP", digits: 0 },
];

export default function SquadView({ rows, everyRows, friends, selected, onSelect, onShowAll, hidden = [], onHiddenChange, games }: Props) {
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
      onChange={(ids) => {
        onHiddenChange(ids);
        if (selected.some((id) => ids.includes(id))) onSelect(selected.filter((id) => !ids.includes(id)));
      }}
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

  const toggle = (id: string) => {
    if (selected.includes(id)) onSelect(selected.filter((x) => x !== id));
    else onSelect(selected.length >= 2 ? [selected[1], id] : [...selected, id]);
  };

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

  const members = selected.map((id) => people.find((f) => f.id === id)).filter(Boolean) as Teammate[];

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {onHiddenChange && (
            <button
              onClick={() => setManaging(true)}
              className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground"
              aria-label="Manage who appears in Squad"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          {ordered.map((f) => {
            const i = selected.indexOf(f.id);
            const on = i >= 0;
            return (
              <button
                key={f.id}
                onClick={() => toggle(f.id)}
                aria-pressed={on}
                className={cn(
                  "flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  on ? cn(MEMBER_TEXT[i + 1], "border-current") : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {on && <Check className="h-3 w-3" aria-hidden />}
                {f.label}
                <span className="font-mono text-2xs opacity-70">{together[f.id].games}</span>
              </button>
            );
          })}
        </div>
        <p className="text-2xs text-muted-foreground">
          Pick one teammate for duo stats, or two for your trio.
          {hidden.length > 0 && <> {hidden.length} hidden.</>}
        </p>
      </div>
      {manage}

      {members.length === 0 ? (
        <BestTeammates rows={rows} people={ordered} together={together} onPick={(id) => onSelect([id])} onShowAll={onShowAll} />
      ) : (
        <>
          {onShowAll && members.some((m) => together[m.id].games < m.games) && (
            <button onClick={onShowAll} className="w-full rounded-lg border border-dashed border-border px-3 py-2 text-left text-2xs text-muted-foreground hover:text-foreground">
              The filters hide some of your games together. <span className="text-primary">Show all time, every mode</span>
            </button>
          )}
          <SquadDetail rows={rows} members={members} everyRows={everyRows} games={games} />
        </>
      )}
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
            </button>
          );
        })}
        {withRandoms.length > 0 && (
          <div className="flex items-center gap-3 px-3 py-2.5 text-sm text-muted-foreground">
            <span className="w-4" />
            <span className="flex-1">With randoms</span>
            <span className="font-mono text-2xs text-subtle">{solo.wins}–{solo.games - solo.wins}</span>
            <span className="w-10 text-right font-mono">{pct(solo.winRate)}</span>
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

function SquadDetail({ rows, members: friends, everyRows, games }: { rows: Row[]; members: Teammate[]; everyRows: Row[]; games?: GameContext }) {
  const [openGame, setOpenGame] = useState<number | null>(null);
  const [recentCount, setRecentCount] = useState(8);
  const members: SquadMember[] = useMemo(() => friends.map((f) => ({ key: f.id, target: f.target })), [friends]);
  const names = useMemo(() => Object.fromEntries(friends.map((f) => [f.id, f.label])), [friends]);
  const keys = ["me", ...members.map((m) => m.key)];
  const label = (k: string) => (k === "me" ? "You" : names[k]);
  const color = (k: string) => MEMBER_COLORS[keys.indexOf(k)];
  const textColor = (k: string) => MEMBER_TEXT[keys.indexOf(k)];

  const sRows = useMemo(() => squadRows(rows, members), [rows, members]);
  const stats = useMemo(() => squadStats(sRows, members), [sRows, members]);
  const lu = useMemo(() => lineups(rows.filter((r) => r.teamSize >= members.length + 1), members), [rows, members]);
  const conds = useMemo(() => squadConditions(sRows, members, names), [sRows, members, names]);
  const trio = members.length === 2;
  const need = 5;
  const recent = useMemo(() => [...sRows].reverse(), [sRows]);
  const recentGames = useMemo(() => recent.map((r) => r.game as unknown as GGame), [recent]);
  const averages = useMemo(
    () => (games ? averagesByMode(everyRows.map((r) => r.game as unknown as GGame), games.subject) : {}),
    [everyRows, games]
  );

  if (sRows.length < need) {
    return (
      <div className="space-y-3">
        <Locked title={trio ? "Trio stats" : "Duo stats"} have={sRows.length} need={need} what={trio ? "games as a trio" : "games together"} />
        <p className="text-xs text-muted-foreground">Only games where {trio ? "all three of you are" : "you're both"} linked on the same team count.</p>
      </div>
    );
  }

  const without = lu[lu.length - 1];
  const dyn = dynamicLine(stats.roles, names);
  const lastCarriers = stats.carriers.slice(-10);
  const carryCounts = Object.fromEntries(keys.map((k) => [k, lastCarriers.filter((c) => c.key === k).length]));
  const topCarrier = keys.reduce((a, b) => (carryCounts[b] > carryCounts[a] ? b : a));
  const perGame = (k: string, stat: StatKey | "mvpRate") => stats.perGame[k][stat];

  return (
    <div className="space-y-6">
      {/* Record */}
      <Panel className="text-center">
        <div className="flex items-center justify-center gap-1.5 text-xs">
          {keys.map((k, i) => (
            <span key={k} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-subtle">+</span>}
              <span className={cn("font-medium", textColor(k))}>{label(k)}</span>
            </span>
          ))}
        </div>
        <div className="mt-1 font-mono text-2xl font-medium">
          {stats.wins}–{stats.games - stats.wins} <WinRate wins={stats.wins} games={stats.games} className="text-base" />
        </div>
        <div className="text-2xs text-muted-foreground">
          {stats.games} games {trio ? "as a trio" : "together"}
          {without.games >= 3 && <> · you without {trio ? "them" : names[members[0].key]}: {pct(without.winRate)}</>}
        </div>
      </Panel>

      {/* Head to head */}
      <Section title="Head to head" aside="per game">
        <Panel className="space-y-2.5">
          {trio ? (
            H2H.map((h) => {
              const vals = keys.map((k) => perGame(k, h.key));
              const max = Math.max(...vals, 0.01);
              return (
                <div key={h.key} className="grid grid-cols-[3.25rem_1fr] items-center gap-2 text-2xs">
                  <span className="text-muted-foreground">{h.label}</span>
                  <div className="space-y-0.5">
                    {keys.map((k, i) => (
                      <div key={k} className="flex items-center gap-1.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                          <div className="h-full rounded-full" style={{ width: `${(vals[i] / max) * 100}%`, background: color(k) }} />
                        </div>
                        <span className={cn("w-9 text-right font-mono", vals[i] === max && "text-foreground")}>
                          {h.key === "mvpRate" ? pct(vals[i]) : fmt(vals[i], h.digits)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <>
              <div className="flex justify-between text-2xs">
                <span className="font-medium text-primary">You</span>
                <span className={cn("font-medium", textColor(keys[1]))}>{label(keys[1])}</span>
              </div>
              {H2H.map((h) => {
                const a = perGame("me", h.key), b = perGame(keys[1], h.key);
                const max = Math.max(a, b, 0.01);
                const f = (v: number) => (h.key === "mvpRate" ? pct(v) : fmt(v, h.digits));
                return (
                  <div key={h.key} className="grid grid-cols-[2.5rem_1fr_3.5rem_1fr_2.5rem] items-center gap-1.5 text-2xs">
                    <span className={cn("font-mono", a > b ? "text-foreground" : "text-muted-foreground")}>{f(a)}</span>
                    <div className="flex h-1.5 justify-end overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(a / max) * 100}%` }} />
                    </div>
                    <span className="text-center text-muted-foreground">{h.label}</span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full" style={{ width: `${(b / max) * 100}%`, background: color(keys[1]) }} />
                    </div>
                    <span className={cn("text-right font-mono", b > a ? "text-foreground" : "text-muted-foreground")}>{f(b)}</span>
                  </div>
                );
              })}
            </>
          )}
        </Panel>
      </Section>

      {dyn && (
        <Panel tone="platinum" className="flex gap-2 text-sm">
          <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-tier-platinum" aria-hidden />
          <div>
            <div className="text-2xs text-tier-platinum">Your dynamic</div>
            <div>{dyn}</div>
          </div>
        </Panel>
      )}

      {/* Roles + share */}
      <Section title="Share of the team" aside="all games together">
        <Panel className="space-y-2.5">
          <div className={cn("grid gap-2 text-center", trio ? "grid-cols-3" : "grid-cols-2")}>
            {keys.map((k) => (
              <div key={k}>
                <div className={cn("text-xs font-medium", textColor(k))}>{label(k)}</div>
                <div className="text-2xs text-muted-foreground">{stats.roles[k]}</div>
              </div>
            ))}
          </div>
          {(["goals", "assists", "saves", "shots"] as const).map((s) => {
            const parts = keys.map((k) => stats.share[k][s]);
            const rest = Math.max(0, 1 - parts.reduce((a, b) => a + b, 0));
            return (
              <div key={s} className="grid grid-cols-[3.25rem_1fr] items-center gap-2 text-2xs">
                <span className="capitalize text-muted-foreground">{s}</span>
                <div className="flex h-2.5 gap-px overflow-hidden rounded-full" title={keys.map((k, i) => `${label(k)} ${pct(parts[i])}`).join(" · ")}>
                  {parts.map((p, i) => <div key={i} style={{ flex: p || 0.0001, background: color(keys[i]) }} />)}
                  {rest > 0.01 && <div style={{ flex: rest, background: "hsl(var(--border))" }} />}
                </div>
              </div>
            );
          })}
          {stats.games > 0 && sRows.some((r) => r.teamSize > keys.length) && (
            <p className="text-2xs text-subtle">Grey is your other teammate.</p>
          )}
        </Panel>
      </Section>

      {/* Carriers */}
      <Section title="Top scorer, last 10" aside={<><Crown className="mr-0.5 inline h-3 w-3 text-gold" aria-hidden />{label(topCarrier)} {carryCounts[topCarrier]} of {lastCarriers.length}</>}>
        <Panel>
          <div className="flex gap-1">
            {lastCarriers.map((c, i) => (
              <div key={i} className="h-4 flex-1 rounded-sm" style={{ background: color(c.key) }} title={label(c.key)} />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-2xs text-subtle"><span>Older</span><span>Latest</span></div>
        </Panel>
      </Section>

      {/* Lineups */}
      {lu.filter((l) => l.games > 0).length > 1 && (
        <Section title="Lineups" aside="win rate">
          <Panel className="space-y-2 text-xs">
            {lu.filter((l) => l.games > 0).map((l) => (
              <div key={l.members.join("+") || "none"} className="flex items-center justify-between gap-2">
                <span>
                  <span className="text-primary">You</span>
                  {l.members.map((k) => <span key={k}> + <span className={textColor(k)}>{label(k)}</span></span>)}
                  {l.members.length < members.length && <span className="text-muted-foreground"> + {l.members.length ? "random" : "randoms"}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-2xs text-subtle">{l.wins}–{l.games - l.wins}</span>
                  <WinRate wins={l.wins} games={l.games} className="w-9 text-right" />
                </span>
              </div>
            ))}
          </Panel>
        </Section>
      )}

      {/* Squad win conditions */}
      {conds.length > 0 && (
        <Section title={trio ? "When you win as a trio" : "When you win together"}>
          <Panel className="space-y-2 text-xs">
            {conds.map((c) => (
              <div key={c.label} className="flex items-center justify-between gap-2">
                <span>{c.label}</span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-2xs text-subtle">{c.wins}–{c.games - c.wins}</span>
                  <WinRate wins={c.wins} games={c.games} className="w-9 text-right" />
                </span>
              </div>
            ))}
          </Panel>
        </Section>
      )}

      {/* Recent games */}
      <Section title="Recent games together">
        <div className="space-y-1">
          {recent.slice(0, recentCount).map((r, gi) => {
            const lines = keys.map((k) => ({ k, line: memberLine(r, k === "me" ? "me" : members.find((m) => m.key === k)!) }));
            const top = lines.reduce((a, b) => ((b.line?.score ?? 0) > (a.line?.score ?? 0) ? b : a));
            return (
              <button
                key={r.game.id}
                onClick={() => setOpenGame(gi)}
                disabled={!games}
                className={cn("flex w-full items-center gap-3 rounded-r-lg border-l-[3px] bg-card px-3 py-2.5 text-left text-xs transition-colors enabled:hover:bg-secondary/60", r.win ? "border-win" : "border-loss")}
              >
                <div className="w-14 shrink-0">
                  <div className="font-mono">{r.goalsFor}–{r.goalsAgainst}</div>
                  <div className="text-2xs text-subtle">{format(r.at, "MMM d")}</div>
                </div>
                <div className="flex flex-1 flex-wrap justify-end gap-x-3 gap-y-0.5">
                  {lines.map(({ k, line }) => (
                    <span key={k} className="flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color(k) }} aria-hidden />
                      <span className="sr-only">{label(k)}</span>
                      <span className={cn("font-mono", k === top.k ? "text-foreground" : "text-muted-foreground")}>{line?.score ?? "–"}</span>
                      {line && !trio && <span className="text-2xs text-subtle">{line.goals}G {line.assists}A {line.saves}S</span>}
                    </span>
                  ))}
                </div>
                {games && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden />}
              </button>
            );
          })}
        </div>
        {recent.length > recentCount && (
          <button onClick={() => setRecentCount((n) => n + 10)} className="mt-2 h-10 w-full rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground">
            Show more ({recent.length - recentCount} left)
          </button>
        )}
      </Section>
      {games && (
        <GameSheet
          games={recentGames}
          index={openGame}
          onIndexChange={setOpenGame}
          subject={games.subject}
          averages={averages}
          rlName={games.rlName}
          onGameChange={games.onGameChange}
          onGameRemoved={games.onGameRemoved}
        />
      )}
    </div>
  );
}
