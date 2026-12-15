import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { Database } from "@/integrations/supabase/types";

export type Notification = Database["public"]["Tables"]["notifications"]["Row"];
type NotificationType = Database["public"]["Enums"]["notification_type"];

/**
 * One list for the whole app. The header bell stays mounted while pages come
 * and go, so separate copies would drift: reading something on the
 * Notifications page has to clear the bell too.
 */
type State = { notifications: Notification[]; unreadCount: number; loading: boolean };
const EMPTY: State = { notifications: [], unreadCount: 0, loading: true };
const RESYNC_MIN_GAP_MS = 3000;

let state = EMPTY;
let userId: string | null = null;
let users = 0; // mounted hooks
let stop: (() => void) | null = null;
let lastFetch = 0;
let version = 0; // bumped by local changes, so an older fetch can't undo them
const listeners = new Set<() => void>();

const set = (notifications: Notification[], loading = false) => {
  state = { notifications, loading, unreadCount: notifications.filter((n) => !n.read).length };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

async function refresh() {
  const id = userId;
  if (!id) return;
  lastFetch = Date.now();
  const started = ++version;
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (started !== version || id !== userId) return;
  // A failed refresh keeps the list that's already there.
  set(error ? state.notifications : data ?? []);
}

function start(id: string) {
  userId = id;
  state = EMPTY;
  void refresh();
  const channel = supabase
    .channel(`notifications:${id}:${Math.random().toString(36).slice(2)}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${id}` },
      ({ new: row }) => {
        if (!state.notifications.some((n) => n.id === (row as Notification).id)) set([row as Notification, ...state.notifications], state.loading);
        // A fetch already under way may not include this row, so ask again.
        void refresh();
      }
    )
    .subscribe();
  // Anything sent while the app was in the background isn't replayed.
  const resync = () => {
    if (document.visibilityState !== "hidden" && Date.now() - lastFetch >= RESYNC_MIN_GAP_MS) void refresh();
  };
  document.addEventListener("visibilitychange", resync);
  window.addEventListener("online", resync);
  stop = () => {
    supabase.removeChannel(channel);
    document.removeEventListener("visibilitychange", resync);
    window.removeEventListener("online", resync);
    userId = null;
    version++;
    stop = null;
    state = EMPTY;
    listeners.forEach((l) => l());
  };
}

/** Mark matching unread notifications as read: at once here, then on the server. */
export async function markReadWhere(test: (n: Notification) => boolean) {
  const ids = state.notifications.filter((n) => !n.read && test(n)).map((n) => n.id);
  if (!ids.length) return;
  version++;
  set(state.notifications.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)));
  const { error } = await supabase.from("notifications").update({ read: true }).in("id", ids);
  if (error) await refresh(); // show what the server really has
}
const markRead = (id: string) => markReadWhere((n) => n.id === id);
const markAllRead = () => markReadWhere(() => true);

/** Insert a notification for another user (called client-side after game save) */
async function sendNotification(
  targetUserId: string,
  type: NotificationType,
  title: string,
  body?: string,
  payload?: Record<string, unknown>
) {
  await supabase.from("notifications").insert({
    user_id: targetUserId,
    type,
    title,
    body: body ?? null,
    payload: (payload ?? {}) as Notification["payload"],
  });
}

export function useNotifications() {
  const { user } = useAuth();
  const id = user?.id;
  const current = useSyncExternalStore(subscribe, () => state);

  useEffect(() => {
    if (!id) return;
    if (userId !== id) { stop?.(); start(id); }
    users++;
    return () => { if (--users === 0) stop?.(); };
  }, [id]);

  return { ...current, markRead, markAllRead, sendNotification, refresh };
}
