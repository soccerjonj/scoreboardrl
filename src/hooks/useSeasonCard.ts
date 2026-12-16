import { useMemo, useState } from "react";
import type { PlayerProfile } from "@/hooks/usePlayerProfile";
import { cardRank, cardRows, nextTrophy, seasonCards, trophies, type SeasonCard } from "@/lib/playerCard";
import { buildTarget } from "@/lib/playerMatch";
import { useSeasons } from "@/lib/seasons";
import { toRows } from "@/lib/statsEngine";

/** Works out a profile's cards and trophies, and which season is being looked at. */
export function useSeasonCard(profile: PlayerProfile) {
  const { seasons, current } = useSeasons();
  const [picked, setPicked] = useState<number | null>(null);
  const { userId, info, games, ranks, tournaments } = profile;

  const target = useMemo(() => buildTarget(userId, [info.name]), [userId, info.name]);
  const every = useMemo(() => toRows(games.map((g) => ({ ...g, game_players: g.game_players.map((p) => ({ ...p, team: p.team ?? "" })) })), target), [games, target]);
  const counted = useMemo(() => cardRows(every), [every]);
  const cards = useMemo(() => {
    const played = seasonCards(counted, seasons);
    const blank: SeasonCard = { number: current?.number ?? 0, title: current?.name ?? "This season", rows: [] };
    // Saved ranks are as of the last games played, so they belong to the newest card.
    return (played.length ? played : [blank]).map((c, i) => ({ ...c, rank: cardRank(c.rows, i === 0 ? ranks : null) }));
  }, [counted, seasons, current?.number, current?.name, ranks]);

  const active = cards.find((c) => c.number === picked) ?? cards[0];
  return {
    target,
    every,
    cards,
    active,
    pick: setPicked,
    otherRanks: active === cards[0] ? ranks.filter((r) => r.tier !== "unranked" && r.mode !== active.rank?.mode) : [],
    trophies: useMemo(() => trophies(counted, every, ranks, tournaments), [counted, every, ranks, tournaments]),
    next: useMemo(() => nextTrophy(every, tournaments), [every, tournaments]),
  };
}
