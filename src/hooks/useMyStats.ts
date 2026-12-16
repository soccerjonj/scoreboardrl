import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { fetchUserGames } from "@/lib/fetchGames";
import type { GGame } from "@/lib/gameView";
import { buildTarget } from "@/lib/playerMatch";
import type { EGame } from "@/lib/statsEngine";
import type { SquadFriend } from "@/components/stats/SquadDetail";

export type StatsGame = EGame & { game_type: string; tournament_type: string | null };
type FriendRow = { user_id: string; username: string; rl_account_name: string | null; avatar_url: string | null };

/** All your games (oldest first, as the stats engine wants them), and your friends. */
export function useMyStats() {
  const { user } = useAuth();
  const { toast } = useToast();
  const userId = user?.id;
  const [loading, setLoading] = useState(true);
  const [games, setGames] = useState<StatsGame[]>([]);
  const [friendRows, setFriendRows] = useState<FriendRow[]>([]);
  const [mine, setMine] = useState<{ name: string | null; avatarUrl: string | null }>({ name: null, avatarUrl: null });

  useEffect(() => {
    if (!userId) return;
    let gone = false;
    (async () => {
      setLoading(true);
      try {
        const [profile, links, loaded] = await Promise.all([
          supabase.from("profiles").select("rl_account_name, avatar_url").eq("user_id", userId).single(),
          supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted").or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
          fetchUserGames<StatsGame & GGame>(userId, 2000),
        ]);
        if (profile.error) throw profile.error;
        const ids = (links.data ?? []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id)).filter(Boolean);
        const people = ids.length ? (await supabase.from("profiles").select("user_id, username, rl_account_name, avatar_url").in("user_id", ids)).data ?? [] : [];
        if (gone) return;
        setMine({ name: profile.data?.rl_account_name ?? null, avatarUrl: profile.data?.avatar_url ?? null });
        setFriendRows(people as FriendRow[]);
        setGames(loaded.reverse());
      } catch (err) {
        if (!gone) toast({ title: "Couldn't load stats", description: (err as Error).message, variant: "destructive" });
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
  }, [userId, toast]);

  const me = useMemo(() => buildTarget(userId, [mine.name]), [userId, mine.name]);
  const friends: SquadFriend[] = useMemo(() => friendRows.map((f) => ({
    id: f.user_id, label: f.rl_account_name?.trim() || f.username, avatarUrl: f.avatar_url,
    target: buildTarget(f.user_id, [f.rl_account_name, f.username]),
  })), [friendRows]);

  const onGameChange = useCallback((g: GGame) => setGames((prev) => prev.map((x) => (x.id === g.id ? (g as unknown as StatsGame) : x))), []);
  const onGameRemoved = useCallback((id: string) => setGames((prev) => prev.filter((x) => x.id !== id)), []);
  return { loading, games, friends, me, name: mine.name, avatarUrl: mine.avatarUrl, onGameChange, onGameRemoved };
}
