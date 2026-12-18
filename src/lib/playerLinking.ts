import { supabase } from "@/integrations/supabase/client";

/** `%` and `_` are LIKE wildcards; names with underscores must match literally. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** Same name apart from one added, missing or changed letter. Short names are too easy to mix up. */
export function oneLetterOff(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 8 || Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j === 1;
}

/** `rl_account_name` is the name as read; `account_name` is how the account spells it, when they differ. */
type NamedProfile = { user_id: string; rl_account_name: string | null; account_name?: string | null };

/**
 * Find the accounts behind the names on a scoreboard, ignoring case (names read
 * from a photo often differ in it).
 *
 * In-game names aren't unique or verified, so anyone can sign up with a
 * friend's. You and your friends always win a match; otherwise a name is only
 * linked when exactly one account uses it.
 */
export async function lookupProfilesByPlayerNames(names: string[], actorId: string): Promise<NamedProfile[]> {
  const norm = (s: string) => s.trim().toLowerCase();
  const wanted = new Map(names.filter((n) => n?.trim()).map((n) => [norm(n), n.trim()]));
  if (wanted.size === 0) return [];

  const { data: friendRows } = await supabase
    .from("friend_requests")
    .select("sender_id, receiver_id")
    .eq("status", "accepted")
    .or(`sender_id.eq.${actorId},receiver_id.eq.${actorId}`);
  const known = [actorId, ...(friendRows ?? []).map((r) => (r.sender_id === actorId ? r.receiver_id : r.sender_id))];
  const { data: knownProfiles } = await supabase.from("profiles").select("user_id, rl_account_name").in("user_id", known);

  const found = new Map<string, NamedProfile>();
  for (const p of (knownProfiles ?? []) as NamedProfile[]) {
    const key = norm(p.rl_account_name ?? "");
    if (wanted.has(key) && (!found.has(key) || p.user_id === actorId)) found.set(key, p);
  }

  await Promise.all(
    [...wanted].filter(([key]) => !found.has(key)).map(async ([key, name]) => {
      const { data } = await supabase
        .from("profiles")
        .select("user_id, rl_account_name")
        .ilike("rl_account_name", escapeLike(name))
        .limit(2);
      if (data?.length === 1) found.set(key, data[0]);
    })
  );
  // A friend whose name was read one letter off ("AnthofFN" for "AnthoFN").
  const taken = new Set([...found.values()].map((p) => p.user_id));
  for (const key of wanted.keys()) {
    if (found.has(key)) continue;
    const close = ((knownProfiles ?? []) as NamedProfile[]).filter((p) => !taken.has(p.user_id) && oneLetterOff(key, norm(p.rl_account_name ?? "")));
    if (close.length === 1) { found.set(key, { ...close[0], rl_account_name: wanted.get(key)!, account_name: close[0].rl_account_name }); taken.add(close[0].user_id); }
  }
  return [...found.values()];
}

/**
 * Result of attempting to link a player_name to a ScoreboardRL account.
 *
 * - `userId`: matched profile's user_id, or null if no match
 * - `status`: 'approved' when no consent is needed (it's the actor themselves, or
 *   a friend with auto-approve on, or no link at all). 'pending' when a real
 *   account was matched but consent is still needed.
 */
export type PlayerLink = {
  userId: string | null;
  status: "approved" | "pending";
};

/**
 * Look up each candidate player_name in `profiles.rl_account_name`. For each
 * matched user, decide whether the link should be auto-approved or pending
 * confirmation, using the same rules used at log-time:
 *
 *   - actorId itself → approved (you're linking yourself)
 *   - friend with auto-approve on → approved
 *   - everyone else → pending (a notification will need to fire)
 *
 * Names without a matched profile resolve to `{ userId: null, status: 'approved' }`
 * (a plain text row, no link).
 *
 * @param names      Array of player_name strings to look up. Case-insensitive.
 * @param actorId    The user_id of the user performing the action (uploader / editor).
 * @param actorRlName Optional: the actor's own rl_account_name. Used so a player
 *                   row with the actor's own gamertag matches even if their
 *                   profile row uses a slightly different casing.
 */
export async function linkPlayersByName(
  names: string[],
  actorId: string,
  actorRlName?: string | null
): Promise<Map<string, PlayerLink>> {
  const norm = (s: string) => s.trim().toLowerCase();
  const result = new Map<string, PlayerLink>();
  const cleaned = Array.from(new Set(names.map((n) => n?.trim()).filter(Boolean))) as string[];
  if (cleaned.length === 0) return result;

  const profiles = await lookupProfilesByPlayerNames(cleaned, actorId);

  const nameToUserId = new Map<string, string>();
  profiles.forEach((p) => {
    if (p.rl_account_name) nameToUserId.set(norm(p.rl_account_name), p.user_id);
  });

  // Look up the actor's accepted friends + their auto-approve flag for this actor
  const { data: friendRows } = await supabase
    .from("friend_requests")
    .select("sender_id, receiver_id, sender_auto_approve, receiver_auto_approve")
    .eq("status", "accepted")
    .or(`sender_id.eq.${actorId},receiver_id.eq.${actorId}`);

  // For each friend, the relevant auto-approve flag is THEIRS (do they trust the actor's logs).
  // sender_auto_approve = sender trusts receiver; receiver_auto_approve = receiver trusts sender.
  // When we're checking "should friendId auto-approve actorId's edits", we look at friendId's flag.
  const friendAutoApprove = new Map<string, boolean>();
  (friendRows ?? []).forEach((r: any) => {
    if (r.sender_id === actorId) {
      // Friend is r.receiver_id; their auto-approve flag for the actor (sender) is receiver_auto_approve
      friendAutoApprove.set(r.receiver_id, r.receiver_auto_approve ?? true);
    } else {
      // Friend is r.sender_id; their auto-approve flag is sender_auto_approve
      friendAutoApprove.set(r.sender_id, r.sender_auto_approve ?? true);
    }
  });

  for (const name of cleaned) {
    const key = norm(name);
    let userId = nameToUserId.get(key) ?? null;

    // Special case: actor's own rl_account_name → match to actor.id
    if (!userId && actorRlName && key === norm(actorRlName)) {
      userId = actorId;
    }

    if (!userId) {
      result.set(name, { userId: null, status: "approved" });
      continue;
    }

    if (userId === actorId) {
      result.set(name, { userId, status: "approved" });
      continue;
    }

    const auto = friendAutoApprove.get(userId);
    if (auto === true) {
      result.set(name, { userId, status: "approved" });
    } else {
      result.set(name, { userId, status: "pending" });
    }
  }

  return result;
}
