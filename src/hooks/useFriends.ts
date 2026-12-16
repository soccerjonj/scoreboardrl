import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { markReadWhere, useNotifications } from "@/hooks/useNotifications";
import { supabase } from "@/integrations/supabase/client";
import { rankValue } from "@/lib/rankNames";

export type Person = { user_id: string; username: string; rl_account_name: string | null; avatar_url: string | null };
type Request = { id: string; sender_id: string; receiver_id: string; status: string };
/** Where you stand with somebody. */
export type Standing = "none" | "incoming" | "outgoing" | "friends";

export const PERSON = "user_id, username, rl_account_name, avatar_url";
const autoName = /^user_[a-z0-9]+$/i;
export const personName = (p?: Person | null) => p?.rl_account_name?.trim() || p?.username || "Unknown";
/** Their username, when it says something their in-game name doesn't. */
export const handleOf = (p?: Person | null) => (p?.username && !autoName.test(p.username) && p.username !== p.rl_account_name?.trim() ? `@${p.username}` : null);

/** The best rank each of these people holds. */
export async function bestRanks(ids: string[]): Promise<Map<string, string>> {
  const best = new Map<string, string>();
  if (!ids.length) return best;
  const { data } = await supabase.from("ranks").select("user_id, rank_tier").in("user_id", ids).eq("game_type", "competitive");
  for (const r of data ?? []) {
    const now = best.get(r.user_id);
    if (r.rank_tier && r.rank_tier !== "unranked" && (!now || rankValue(r.rank_tier, null) > rankValue(now, null))) best.set(r.user_id, r.rank_tier);
  }
  return best;
}

/** Your friends and requests, and everything you can do with them. */
export function useFriends() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { loading: notificationsLoading, sendNotification } = useNotifications();
  const userId = user?.id;
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<Request[]>([]);
  const [people, setPeople] = useState<Map<string, Person>>(new Map());
  const [ranks, setRanks] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const { data, error } = await supabase.from("friend_requests").select("id, sender_id, receiver_id, status")
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).in("status", ["pending", "accepted"]);
      if (error) throw error;
      const ids = [...new Set((data ?? []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id)))].filter(Boolean);
      const [profiles, best] = await Promise.all([
        ids.length ? supabase.from("profiles").select(PERSON).in("user_id", ids) : Promise.resolve({ data: [] as Person[] }),
        bestRanks(ids),
      ]);
      setPeople(new Map(((profiles.data ?? []) as Person[]).map((p) => [p.user_id, p])));
      setRanks(best);
      setRequests(data ?? []);
    } catch (err) {
      toast({ title: "Couldn't load friends", description: (err as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [userId, toast]);
  useEffect(() => { void refresh(); }, [refresh]);

  const other = useCallback((r: Request) => (r.sender_id === userId ? r.receiver_id : r.sender_id), [userId]);
  const friends = useMemo(() => requests.filter((r) => r.status === "accepted").map(other), [requests, other]);
  const incoming = useMemo(() => requests.filter((r) => r.status === "pending" && r.receiver_id === userId).map(other), [requests, other, userId]);
  const outgoing = useMemo(() => requests.filter((r) => r.status === "pending" && r.sender_id === userId).map(other), [requests, other, userId]);
  const standing = useCallback((id: string): Standing =>
    friends.includes(id) ? "friends" : incoming.includes(id) ? "incoming" : outgoing.includes(id) ? "outgoing" : "none", [friends, incoming, outgoing]);

  // A friend request that's been answered needs no notification, including
  // ones answered before this check existed or on another device.
  useEffect(() => {
    const done = new Set(friends);
    void markReadWhere((n) => n.type === "friend_request" && done.has((n.payload as { sender_id?: string } | null)?.sender_id ?? ""));
  }, [friends, notificationsLoading]);

  const act = async (id: string, done: string, work: () => PromiseLike<{ error: unknown }>) => {
    setBusy(id);
    try {
      const { error } = await work();
      if (error) throw error;
      toast({ title: done });
      await refresh();
      return true;
    } catch (err) {
      toast({ title: "That didn't work", description: (err as Error).message, variant: "destructive" });
      return false;
    } finally {
      setBusy(null);
    }
  };
  const requestWith = (id: string) => requests.find((r) => other(r) === id);
  const answer = (id: string, status: "accepted" | "rejected", done: string) =>
    act(id, done, () => supabase.from("friend_requests").update({ status }).eq("id", requestWith(id)!.id));

  return {
    loading, busy, people, ranks, friends, incoming, outgoing, standing,
    accept: (id: string) => answer(id, "accepted", "You're friends now"),
    decline: async (id: string) => {
      if (await answer(id, "rejected", "Request declined")) void markReadWhere((n) => n.type === "friend_request" && (n.payload as { sender_id?: string } | null)?.sender_id === id);
    },
    cancel: (id: string) => act(id, "Request canceled", () => supabase.from("friend_requests").delete().eq("id", requestWith(id)!.id)),
    // Only the person who sent a request can delete it.
    remove: (id: string) => (requestWith(id)!.sender_id === userId
      ? act(id, "Friend removed", () => supabase.from("friend_requests").delete().eq("id", requestWith(id)!.id))
      : answer(id, "rejected", "Friend removed")),
    add: async (id: string) => {
      if (!userId) return;
      const sent = await act(id, "Friend request sent", () => supabase.from("friend_requests").insert({ sender_id: userId, receiver_id: id, status: "pending" }));
      if (!sent) return;
      const { data } = await supabase.from("profiles").select("rl_account_name, username").eq("user_id", userId).maybeSingle();
      const name = data?.rl_account_name?.trim() || (data?.username && !autoName.test(data.username) ? data.username : "Someone");
      await sendNotification(id, "friend_request", `${name} sent you a friend request`, "Open the Friends tab to accept or decline.", { sender_id: userId });
    },
  };
}
export type Friends = ReturnType<typeof useFriends>;
