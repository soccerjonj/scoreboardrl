/** Rank order and names, the same on every screen. */
export const TIER_ORDER = [
  "unranked",
  ...["bronze", "silver", "gold", "platinum", "diamond", "champion", "grand_champion"].flatMap((t) => [1, 2, 3].map((n) => `${t}_${n}`)),
  "supersonic_legend",
];
const DIVISIONS = ["I", "II", "III", "IV"];

/** "Diamond II" */
export function tierName(tier: string | null | undefined): string {
  if (!tier || tier === "unranked") return "Unranked";
  if (tier === "supersonic_legend") return "Supersonic Legend";
  const m = tier.match(/^(.+)_([123])$/);
  if (!m) return tier;
  const family = m[1] === "grand_champion" ? "Grand Champ" : m[1][0].toUpperCase() + m[1].slice(1);
  return `${family} ${DIVISIONS[Number(m[2]) - 1]}`;
}

/** "Diamond II · Div I" */
export function rankName(tier: string | null | undefined, division?: string | null): string {
  return `${tierName(tier)}${division && tier !== "unranked" && tier !== "supersonic_legend" ? ` · Div ${division}` : ""}`;
}

export const rankValue = (tier: string | null | undefined, division?: string | null): number =>
  TIER_ORDER.indexOf(tier ?? "") * 10 + DIVISIONS.indexOf(division ?? "");
