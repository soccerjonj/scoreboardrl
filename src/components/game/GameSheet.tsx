import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, ImageIcon, Pencil, Share2, Star, Trash2, Trophy, X as XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import PlayerStatsEditor from "@/components/game/PlayerStatsEditor";
import { matchesTarget, type PlayerMatchTarget } from "@/lib/playerMatch";
import { viewGame, type GGame, type GPlayer, type StatAverages } from "@/lib/gameView";
import { useGameActions, type PlayerEdit } from "@/hooks/useGameActions";
import { photoUrl } from "@/lib/storage";

type Props = {
  /** Games in list order (newest first); the sheet can step through them. */
  games: GGame[];
  index: number | null;
  onIndexChange: (i: number | null) => void;
  /** Whose games these are — "You" on your own lists, a friend on their profile. */
  subject: PlayerMatchTarget;
  subjectLabel?: string;
  averages: Record<string, StatAverages>;
  /** Hide edit/delete (e.g. profile activity, where rows lack ids). */
  readOnly?: boolean;
  rlName?: string | null;
  onGameChange?: (g: GGame) => void;
  onGameRemoved?: (id: string) => void;
};

const COLS = ["score", "goals", "assists", "saves", "shots"] as const;
const COL_LABEL = { score: "SCR", goals: "G", assists: "A", saves: "SV", shots: "SH" };

export default function GameSheet(props: Props) {
  const { games, index, onIndexChange } = props;
  const game = index != null ? games[index] : null;
  return (
    <Sheet open={!!game} onOpenChange={(o) => { if (!o) onIndexChange(null); }}>
      <SheetContent side="bottom" className="mx-auto max-w-lg px-4">
        {game && <GameDetail key={game.id} {...props} game={game} index={index!} />}
      </SheetContent>
    </Sheet>
  );
}

function GameDetail({ game, index, games, onIndexChange, subject, subjectLabel = "You", averages, readOnly, rlName = null, onGameChange, onGameRemoved }: Props & { game: GGame; index: number }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { saveEdits, deleteGame, removeFromProfile } = useGameActions(rlName);
  const v = viewGame(game, subject);
  const [editing, setEditing] = useState<PlayerEdit[] | null>(null);
  const [editResult, setEditResult] = useState(game.result);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "remove" | null>(null);
  const [photo, setPhoto] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const newer = index > 0 ? index - 1 : null;
  const older = index < games.length - 1 ? index + 1 : null;
  const at = new Date(game.played_at);
  const isCreator = !!user && game.created_by === user.id;
  const isLinked = !!user && game.game_players.some((p) => p.user_id === user.id);
  const canSeePhoto = !!game.screenshot_url && (isCreator || isLinked); // the server enforces this too
  const canEdit = !readOnly && (isCreator || isLinked) && game.game_players.every((p) => !!p.id);

  useEffect(() => {
    if (editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && newer != null) onIndexChange(newer);
      if (e.key === "ArrowRight" && older != null) onIndexChange(older);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newer, older, editing, onIndexChange]);

  const share = async () => {
    const me = v.me;
    const text = `${v.win ? "Win" : "Loss"} ${v.goalsFor}–${v.goalsAgainst} in ${v.modeLabel}`
      + (me ? ` · ${me.score} score, ${me.goals}G ${me.assists}A ${me.saves}SV${me.is_mvp ? " · MVP" : ""}` : "")
      + " · tracked on ScoreboardRL";
    try {
      if (navigator.share) await navigator.share({ text, url: window.location.origin });
      else { await navigator.clipboard.writeText(text); toast({ title: "Copied to clipboard" }); }
    } catch { /* share sheet dismissed */ }
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    const updated = await saveEdits(game, editing, editResult);
    setSaving(false);
    if (updated) { onGameChange?.(updated); setEditing(null); }
  };

  const destroy = async () => {
    const ok = confirm === "delete" ? await deleteGame(game) : await removeFromProfile(game.id);
    if (!ok) return;
    onIndexChange(null);
    onGameRemoved?.(game.id);
  };

  if (editing) {
    return (
      <div className="space-y-4">
        <SheetTitle className="text-base">Edit game</SheetTitle>
        <SheetDescription className="text-xs">Changes recalculate contribution and re-link renamed players.</SheetDescription>
        {isCreator && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Result">
            {(["win", "loss"] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={editResult === r}
                onClick={() => setEditResult(r)}
                className={cn(
                  "h-11 rounded-lg border text-sm font-semibold",
                  editResult !== r ? "border-border text-muted-foreground" : r === "win" ? "border-win bg-win/15 text-win" : "border-loss bg-loss/15 text-loss"
                )}
              >
                {r === "win" ? "Win" : "Loss"}
              </button>
            ))}
          </div>
        )}
        <PlayerStatsEditor
          players={editing.map((e) => ({ ...e, name: e.player_name, team: (game.game_players.find((p) => p.id === e.id)?.team ?? "blue") as "blue" | "orange", damage: 0 }))}
          onChange={(ps) => setEditing(ps.map((p, i) => ({ ...editing[i], player_name: p.name, score: p.score, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots, is_mvp: p.is_mvp })))}
          userRlName={rlName}
        />
        <div className="flex gap-2">
          <button onClick={() => setEditing(null)} className="h-12 flex-1 rounded-lg border border-border text-sm">Cancel</button>
          <button onClick={save} disabled={saving} className="h-12 flex-[2] rounded-lg bg-primary text-sm font-medium text-primary-foreground disabled:opacity-60">
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    );
  }

  const avg = averages[game.game_mode];
  const showAvg = !!v.me && !!avg && avg.games >= 3;
  const contribution = v.teamSize > 1 && v.me?.contribution_score ? Math.round(v.me.contribution_score * v.teamSize) : null;

  return (
    <div
      className="space-y-4"
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const s = touch.current; touch.current = null;
        if (!s) return;
        const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (dx > 0 && newer != null) onIndexChange(newer);
        if (dx < 0 && older != null) onIndexChange(older);
      }}
    >
      <div className="px-10 text-center">
        <SheetTitle className="truncate text-sm font-medium">{v.modeLabel}</SheetTitle>
        <SheetDescription className="text-2xs">{format(at, "EEE MMM d · h:mm a")}</SheetDescription>
      </div>

      {/* Result, with previous/next either side (kept clear of the close button) */}
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => newer != null && onIndexChange(newer)} disabled={newer == null} aria-label="Newer game"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground disabled:opacity-25">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-center">
          <div className="text-xs">
            <span className={cn("font-medium", v.win ? "text-win" : "text-loss")}>{v.win ? "Win" : "Loss"}</span>
            {v.mmrChange != null && (
              <span className="text-muted-foreground"> · <span className={v.mmrChange >= 0 ? "text-win" : "text-loss"}>{v.mmrChange >= 0 ? "+" : "−"}{Math.abs(v.mmrChange)} MMR</span>{v.me?.mmr ? ` · ${v.me.mmr.toLocaleString()}` : ""}</span>
            )}
            {game.division_change && game.division_change !== "none" && (
              <span className={game.division_change === "up" ? "text-win" : "text-loss"}> · Div {game.division_change === "up" ? "up" : "down"}</span>
            )}
          </div>
          <div className="mt-1 flex items-center justify-center gap-4 font-mono text-4xl font-medium">
            <span className={v.myTeam === "blue" ? "text-team-blue" : "text-team-orange"}>{v.goalsFor}</span>
            <span className="text-xl text-muted-foreground">–</span>
            <span className={v.oppTeam === "blue" ? "text-team-blue" : "text-team-orange"}>{v.goalsAgainst}</span>
          </div>
        </div>
        <button onClick={() => older != null && onIndexChange(older)} disabled={older == null} aria-label="Older game"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground disabled:opacity-25">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Scoreboard */}
      <div>
        <div className="grid grid-cols-[1fr_repeat(5,2.25rem)] gap-x-1 px-2 pb-1 font-mono text-2xs text-subtle">
          <span className="font-sans">Player</span>
          {COLS.map((c) => <span key={c} className="text-right">{COL_LABEL[c]}</span>)}
        </div>
        {[
          { team: v.myTeam, players: v.me ? [v.me, ...v.mates] : v.mates },
          { team: v.oppTeam, players: v.opps },
        ].map(({ team, players }) => (
          <div key={team} className="mb-1.5 overflow-hidden rounded-md">
            <div className={cn("h-0.5", team === "blue" ? "bg-team-blue" : "bg-team-orange")} />
            <div className={team === "blue" ? "bg-team-blue/10" : "bg-team-orange/10"}>
              {players.map((p, i) => <PlayerLine key={p.id ?? `${team}${i}`} p={p} subject={subject} subjectLabel={subjectLabel} />)}
            </div>
          </div>
        ))}
      </div>

      {/* vs average */}
      {showAvg && (
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-sm font-medium">vs {subjectLabel === "You" ? "your" : `${subjectLabel}'s`} average</span>
            <span className="text-2xs text-subtle">{avg.games} {game.game_mode} games</span>
          </div>
          <div className="space-y-1.5">
            {COLS.map((k) => {
              const val = v.me![k], a = avg[k];
              const diff = val - a;
              const width = a > 0 ? Math.min(100, (val / (a * 2)) * 100) : val > 0 ? 100 : 0;
              const good = diff > a * 0.05, bad = diff < -a * 0.05;
              return (
                <div key={k} className="grid grid-cols-[3.25rem_1fr_3rem] items-center gap-2 text-xs">
                  <span className="capitalize text-muted-foreground">{k}</span>
                  <div className="relative h-1.5 rounded-full bg-secondary">
                    <div className={cn("h-full rounded-full", good ? "bg-win" : bad ? "bg-loss" : "bg-muted-foreground")} style={{ width: `${width}%` }} />
                    <div className="absolute inset-y-[-3px] left-1/2 w-px bg-muted-foreground" aria-hidden />
                  </div>
                  <span className={cn("text-right font-mono", good ? "text-win" : bad ? "text-loss" : "text-muted-foreground")}>
                    {diff >= 0 ? "+" : "−"}{k === "score" ? Math.round(Math.abs(diff)) : Math.abs(diff).toFixed(1)}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-2xs text-subtle">Middle line is your usual game.</p>
        </div>
      )}

      {/* Contribution */}
      {contribution != null && (
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-baseline justify-between text-sm">
            <span>{subjectLabel === "You" ? "Your" : `${subjectLabel}'s`} contribution</span>
            <span className="font-mono">{contribution}</span>
          </div>
          <div className="relative mt-2 h-1.5 rounded-full bg-secondary">
            <div className={cn("h-full rounded-full", contribution >= 110 ? "bg-win" : contribution <= 90 ? "bg-loss" : "bg-foreground")}
              style={{ width: `${Math.min(100, contribution / 2)}%` }} />
            <div className="absolute inset-y-[-3px] left-1/2 w-px bg-muted-foreground" aria-hidden />
          </div>
          <div className="mt-1 flex justify-between text-2xs text-subtle"><span>0</span><span>100 = fair share</span><span>200</span></div>
        </div>
      )}

      {v.tournamentId && (
        <Link to={`/tournaments?focus=${v.tournamentId}`} className="flex items-center justify-between rounded-xl border border-gold/30 px-3 py-2.5 text-sm text-gold">
          <span className="flex items-center gap-2"><Trophy className="h-4 w-4" aria-hidden /> View tournament run</span>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      )}

      {/* Actions */}
      {confirm ? (
        <div className="rounded-xl border border-loss/40 p-3 text-sm">
          <p>{confirm === "delete" ? "Delete this game for everyone? This can't be undone." : "Remove this game from your profile? It stays for the other players."}</p>
          <div className="mt-3 flex gap-2">
            <button onClick={() => setConfirm(null)} className="h-11 flex-1 rounded-lg border border-border">Cancel</button>
            <button onClick={destroy} className="h-11 flex-1 rounded-lg bg-loss font-medium text-white">{confirm === "delete" ? "Delete" : "Remove"}</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          {canSeePhoto && (
            <ActionButton onClick={() => setPhoto(true)} icon={<ImageIcon className="h-4 w-4" />} label="Photo" />
          )}
          {canEdit && (
            <ActionButton
              onClick={() => { setEditResult(game.result); setEditing(game.game_players.map((p) => ({ id: p.id!, player_name: p.player_name, score: p.score, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots, is_mvp: p.is_mvp }))); }}
              icon={<Pencil className="h-4 w-4" />} label="Edit"
            />
          )}
          <ActionButton onClick={share} icon={<Share2 className="h-4 w-4" />} label="Share" />
          {!readOnly && isCreator && (
            <button onClick={() => setConfirm("delete")} aria-label="Delete game" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-loss">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          {!readOnly && !isCreator && isLinked && (
            <button onClick={() => setConfirm("remove")} aria-label="Remove from my profile" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-loss">
              <XIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {canSeePhoto && (
        <Dialog open={photo} onOpenChange={setPhoto}>
          <DialogContent className="w-[calc(100%-1rem)] max-w-2xl p-2">
            <DialogTitle className="sr-only">Scoreboard photo</DialogTitle>
            <ScoreboardPhoto saved={game.screenshot_url!} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function ScoreboardPhoto({ saved }: { saved: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    photoUrl(saved).then((url) => current && setSrc(url), () => current && setFailed(true));
    return () => { current = false; };
  }, [saved]);
  if (failed) return <p role="status" className="py-12 text-center text-sm text-muted-foreground">Couldn't open this photo. It may have been deleted: photos are kept for 30 days.</p>;
  if (!src) return <div role="status" aria-label="Loading photo" className="aspect-video w-full animate-pulse rounded-lg bg-muted" />;
  return <img src={src} onError={() => setFailed(true)} alt="Original scoreboard photo" className="w-full rounded-lg" />;
}

function ActionButton({ onClick, icon, label }: { onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button onClick={onClick} className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border text-sm hover:bg-secondary/60">
      {icon} {label}
    </button>
  );
}

function PlayerLine({ p, subject, subjectLabel }: { p: GPlayer; subject: PlayerMatchTarget; subjectLabel: string }) {
  const isSubject = matchesTarget(p, subject);
  const name = isSubject ? subjectLabel : p.player_name;
  return (
    <div className={cn("grid grid-cols-[1fr_repeat(5,2.25rem)] items-center gap-x-1 px-2 py-2 text-sm", isSubject && "font-medium")}>
      <span className="flex min-w-0 items-center gap-1">
        {p.user_id && !isSubject ? (
          <Link to={`/profile/${p.user_id}`} className="truncate underline decoration-muted-foreground/40 underline-offset-2 hover:text-primary">{name}</Link>
        ) : (
          <span className={cn("truncate", isSubject ? "text-primary" : "text-muted-foreground")}>{name}</span>
        )}
        {p.is_mvp && <Star className="h-3 w-3 shrink-0 fill-gold text-gold" aria-label="MVP" />}
      </span>
      {COLS.map((c) => (
        <span key={c} className={cn("text-right font-mono", c === "score" || isSubject ? "text-foreground" : "text-muted-foreground")}>{p[c]}</span>
      ))}
    </div>
  );
}
