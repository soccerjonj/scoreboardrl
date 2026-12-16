import { useMemo, useState } from "react";
import { format } from "date-fns";
import { ArrowLeftRight, ChevronRight, Crown } from "lucide-react";
import GameSheet from "@/components/game/GameSheet";
import { averagesByMode, type GGame } from "@/lib/gameView";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import {
  dynamicLine, memberLine, squadConditions, squadRows, squadStats,
  type Row, type SquadMember, type Teammate,
} from "@/lib/statsEngine";
import { cn } from "@/lib/utils";
import CompareView from "./CompareView";
import { Locked, MEMBER_COLORS, MEMBER_TEXT, Panel, Section, WinRate, pct } from "./parts";

export type SquadFriend = { id: string; label: string; target: PlayerMatchTarget; avatarUrl?: string | null };

export type GameContext = {
  subject: PlayerMatchTarget;
  rlName: string | null;
  onGameChange?: (g: GGame) => void;
  onGameRemoved?: (id: string) => void;
  /** Loads a teammate's own games with the current filters applied. */
  loadTeammate?: (target: PlayerMatchTarget) => Promise<Row[]>;
};

type Props = {
  rows: Row[];
  members: Pick<Teammate, "id" | "label" | "target">[];
  /** Every logged game, ignoring filters. */
  everyRows: Row[];
  /** Lets "Recent games together" open the shared game detail sheet. */
  games?: GameContext;
};

/** Everything about how you and these teammates play together. */
export default function SquadDetail({ rows, members: friends, everyRows, games }: Props) {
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
  const conds = useMemo(() => squadConditions(sRows, members, names), [sRows, members, names]);
  const trio = members.length > 1; // or more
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
        <Locked title="Stats together" have={sRows.length} need={need} what="games together" />
        <p className="text-xs text-muted-foreground">Only games where you're all on the same team count.</p>
      </div>
    );
  }

  const dyn = dynamicLine(stats.roles, names);
  const lastCarriers = stats.carriers.slice(-10);
  const carryCounts = Object.fromEntries(keys.map((k) => [k, lastCarriers.filter((c) => c.key === k).length]));
  const topCarrier = keys.reduce((a, b) => (carryCounts[b] > carryCounts[a] ? b : a));

  return (
    <div className="space-y-6">
      <CompareView
        rows={sRows}
        allRows={rows}
        everyRows={everyRows}
        members={members}
        names={names}
        me={games?.subject}
        onOpenGame={games && ((id) => setOpenGame(recent.findIndex((r) => r.game.id === id)))}
        loadTeammate={games?.loadTeammate}
      />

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
          <div className="grid gap-2 text-center" style={{ gridTemplateColumns: `repeat(${keys.length}, minmax(0, 1fr))` }}>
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

      {/* Squad win conditions */}
      {conds.length > 0 && (
        <Section title="When you win together">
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
