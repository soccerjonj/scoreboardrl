import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { markReadWhere, type Notification } from "@/hooks/useNotifications";
import { TOURNAMENT_TYPE_LABELS } from "@/lib/gameModes";
import type { Database } from "@/integrations/supabase/types";

export type TournamentType = "soccar" | "pentathlon" | "heatseeker" | "rumble";
export type RoundKey = "round_1" | "round_2" | "quarter_final" | "semi_final" | "final";
export type GameMode = Database["public"]["Enums"]["game_mode"];

export type Tournament = Database["public"]["Tables"]["tournaments"]["Row"];
export type TournamentGame = Database["public"]["Tables"]["tournament_games"]["Row"];
export type TournamentParticipant = Database["public"]["Tables"]["tournament_participants"]["Row"];

export const ROUND_ORDER: RoundKey[] = [
  "round_1",
  "round_2",
  "quarter_final",
  "semi_final",
  "final",
];

export const ROUND_LABELS: Record<RoundKey, string> = {
  round_1: "Round 1",
  round_2: "Round 2",
  quarter_final: "Quarter-Final",
  semi_final: "Semi-Final",
  final: "Final",
};

export const ROUND_SHORT: Record<RoundKey, string> = {
  round_1: "R1",
  round_2: "R2",
  quarter_final: "QF",
  semi_final: "SF",
  final: "F",
};

export { TOURNAMENT_TYPE_LABELS };

const BO3_ROUNDS: RoundKey[] = ["semi_final", "final"];
const ACTIVE_TOURNAMENT_KEY = "activeTournamentId";
/** Coming back to the app re-checks the server, but not more often than this. */
const RESYNC_MIN_GAP_MS = 3000;
const SYNC_EVENT = "tournament:sync";

/** Answering an invite deals with its notification too, so the bell clears. */
const clearInviteNotification = (tournamentId: string) =>
  markReadWhere((n: Notification) =>
    n.type === "tournament_invite" && (n.payload as { tournament_id?: string } | null)?.tournament_id === tournamentId);

/** Ask every mounted tournament view to re-check the server (e.g. on pull-to-refresh). */
export const requestTournamentSync = () => window.dispatchEvent(new Event(SYNC_EVENT));

function nextRound(round: RoundKey): RoundKey | null {
  const idx = ROUND_ORDER.indexOf(round);
  return idx < ROUND_ORDER.length - 1 ? ROUND_ORDER[idx + 1] : null;
}

function isBo3(round: RoundKey) {
  return BO3_ROUNDS.includes(round);
}

export type LinkGameResult =
  | { action: "advanced"; nextRound: RoundKey }
  | { action: "eliminated"; round: RoundKey }
  | { action: "bo3_continue"; wins: number; losses: number; round: RoundKey }
  | { action: "champion" };

export type PendingInvite = {
  tournament_id: string;
  participant_id: string;
  game_mode: GameMode;
  tournament_type: string;
  inviter_name: string | null;
  inviter_avatar_url: string | null;
};

export function useTournamentSession() {
  const { user } = useAuth();
  const [activeTournament, setActiveTournament] = useState<Tournament | null>(null);
  const [tournamentGames, setTournamentGames] = useState<TournamentGame[]>([]);
  const [participants, setParticipants] = useState<TournamentParticipant[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [loading, setLoading] = useState(true);

  const activeTournamentRef = useRef<Tournament | null>(null);
  activeTournamentRef.current = activeTournament;

  // Bumped by anything that changes the tournament here, so a server check that
  // started earlier can't overwrite the newer state when it finishes.
  const version = useRef(0);
  const lastSync = useRef(0);

  // Unique channel name per hook instance — Supabase Realtime reuses channel
  // instances by name, so without this two components calling the hook would
  // collide and the second would fail with "cannot add 'postgres_changes'
  // callbacks ... after 'subscribe()'".
  const channelName = useRef(`tournament:${user?.id ?? "anon"}:${Math.random().toString(36).slice(2)}`);

  // ── Helper: load a specific tournament + its games + roster ──────────────
  const loadTournament = useCallback(async (tournamentId: string) => {
    const started = ++version.current;
    const [{ data: t, error }, { data: tg }, { data: tp }] = await Promise.all([
      supabase.from("tournaments").select("*").eq("id", tournamentId).maybeSingle(),
      supabase.from("tournament_games").select("*").eq("tournament_id", tournamentId),
      supabase.from("tournament_participants").select("*").eq("tournament_id", tournamentId),
    ]);
    // Offline is not the same as "no tournament": keep what's on screen.
    if (error || started !== version.current) return;
    if (!t || t.status !== "active") {
      localStorage.removeItem(ACTIVE_TOURNAMENT_KEY);
      setActiveTournament(null);
      setTournamentGames([]);
      setParticipants([]);
      return;
    }
    localStorage.setItem(ACTIVE_TOURNAMENT_KEY, t.id);
    setActiveTournament(t);
    setTournamentGames(tg ?? []);
    setParticipants(tp ?? []);
  }, []);

  // ── Helper: refresh pending invites (status='invited' for me) ────────────
  const refreshPendingInvites = useCallback(async (myUserId: string) => {
    const { data, error } = await supabase
      .from("tournament_participants")
      .select("id, tournament_id, tournaments!inner(id, user_id, game_mode, tournament_type, status)")
      .eq("user_id", myUserId)
      .eq("status", "invited")
      .eq("tournaments.status", "active");
    if (error) return;
    // Filter out rows where the join didn't return a tournament (e.g. RLS skip)
    const rows = ((data ?? []) as any[]).filter((r) => r && r.tournaments);

    if (rows.length === 0) {
      setPendingInvites([]);
      return;
    }

    // Fetch inviter profiles in one round-trip
    const inviterIds = Array.from(new Set(rows.map((r) => r.tournaments.user_id).filter(Boolean)));
    if (inviterIds.length === 0) {
      setPendingInvites([]);
      return;
    }
    const { data: profiles } = await supabase
      .from("profiles")
      .select("user_id, username, rl_account_name, avatar_url")
      .in("user_id", inviterIds);
    const profMap = new Map<string, { name: string; avatar: string | null }>();
    (profiles ?? []).forEach((p: any) =>
      profMap.set(p.user_id, {
        name: p.rl_account_name ?? p.username ?? "A friend",
        avatar: p.avatar_url ?? null,
      })
    );

    setPendingInvites(
      rows.map((r) => ({
        tournament_id: r.tournament_id,
        participant_id: r.id,
        game_mode: r.tournaments.game_mode,
        tournament_type: r.tournaments.tournament_type,
        inviter_name: profMap.get(r.tournaments.user_id)?.name ?? null,
        inviter_avatar_url: profMap.get(r.tournaments.user_id)?.avatar ?? null,
      }))
    );
  }, []);

  // ── Find any active tournament where I've JOINED, plus pending invites ───
  const sync = useCallback(async () => {
    if (!user) return;
    lastSync.current = Date.now();
    const started = version.current;
    const { data: tps, error } = await supabase
      .from("tournament_participants")
      .select("tournament_id, tournaments!inner(id, status, created_at)")
      .eq("user_id", user.id)
      .eq("status", "joined")
      .eq("tournaments.status", "active")
      .order("created_at", { foreignTable: "tournaments", ascending: false })
      .limit(1);
    if (error) return;

    if (started === version.current) {
      const tournamentId = tps?.[0]?.tournament_id;
      if (tournamentId) {
        await loadTournament(tournamentId);
      } else {
        localStorage.removeItem(ACTIVE_TOURNAMENT_KEY);
        setActiveTournament(null);
        setTournamentGames([]);
        setParticipants([]);
      }
    }
    await refreshPendingInvites(user.id);
  }, [user, loadTournament, refreshPendingInvites]);

  useEffect(() => {
    sync().finally(() => setLoading(false));
  }, [sync]);

  // Live updates sent while the app was in the background or offline are never
  // replayed, so check the server again on the way back.
  useEffect(() => {
    if (!user) return;
    const resync = () => {
      if (document.visibilityState === "hidden" || Date.now() - lastSync.current < RESYNC_MIN_GAP_MS) return;
      void sync();
    };
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("online", resync);
    window.addEventListener(SYNC_EVENT, resync);
    return () => {
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("online", resync);
      window.removeEventListener(SYNC_EVENT, resync);
    };
  }, [user, sync]);

  // ── Realtime: react to participant additions, tournament updates, new games
  useEffect(() => {
    if (!user) return;
    const ch = supabase.channel(channelName.current)
      // 1. I was just added to a tournament:
      //    - If row inserted with status='joined' (e.g. owner row), activate it
      //    - If row inserted with status='invited', refresh pending invites
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "tournament_participants",
          filter: `user_id=eq.${user.id}`,
        },
        (payload: any) => {
          const status = payload?.new?.status;
          const tournamentId = payload?.new?.tournament_id;
          if (!tournamentId) return;
          if (status === "joined") {
            loadTournament(tournamentId);
          } else {
            // Show invite banner
            refreshPendingInvites(user.id);
          }
        }
      )
      // 1b. My own status changed (someone — me — flipped invited → joined)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "tournament_participants",
          filter: `user_id=eq.${user.id}`,
        },
        (payload: any) => {
          const status = payload?.new?.status;
          const tournamentId = payload?.new?.tournament_id;
          if (status === "joined" && tournamentId) {
            loadTournament(tournamentId);
            refreshPendingInvites(user.id);
          }
        }
      )
      // 2. Active tournament's status / current_round / outcome changed
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tournaments" },
        (payload: any) => {
          const t = activeTournamentRef.current;
          if (!t || payload?.new?.id !== t.id) return;
          version.current++;
          if (payload.new.status === "completed") {
            localStorage.removeItem(ACTIVE_TOURNAMENT_KEY);
            setActiveTournament(null);
            setTournamentGames([]);
            setParticipants([]);
          } else {
            setActiveTournament(payload.new);
          }
        }
      )
      // 3. New game linked to my active tournament → append
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "tournament_games" },
        (payload: any) => {
          const t = activeTournamentRef.current;
          if (!t || payload?.new?.tournament_id !== t.id) return;
          setTournamentGames((prev) =>
            prev.some((tg) => tg.id === payload.new.id) ? prev : [...prev, payload.new as TournamentGame]
          );
        }
      )
      // 4. Roster change → keep participants in sync
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tournament_participants" },
        (payload: any) => {
          const t = activeTournamentRef.current;
          const tournamentId = (payload?.new?.tournament_id ?? payload?.old?.tournament_id) as string | undefined;
          if (!t || !tournamentId || tournamentId !== t.id) return;
          if (payload.eventType === "INSERT") {
            setParticipants((prev) =>
              prev.some((p) => p.id === payload.new.id) ? prev : [...prev, payload.new as TournamentParticipant]
            );
          } else if (payload.eventType === "DELETE") {
            setParticipants((prev) => prev.filter((p) => p.id !== payload.old.id));
            // If I was the one removed, clear local state
            if (payload.old.user_id === user.id) {
              localStorage.removeItem(ACTIVE_TOURNAMENT_KEY);
              setActiveTournament(null);
              setTournamentGames([]);
              setParticipants([]);
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [user, loadTournament, refreshPendingInvites]);

  // ── Start a new tournament (optionally with friend partners) ─────────────
  const startTournament = useCallback(
    async (gameMode: GameMode, tournamentType: TournamentType, partnerUserIds: string[] = []) => {
      if (!user) return;

      // 1. Insert tournament row
      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .insert({ user_id: user.id, game_mode: gameMode, tournament_type: tournamentType })
        .select()
        .single();
      if (tErr || !t) throw tErr;

      // 2. Insert participant rows. Owner is auto-joined; partners start as
      //    'invited' until they accept.
      const participantRows = [
        { tournament_id: t.id, user_id: user.id, is_owner: true, status: "joined" },
        ...partnerUserIds.map((pid) => ({
          tournament_id: t.id,
          user_id: pid,
          is_owner: false,
          status: "invited",
        })),
      ];
      const { data: tps } = await supabase
        .from("tournament_participants")
        .insert(participantRows)
        .select();

      // 3. Send invite notifications to partners (best-effort, fire-and-forget)
      if (partnerUserIds.length > 0) {
        const { data: ownerProfile } = await supabase
          .from("profiles")
          .select("rl_account_name, username")
          .eq("user_id", user.id)
          .single();
        const ownerName = ownerProfile?.rl_account_name ?? ownerProfile?.username ?? "A friend";
        const typeLabel = TOURNAMENT_TYPE_LABELS[tournamentType];
        await Promise.all(
          partnerUserIds.map((pid) =>
            supabase.from("notifications").insert({
              user_id: pid,
              type: "tournament_invite",
              title: `${ownerName} invited you to a tournament`,
              body: `${gameMode} ${typeLabel}. Tap Join in the banner to enter Tournament Mode.`,
              payload: { tournament_id: t.id },
            })
          )
        );
      }

      version.current++;
      localStorage.setItem(ACTIVE_TOURNAMENT_KEY, t.id);
      setActiveTournament(t);
      setTournamentGames([]);
      setParticipants(tps ?? []);
    },
    [user]
  );

  // ── Link a game to the active tournament and advance/eliminate ───────────
  // Works from the server's copy of the round and its games, because a teammate
  // may have logged something this device hasn't heard about yet. Throws if the
  // tournament can't be updated, so the caller can say so.
  const linkGame = useCallback(
    async (gameId: string, result: "win" | "loss"): Promise<LinkGameResult> => {
      if (!activeTournament) throw new Error("No active tournament");
      const id = activeTournament.id;

      const { data: current, error: curErr } = await supabase.from("tournaments").select("*").eq("id", id).single();
      if (curErr) throw curErr;
      const clear = () => {
        version.current++;
        localStorage.removeItem(ACTIVE_TOURNAMENT_KEY);
        setActiveTournament(null);
        setTournamentGames([]);
        setParticipants([]);
      };
      if (current.status !== "active") {
        clear();
        throw new Error("That tournament has already ended.");
      }
      const round = current.current_round as RoundKey;

      const { data: before, error: beforeErr } = await supabase
        .from("tournament_games")
        .select("*")
        .eq("tournament_id", id)
        .eq("round", round);
      if (beforeErr) throw beforeErr;

      const { data: tgRow, error: linkErr } = await supabase
        .from("tournament_games")
        .insert({ tournament_id: id, game_id: gameId, round, game_number: (before?.length ?? 0) + 1 })
        .select()
        .single();
      if (linkErr) throw linkErr;
      setTournamentGames((prev) => (prev.some((tg) => tg.id === tgRow.id) ? prev : [...prev, tgRow]));

      // A blocked update comes back as zero rows, not as an error.
      const update = async (values: { current_round?: RoundKey; status?: string; outcome?: string }) => {
        const { data, error } = await supabase.from("tournaments").update(values).eq("id", id).select("id");
        if (error) throw error;
        if (!data?.length) throw new Error("The tournament couldn't be updated.");
      };
      const advance = async (): Promise<LinkGameResult> => {
        const next = nextRound(round);
        if (!next) {
          await update({ status: "completed", outcome: "winner" });
          clear();
          return { action: "champion" };
        }
        await update({ current_round: next });
        version.current++;
        setActiveTournament({ ...current, current_round: next });
        return { action: "advanced", nextRound: next };
      };
      const eliminate = async (): Promise<LinkGameResult> => {
        await update({ status: "completed", outcome: "eliminated" });
        clear();
        return { action: "eliminated", round };
      };

      if (!isBo3(round)) return result === "win" ? advance() : eliminate();

      const { data: played, error: playedErr } = await supabase
        .from("games")
        .select("id, result")
        .in("id", [...(before ?? []), tgRow].map((tg) => tg.game_id));
      if (playedErr) throw playedErr;
      const wins = (played ?? []).filter((g) => g.result === "win").length;
      const losses = (played ?? []).filter((g) => g.result === "loss").length;
      if (wins >= 2) return advance();
      if (losses >= 2) return eliminate();
      return { action: "bo3_continue", wins, losses, round };
    },
    [activeTournament]
  );

  // ── Accept / decline pending invite ──────────────────────────────────────
  const acceptInvite = useCallback(async (tournamentId: string) => {
    if (!user) return;
    await supabase
      .from("tournament_participants")
      .update({ status: "joined" })
      .eq("tournament_id", tournamentId)
      .eq("user_id", user.id);
    setPendingInvites((prev) => prev.filter((p) => p.tournament_id !== tournamentId));
    void clearInviteNotification(tournamentId);
    await loadTournament(tournamentId);
  }, [user, loadTournament]);

  const declineInvite = useCallback(async (tournamentId: string) => {
    if (!user) return;
    await supabase
      .from("tournament_participants")
      .delete()
      .eq("tournament_id", tournamentId)
      .eq("user_id", user.id);
    setPendingInvites((prev) => prev.filter((p) => p.tournament_id !== tournamentId));
    void clearInviteNotification(tournamentId);
  }, [user]);

  // ── End session (owner only) ──────────────────────────────────────────────
  // For partners, this becomes a "leave" — we delete their own participant row.
  const endSession = useCallback(async () => {
    if (!activeTournament || !user) return;
    const isOwner = activeTournament.user_id === user.id;
    if (isOwner) {
      // Owner ends the whole tournament for everyone
      await supabase
        .from("tournaments")
        .update({ status: "completed", outcome: "eliminated" })
        .eq("id", activeTournament.id);
    } else {
      // Partner leaves — owner + remaining partners continue
      await supabase
        .from("tournament_participants")
        .delete()
        .eq("tournament_id", activeTournament.id)
        .eq("user_id", user.id);
    }
    version.current++;
    setActiveTournament(null);
    setTournamentGames([]);
    setParticipants([]);
    localStorage.removeItem(ACTIVE_TOURNAMENT_KEY);
  }, [activeTournament, user]);

  // ── Series score for current Bo3 round ──────────────────────────────────
  const currentRound = activeTournament?.current_round as RoundKey | undefined;
  const currentRoundGames = tournamentGames.filter(
    (tg) => activeTournament && tg.tournament_id === activeTournament.id && tg.round === currentRound
  );

  const isOwner = !!(activeTournament && user && activeTournament.user_id === user.id);

  return {
    activeTournament,
    tournamentGames,
    participants,
    pendingInvites,
    isOwner,
    currentRound: currentRound ?? null,
    currentRoundGameCount: currentRoundGames.length,
    isActive: !!activeTournament,
    isBo3Round: currentRound ? isBo3(currentRound) : false,
    loading,
    startTournament,
    linkGame,
    endSession,
    acceptInvite,
    declineInvite,
  };
}
