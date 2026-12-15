import { supabase } from "@/integrations/supabase/client";
import { escapeLike } from "@/lib/playerLinking";

/** Longest name any platform allows (Steam). */
export const MAX_RL_NAME = 32;

/** Tidy what was typed: no invisible characters or doubled spaces. */
export const cleanRlName = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2060\ufeff]/g, "").replace(/\s+/g, " ").trim();

export function checkRlName(value: string): string | null {
  const name = cleanRlName(value);
  if (!name) return "Enter your in-game name.";
  if (name.length > MAX_RL_NAME) return `Names are ${MAX_RL_NAME} characters at most.`;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name)) return "That's an email address. Use the name shown on the scoreboard.";
  return null;
}

// Remembered per account so returning players don't pay for the check again.
const key = (userId: string) => `rl_name_set_${userId}`;
export const rlNameKnown = (userId: string) => {
  try { return localStorage.getItem(key(userId)) === "1"; } catch { return false; }
};
const remember = (userId: string) => {
  try { localStorage.setItem(key(userId), "1"); } catch { /* private mode */ }
};

/** Whether this account has told us its in-game name. Throws if we can't tell. */
export async function hasRlName(userId: string): Promise<boolean> {
  if (rlNameKnown(userId)) return true;
  const { data, error } = await supabase
    .from("profiles")
    .select("rl_account_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const has = Boolean(data?.rl_account_name?.trim());
  if (has) remember(userId);
  return has;
}

/** In-game names aren't unique across platforms, so this is a heads-up, not a block. */
export async function rlNameInUse(name: string, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("profiles")
    .select("user_id")
    .ilike("rl_account_name", escapeLike(name))
    .neq("user_id", userId)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/**
 * Save the in-game name, using it as the @username too when that's free.
 * Usernames are unique; if it's taken the account keeps its generated one,
 * which the app never shows.
 */
export async function saveRlName(userId: string, name: string): Promise<void> {
  const save = (username: string) =>
    supabase
      .from("profiles")
      .upsert({ user_id: userId, username, rl_account_name: name }, { onConflict: "user_id" });

  let { error } = await save(name);
  if (error?.code === "23505") ({ error } = await save(`user_${userId.slice(0, 8)}`));
  if (error) throw error;
  remember(userId);
}
