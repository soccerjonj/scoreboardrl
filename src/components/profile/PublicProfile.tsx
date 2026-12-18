import { useEffect, useMemo, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import PlayerCard from "@/components/profile/PlayerCard";
import { buttonVariants } from "@/components/ui/button";
import Logo from "@/components/ui/Logo";
import { cardRank } from "@/lib/playerCard";
import { fetchPublicCard, publicRows, type PublicCard } from "@/lib/publicCard";
import { cn } from "@/lib/utils";

/** A shared profile link, opened by somebody who isn't signed in: the card, and a way in. */
export default function PublicProfile({ userId }: { userId: string }) {
  const [card, setCard] = useState<PublicCard | "none" | "failed" | null>(null);

  useEffect(() => {
    let gone = false;
    setCard(null);
    fetchPublicCard(userId).then((c) => { if (!gone) setCard(c ?? "none"); }, () => { if (!gone) setCard("failed"); });
    return () => { gone = true; };
  }, [userId]);

  if (card === "failed") return <Navigate to="/auth" replace />;
  return (
    <div className="min-h-dvh bg-background px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)]">
      <header className="mx-auto flex h-14 max-w-[400px] items-center justify-between">
        <Link to="/" aria-label="ScoreboardRL"><Logo size="sm" /></Link>
        <Link to="/auth?mode=signin" className="-mr-2 flex h-11 items-center px-2 text-sm font-medium text-muted-foreground hover:text-foreground">Sign in</Link>
      </header>
      <main className="mx-auto max-w-[400px] pt-2">
        {card === null ? <div aria-label="Loading" className="h-[560px] animate-pulse rounded-2xl bg-card" />
          : card === "none" ? (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h1 className="text-lg font-semibold">This card isn't public</h1>
              <p className="mt-1 text-muted-foreground">The link may be wrong, or the player only shares their stats with signed-in players.</p>
            </div>
          ) : <Card card={card} />}
        {card !== null && (
          <div className="mt-6 text-center">
            <p className="text-lg font-semibold">Get a card of your own</p>
            <p className="mt-1 text-muted-foreground">Take a photo of the scoreboard after each game. ScoreboardRL reads it and keeps your stats.</p>
            <Link to="/auth?mode=signup" className={cn(buttonVariants({ size: "lg" }), "mt-4 w-full")}>Create a free account</Link>
          </div>
        )}
      </main>
    </div>
  );
}

function Card({ card }: { card: PublicCard }) {
  const rows = useMemo(() => publicRows(card.games), [card.games]);
  const rank = cardRank(rows, card.ranks);
  return (
    <PlayerCard
      title={card.season?.name ?? "This season"} name={card.name} avatarUrl={card.avatar_url} bio={card.bio} car={card.car}
      rows={rows} rank={rank} otherRanks={card.ranks.filter((r) => r.tier !== "unranked" && r.mode !== rank?.mode)} mine={false}
    />
  );
}
