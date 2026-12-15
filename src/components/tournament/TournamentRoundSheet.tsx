import { useNavigate } from "react-router-dom";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Trophy, ChevronRight, Check, X, Zap, Loader2 } from "lucide-react";
import { ROUND_LABELS, ROUND_ORDER, RoundKey, LinkGameResult } from "@/hooks/useTournamentSession";
import BracketTree, { RoundResult } from "./BracketTree";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  linkResult: LinkGameResult | null;
  bracketRounds: RoundResult[];
  outcome?: string | null;
  /** What the game was saved as, so a misread photo can be corrected here. */
  loggedResult?: "win" | "loss";
  onFixResult?: () => void;
  fixing?: boolean;
}

export default function TournamentRoundSheet({
  open,
  onOpenChange,
  linkResult,
  bracketRounds,
  outcome,
  loggedResult,
  onFixResult,
  fixing = false,
}: Props) {
  const navigate = useNavigate();

  if (!linkResult) return null;

  const currentRound = linkResult.action === "advanced" ? linkResult.nextRound : linkResult.action === "bo3_continue" ? linkResult.round : null;

  const isChampion = linkResult.action === "champion";
  const isEliminated = linkResult.action === "eliminated";
  const isAdvanced = linkResult.action === "advanced";
  const isBo3Continue = linkResult.action === "bo3_continue";

  const handleDone = () => {
    onOpenChange(false);
    navigate("/dashboard");
  };

  // We're already on the log page; closing the sheet clears it for the next
  // game, or shows the finished run if this was the last one.
  const handleLogNext = () => onOpenChange(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl pb-10">
        <SheetHeader className="mb-4">
          <SheetTitle className="flex items-center gap-2">
            {isChampion && <Trophy className="w-5 h-5 text-gold" />}
            {isChampion ? "Tournament Champion!" : "Round Result"}
          </SheetTitle>
        </SheetHeader>

        {/* Result banner */}
        <div className={cn(
          "rounded-xl px-4 py-3 mb-5 flex items-center gap-3",
          isChampion && "bg-gold/10 border border-gold/30",
          isEliminated && "bg-loss/10 border border-loss/20",
          isAdvanced && "bg-win/10 border border-win/20",
          isBo3Continue && "bg-primary/10 border border-primary/20",
        )}>
          {isChampion && (
            <>
              <Trophy className="w-5 h-5 text-gold shrink-0" />
              <div>
                <p className="font-display font-bold text-gold">Champion!</p>
                <p className="text-xs text-muted-foreground">You won the tournament</p>
              </div>
            </>
          )}
          {isEliminated && (
            <>
              <X className="w-5 h-5 text-loss shrink-0" />
              <div>
                <p className="font-display font-bold text-loss">Eliminated</p>
                <p className="text-xs text-muted-foreground">
                  In {ROUND_LABELS[linkResult.round]}
                </p>
              </div>
            </>
          )}
          {isAdvanced && (
            <>
              <Check className="w-5 h-5 text-win shrink-0" />
              <div>
                <p className="font-display font-bold text-win">WIN — Advancing!</p>
                <p className="text-xs text-muted-foreground">
                  Next up: {ROUND_LABELS[linkResult.nextRound]}
                </p>
              </div>
            </>
          )}
          {isBo3Continue && (
            <>
              <Zap className="w-5 h-5 text-primary shrink-0" />
              <div>
                <p className="font-display font-bold text-primary">
                  Series {linkResult.wins} – {linkResult.losses}
                </p>
                <p className="text-xs text-muted-foreground">
                  {ROUND_LABELS[linkResult.round]} continues — log next game
                </p>
              </div>
            </>
          )}
        </div>

        {/* Mini bracket */}
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
            Your Bracket
          </p>
          <BracketTree rounds={bracketRounds} outcome={outcome} currentRound={currentRound} />
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          {isBo3Continue ? (
            <>
              <Button variant="outline" className="flex-1" onClick={handleDone}>
                Dashboard
              </Button>
              <Button variant="hero" className="flex-1 gap-1.5" onClick={handleLogNext}>
                Log Next Game <ChevronRight className="w-4 h-4" />
              </Button>
            </>
          ) : isAdvanced ? (
            <>
              <Button variant="outline" className="flex-1" onClick={handleDone}>
                Dashboard
              </Button>
              <Button variant="hero" className="flex-1 gap-1.5" onClick={handleLogNext}>
                Log {ROUND_LABELS[linkResult.nextRound]} <ChevronRight className="w-4 h-4" />
              </Button>
            </>
          ) : (
            <Button variant="hero" className="w-full" onClick={() => onOpenChange(false)}>
              See your tournament
            </Button>
          )}
        </div>

        {onFixResult && loggedResult && (
          <Button variant="ghost" size="sm" className="w-full mt-3 text-muted-foreground" disabled={fixing} onClick={onFixResult}>
            {fixing && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            Wrong result? Change it to a {loggedResult === "win" ? "loss" : "win"}
          </Button>
        )}
      </SheetContent>
    </Sheet>
  );
}
