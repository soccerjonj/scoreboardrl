import { Input } from "@/components/ui/input";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

interface PlayerStat {
  name: string;
  team: "blue" | "orange";
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  damage: number;
  is_mvp: boolean;
}

interface PlayerStatsEditorProps {
  players: PlayerStat[];
  onChange: (players: PlayerStat[]) => void;
  userRlName?: string | null;
  /** When true, replaces the "shots" field with a "damage" field (Dropshot mode) */
  showDamage?: boolean;
}

const PlayerStatsEditor = ({ players, onChange, userRlName, showDamage = false }: PlayerStatsEditorProps) => {
  const updatePlayer = (index: number, field: keyof PlayerStat, value: unknown) => {
    const updated = [...players];
    updated[index] = { ...updated[index], [field]: value };
    onChange(updated);
  };

  const cols: Array<{ key: keyof PlayerStat; label: string }> = [
    { key: "score", label: "Score" },
    { key: "goals", label: "Goals" },
    { key: "assists", label: "Assists" },
    { key: "saves", label: "Saves" },
    showDamage ? { key: "damage", label: "Damage" } : { key: "shots", label: "Shots" },
  ];

  const renderTeam = (team: "blue" | "orange") => {
    const members = players.filter((p) => p.team === team);
    if (members.length === 0) return null;
    const goals = members.reduce((s, p) => s + (p.goals || 0), 0);

    return (
      <section className="rounded-xl border border-border overflow-hidden">
        <header className="flex items-center justify-between px-3 h-9 bg-secondary border-b border-border">
          <span className="flex items-center gap-2 text-xs font-semibold">
            <span className={cn("w-2 h-2 rounded-full", team === "blue" ? "bg-team-blue" : "bg-team-orange")} />
            {team === "blue" ? "Blue" : "Orange"}
          </span>
          <span className="font-mono text-sm font-semibold tabular-nums">{goals}</span>
        </header>

        <div className="divide-y divide-border">
          {members.map((player) => {
            const i = players.indexOf(player);
            const isUser = !!userRlName && player.name.trim().toLowerCase() === userRlName.trim().toLowerCase();

            return (
              <div key={i} className={cn("p-3 space-y-2", isUser && "bg-primary/[0.06]")}>
                <div className="flex items-center gap-2">
                  <Input
                    value={player.name}
                    onChange={(e) => updatePlayer(i, "name", e.target.value)}
                    className={cn("h-11 flex-1 min-w-0 font-medium", isUser && "border-primary/50")}
                    placeholder="Player name"
                    aria-label="Player name"
                  />
                  {isUser && <span className="text-2xs font-semibold text-primary shrink-0">YOU</span>}
                  <button
                    type="button"
                    onClick={() => updatePlayer(i, "is_mvp", !player.is_mvp)}
                    className={cn(
                      "h-11 w-11 shrink-0 flex items-center justify-center rounded-md border transition-colors active:scale-95",
                      player.is_mvp ? "border-gold/50 bg-gold/10 text-gold" : "border-border text-subtle hover:text-muted-foreground"
                    )}
                    aria-pressed={player.is_mvp}
                    aria-label={player.is_mvp ? "MVP (tap to unset)" : "Mark as MVP"}
                  >
                    <Star className={cn("w-5 h-5", player.is_mvp && "fill-current")} />
                  </button>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {cols.map((col) => (
                    <label key={col.key} className="block">
                      <span className="block text-2xs text-muted-foreground text-center mb-1">{col.label}</span>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={(player[col.key] as number) ?? 0}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => updatePlayer(i, col.key, parseInt(e.target.value) || 0)}
                        className="h-11 px-1 text-center font-mono tabular-nums text-base md:text-sm"
                      />
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Check the numbers against your photo. Tap the star for MVP.</p>
      {renderTeam("blue")}
      {renderTeam("orange")}
    </div>
  );
};

export default PlayerStatsEditor;
