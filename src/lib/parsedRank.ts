/**
 * Turns whatever the photo reader wrote for a rank into a value the database
 * accepts. It usually answers "platinum_3", but also "plat_3" or "Diamond II",
 * and one unknown value used to stop the whole game from saving.
 */
import { Constants, type Database } from "@/integrations/supabase/types";

type Tier = Database["public"]["Enums"]["rank_tier"];
type Division = Database["public"]["Enums"]["rank_division"];
export type ParsedRank = { rank_tier: Tier; rank_division: Division | null };

const TIERS: readonly string[] = Constants.public.Enums.rank_tier;
const ROMAN = ["I", "II", "III", "IV"] as const;

const NAMES: Array<[RegExp, string]> = [
  [/^(ssl|supersonic)/, "supersonic_legend"],
  [/^unrank/, "unranked"],
  [/^(gc|grand)/, "grand_champion"],
  [/^(champ|c\d)/, "champion"],
  [/^(dia|d\d)/, "diamond"],
  [/^(plat|p\d)/, "platinum"],
  [/^(gold|g\d)/, "gold"],
  [/^(silv|s\d)/, "silver"],
  [/^(bron|b\d)/, "bronze"],
];

function toNumber(text: string): number | null {
  const token = text.match(/(?:^|[^a-z0-9])(iv|i{1,3}|[1-4])(?![a-z0-9])/)?.[1] ?? text.match(/^[a-z]+([1-4])(?![0-9])/)?.[1];
  if (!token) return null;
  const roman = ROMAN.indexOf(token.toUpperCase() as Division);
  return roman >= 0 ? roman + 1 : Number(token);
}

/** The rank, or null if it can't be made out. A missing badge is fine; a guess isn't. */
export function parseRank(tier: unknown, division: unknown): ParsedRank | null {
  if (typeof tier !== "string") return null;
  const text = tier.trim().toLowerCase();
  const name = NAMES.find(([pattern]) => pattern.test(text))?.[1];
  if (!name) return null;
  if (TIERS.includes(name)) return { rank_tier: name as Tier, rank_division: null };
  const full = `${name}_${toNumber(text)}`;
  if (!TIERS.includes(full)) return null;
  const div = division == null ? null : toNumber(String(division).trim().toLowerCase());
  return { rank_tier: full as Tier, rank_division: div ? ROMAN[div - 1] : null };
}

const steps = (r: ParsedRank) => TIERS.indexOf(r.rank_tier) * 4 + (r.rank_division ? ROMAN.indexOf(r.rank_division) : 0);
const near = (a: ParsedRank, b: ParsedRank) => Math.abs(steps(a) - steps(b)) <= 2;

/**
 * The photo reader sometimes drops a numeral: "Diamond II, Division I" read as
 * "Diamond I, Division I". One game doesn't move anybody that far, so when the
 * badge beside their name still shows the saved tier, trust the badge.
 */
export function believableRank(read: ParsedRank, badge: ParsedRank | null, saved: ParsedRank | null): ParsedRank {
  if (!saved || badge?.rank_tier !== saved.rank_tier || near(read, saved)) return read;
  const sameTier = { rank_tier: saved.rank_tier, rank_division: read.rank_division };
  return near(sameTier, saved) ? sameTier : saved;
}
