// Single source of truth for rank-tier colour. Tokens live in index.css
// (--tier-*) so charts, inline styles and classes all agree.

export type TierFamily =
  | "bronze" | "silver" | "gold" | "platinum" | "diamond"
  | "champion" | "grand_champion" | "supersonic_legend";

const FAMILIES: TierFamily[] = [
  "grand_champion", "supersonic_legend", "bronze", "silver", "gold", "platinum", "diamond", "champion",
];

const TOKEN: Record<TierFamily, string> = {
  bronze: "tier-bronze",
  silver: "tier-silver",
  gold: "tier-gold",
  platinum: "tier-platinum",
  diamond: "tier-diamond",
  champion: "tier-champion",
  grand_champion: "tier-grand-champion",
  supersonic_legend: "tier-ssl",
};

// Literal class names so Tailwind's scanner keeps them.
const TEXT_CLASS: Record<TierFamily, string> = {
  bronze: "text-tier-bronze",
  silver: "text-tier-silver",
  gold: "text-tier-gold",
  platinum: "text-tier-platinum",
  diamond: "text-tier-diamond",
  champion: "text-tier-champion",
  grand_champion: "text-tier-grand-champion",
  supersonic_legend: "text-tier-ssl",
};

export function tierFamily(tier: string | null | undefined): TierFamily | null {
  if (!tier || tier === "unranked") return null;
  // grand_champion must be checked before champion.
  return FAMILIES.find((f) => tier.startsWith(f)) ?? null;
}

export function tierTextClass(tier: string | null | undefined): string {
  const f = tierFamily(tier);
  return f ? TEXT_CLASS[f] : "text-muted-foreground";
}

export function tierColor(tier: string | null | undefined, alpha = 1): string {
  const f = tierFamily(tier);
  return f ? `hsl(var(--${TOKEN[f]}) / ${alpha})` : `hsl(var(--border) / ${alpha})`;
}
