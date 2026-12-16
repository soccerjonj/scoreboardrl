import { useState } from "react";
import { ChevronRight, Trophy } from "lucide-react";
import { useTournamentSession } from "@/hooks/useTournamentSession";
import StartTournamentSheet from "./StartTournamentSheet";

/** Start a tournament from Home. While one is running, the banner above every page takes over. */
export default function TournamentBannerCard() {
  const { isActive } = useTournamentSession();
  const [starting, setStarting] = useState(false);
  if (isActive) return null;
  return (
    <>
      <button type="button" onClick={() => setStarting(true)} className="flex h-12 w-full items-center gap-3 rounded-xl border border-border bg-card px-4 text-left text-sm font-medium hover:bg-secondary">
        <Trophy aria-hidden className="h-4 w-4 text-muted-foreground" />
        <span className="flex-1">Start a tournament</span>
        <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground" />
      </button>
      <StartTournamentSheet open={starting} onOpenChange={setStarting} />
    </>
  );
}
