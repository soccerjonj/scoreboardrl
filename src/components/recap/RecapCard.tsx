import { useMemo, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { buildSessionRecap } from "@/lib/sessionRecap";
import type { GGame } from "@/lib/gameView";
import type { PlayerMatchTarget } from "@/lib/playerMatch";

const DISMISSED = "session_summary_dismissed_game_id";
const SHOW_FOR_MS = 24 * 60 * 60 * 1000;

/** On Home until the next day, or until it's dismissed. Older sessions open from Games. */
export default function RecapCard({ games, subject, onOpen }: { games: GGame[]; subject: PlayerMatchTarget; onOpen: (gameId: string) => void }) {
  const latest = games[0]?.id ?? null;
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED));
  const recap = useMemo(() => (latest ? buildSessionRecap(games, latest, subject) : null), [games, latest, subject]);

  if (!recap || dismissed === latest || Date.now() - new Date(recap.endAt).getTime() > SHOW_FOR_MS) return null;
  return (
    <div className="flex items-stretch rounded-xl border border-border bg-card">
      <button type="button" onClick={() => onOpen(latest!)} className="flex min-w-0 flex-1 items-center gap-3 rounded-l-xl py-3 pl-4 pr-2 text-left hover:bg-secondary">
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground">Session recap · <span className="font-mono">{recap.wins}–{recap.losses}</span></span>
          <span className="mt-0.5 block truncate text-sm font-semibold">{recap.headline}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      <button type="button" aria-label="Hide this recap" onClick={() => { localStorage.setItem(DISMISSED, latest!); setDismissed(latest); }}
        className="flex w-11 shrink-0 items-center justify-center rounded-r-xl border-l border-border text-muted-foreground hover:text-foreground">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
