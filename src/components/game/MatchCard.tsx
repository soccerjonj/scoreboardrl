import { Star, Plus, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CarryMeter } from "@/components/game/CarryMeter";
import { cn } from "@/lib/utils";

export interface MatchCardPlayer {
  name: string;
  team: "blue" | "orange";
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  is_mvp: boolean;
}

interface MatchCardProps {
  result: "win" | "loss";
  modeLabel: string;
  typeLabel: string;
  players: MatchCardPlayer[];
  meName: string | null;
  mmr: number | null;
  mmrChange: number | null;
  contribution: number | null;
  teamSize: number;
  onLogNext: () => void;
  onDone: () => void;
}

/** Post-save summary: the "receipt" for a logged game, with a fast path to log the next one. */
const MatchCard = ({
  result, modeLabel, typeLabel, players, meName, mmr, mmrChange, contribution, teamSize, onLogNext, onDone,
}: MatchCardProps) => {
  const norm = (s: string) => s.trim().toLowerCase();
  const me = meName ? players.find((p) => norm(p.name) === norm(meName)) : undefined;
  const myTeam = me?.team ?? "blue";
  const goalsFor = players.filter((p) => p.team === myTeam).reduce((s, p) => s + p.goals, 0);
  const goalsAgainst = players.filter((p) => p.team !== myTeam).reduce((s, p) => s + p.goals, 0);
  const win = result === "win";

  const line: Array<[string, number]> = me
    ? [["Score", me.score], ["Goals", me.goals], ["Assists", me.assists], ["Saves", me.saves], ["Shots", me.shots]]
    : [];

  return (
    <div className="space-y-4 animate-scale-in">
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className={cn("h-1", win ? "bg-win" : "bg-loss")} />
        <div className="p-5 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">{modeLabel} · {typeLabel} · Saved</p>
              <p className={cn("text-5xl font-semibold tracking-tight mt-1", win ? "text-win" : "text-loss")}>
                {win ? "Win" : "Loss"}
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-3xl font-semibold tabular-nums leading-none">
                {goalsFor}<span className="text-muted-foreground mx-1">–</span>{goalsAgainst}
              </p>
              {mmrChange !== null && (
                <p className={cn("font-mono text-sm tabular-nums mt-2", mmrChange >= 0 ? "text-win" : "text-loss")}>
                  {mmrChange >= 0 ? "+" : ""}{mmrChange} MMR{mmr !== null && <span className="text-muted-foreground"> · {mmr}</span>}
                </p>
              )}
            </div>
          </div>

          {me && (
            <>
              <div className="grid grid-cols-5 gap-1 rounded-xl bg-secondary p-3">
                {line.map(([label, value]) => (
                  <div key={label} className="text-center">
                    <p className="font-mono text-xl font-semibold tabular-nums">{value}</p>
                    <p className="text-2xs text-muted-foreground mt-0.5">{label}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-medium truncate">{me.name}</span>
                  {me.is_mvp && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 text-gold px-2 py-0.5 text-2xs font-semibold">
                      <Star className="w-3 h-3 fill-current" /> MVP
                    </span>
                  )}
                </div>
                {contribution !== null && teamSize > 1 && (
                  <CarryMeter score={contribution} teamSize={teamSize} size="sm" />
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <Button size="lg" className="w-full" onClick={onLogNext}>
        <Plus className="w-5 h-5" /> Log next game
      </Button>
      <Button variant="ghost" className="w-full" onClick={onDone}>
        Done <ArrowRight className="w-4 h-4" />
      </Button>
    </div>
  );
};

export default MatchCard;
