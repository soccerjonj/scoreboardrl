import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Check, Loader2, Trophy, User } from "lucide-react";
import { useTournamentSession, ROUND_LABELS, TOURNAMENT_TYPE_LABELS } from "@/hooks/useTournamentSession";
import type { GameMode, RoundKey, TournamentType } from "@/hooks/useTournamentSession";
import { isStale } from "@/lib/tournamentProgress";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

type FriendOption = { user_id: string; name: string; avatar_url: string | null };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MODES: GameMode[] = ["2v2", "3v3"];
const maxTeammates = (mode: GameMode) => (mode === "2v2" ? 1 : 2);

async function loadFriends(userId: string): Promise<FriendOption[]> {
  const { data: rows } = await supabase
    .from("friend_requests")
    .select("sender_id, receiver_id")
    .eq("status", "accepted")
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
  const ids = (rows ?? []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id)).filter((id): id is string => !!id);
  if (!ids.length) return [];
  const { data: profiles } = await supabase.from("profiles").select("user_id, username, rl_account_name, avatar_url").in("user_id", ids);
  return (profiles ?? []).map((p) => ({ user_id: p.user_id, name: p.rl_account_name ?? p.username ?? "Unknown", avatar_url: p.avatar_url ?? null }));
}

/** What you played last time, so a repeat run is one tap. */
async function loadLastSetup(userId: string) {
  const { data } = await supabase
    .from("tournaments")
    .select("id, game_mode, tournament_type, status, outcome, current_round, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);
  const last = data?.[0];
  if (!last) return null;
  const { data: roster } = await supabase.from("tournament_participants").select("user_id").eq("tournament_id", last.id);
  // Right after a run ends, say so: this sheet can look like the way back in.
  const round = ROUND_LABELS[last.current_round as RoundKey];
  const justEnded = last.status === "completed" && !isStale(last.created_at);
  return {
    ended: !justEnded ? null : last.outcome === "winner" ? "You won your last tournament."
      : last.outcome === "eliminated" ? `Your last tournament is over: you went out in ${round}.` : "Your last tournament is over.",
    mode: last.game_mode as GameMode,
    type: last.tournament_type as TournamentType,
    teammates: (roster ?? []).map((r) => r.user_id).filter((id) => id !== userId),
  };
}

const optionClass = (selected: boolean) =>
  cn(
    "min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors",
    selected ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground",
  );

export default function StartTournamentSheet({ open, onOpenChange }: Props) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { startTournament, isActive } = useTournamentSession();

  const [mode, setMode] = useState<GameMode>("2v2");
  const [type, setType] = useState<TournamentType>("soccar");
  const [teammates, setTeammates] = useState<string[]>([]);
  const [friends, setFriends] = useState<FriendOption[] | null>(null);
  const [starting, setStarting] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  // Once you've picked something, the last-time defaults stay out of the way.
  const touched = useRef(false);

  const userId = user?.id;
  useEffect(() => {
    if (!open || !userId) return;
    let cancelled = false;
    touched.current = false;
    Promise.all([loadFriends(userId), loadLastSetup(userId)])
      .then(([options, last]) => {
        if (cancelled) return;
        setFriends(options);
        setEnded(last?.ended ?? null);
        if (!last || touched.current) return;
        const lastMode = MODES.includes(last.mode) ? last.mode : "2v2";
        setMode(lastMode);
        setType(last.type in TOURNAMENT_TYPE_LABELS ? last.type : "soccar");
        setTeammates(last.teammates.filter((id) => options.some((f) => f.user_id === id)).slice(0, maxTeammates(lastMode)));
      })
      .catch(() => { if (!cancelled) setFriends([]); });
    return () => { cancelled = true; };
  }, [open, userId]);

  const pickMode = (next: GameMode) => {
    touched.current = true;
    setMode(next);
    setTeammates((prev) => prev.slice(0, maxTeammates(next)));
  };

  const toggleTeammate = (id: string) => {
    touched.current = true;
    setTeammates((prev) => {
      if (prev.includes(id)) return prev.filter((p) => p !== id);
      // In 2v2 there's one seat, so tapping someone else swaps them in.
      if (maxTeammates(mode) === 1) return [id];
      return prev.length < maxTeammates(mode) ? [...prev, id] : prev;
    });
  };

  const start = async () => {
    setStarting(true);
    try {
      await startTournament(mode, type, teammates);
      onOpenChange(false);
      navigate("/log-game");
    } catch {
      toast({ title: "Couldn't start the tournament", description: "Check your connection and try again.", variant: "destructive" });
    } finally {
      setStarting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto flex max-h-[90dvh] max-w-lg flex-col rounded-t-2xl">
        <SheetHeader className="text-left">
          <SheetTitle className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-gold" aria-hidden />
            Start a new tournament
          </SheetTitle>
          <SheetDescription>
            {isActive ? "This ends the tournament you have running now." : ended ? `${ended} This starts a new one.` : "Every game you log moves you through the bracket."}
          </SheetDescription>
        </SheetHeader>

        <div className="-mx-1 flex-1 space-y-5 overflow-y-auto px-1 py-4">
          <fieldset>
            <legend className="mb-2 text-xs font-semibold text-muted-foreground">Team size</legend>
            <div className="grid grid-cols-2 gap-2">
              {MODES.map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => pickMode(m)} className={optionClass(mode === m)}>
                  {m}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-semibold text-muted-foreground">Type</legend>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(TOURNAMENT_TYPE_LABELS) as TournamentType[]).map((t) => (
                <button key={t} type="button" aria-pressed={type === t} onClick={() => { touched.current = true; setType(t); }} className={optionClass(type === t)}>
                  {TOURNAMENT_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-xs font-semibold text-muted-foreground">
              {mode === "2v2" ? "Teammate" : "Teammates, up to 2"} (optional)
            </legend>
            <p className="mb-2 mt-0.5 text-xs text-muted-foreground">They get an invite. Once they join, they can log games too.</p>
            {friends === null ? (
              <Loader2 className="my-3 h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading friends" />
            ) : friends.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground">
                Add friends on ScoreboardRL to invite them here.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {friends.map((f) => {
                  const selected = teammates.includes(f.user_id);
                  const full = !selected && mode !== "2v2" && teammates.length >= maxTeammates(mode);
                  return (
                    <button
                      key={f.user_id}
                      type="button"
                      aria-pressed={selected}
                      disabled={full}
                      onClick={() => toggleTeammate(f.user_id)}
                      className={cn(optionClass(selected), "flex max-w-full items-center gap-2 disabled:opacity-40")}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
                        {f.avatar_url
                          ? <img src={f.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                          : <User className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
                      </span>
                      <span className="truncate">{f.name}</span>
                      {selected && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
        </div>

        <Button variant="hero" size="lg" className="w-full shrink-0" onClick={start} disabled={starting}>
          {starting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Start new {mode} {TOURNAMENT_TYPE_LABELS[type]}
        </Button>
      </SheetContent>
    </Sheet>
  );
}
