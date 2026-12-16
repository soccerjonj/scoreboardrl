import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ChevronRight, Loader2, Trash2, X } from "lucide-react";
import GameRow from "@/components/game/GameRow";
import PlayerStatsEditor from "@/components/game/PlayerStatsEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { useNotifications } from "@/hooks/useNotifications";
import { modeName, viewGame } from "@/lib/gameView";
import {
  asGame, canSave, clearNight, editGame, flipGuessed, meIn, moveGuessed, pickMe, recheck, removeGame, retryFailed, saveNight, setUnrankedType,
  type Night, type NightGame,
} from "@/lib/nightLog";
import { buildTarget } from "@/lib/playerMatch";
import { cn } from "@/lib/utils";

const MODES = ["1v1", "2v2", "3v3", "4v4", "rumble_3v3", "hoops_2v2", "snowday_3v3", "dropshot_3v3", "heatseeker_2v2"] as const;
const games = (n: number) => `${n} ${n === 1 ? "game" : "games"}`;
const photos = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
/** What a datetime-local box takes: the phone's own time, without a zone. */
const local = (at: number) => format(at, "yyyy-MM-dd'T'HH:mm");

/** A night of photos: read in the background, checked in one list, saved together. */
export default function NightLog({ night, tournament }: { night: Night; tournament: boolean }) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const { sendNotification } = useNotifications();
  const [open, setOpen] = useState<number | null>(null);
  const [newestId, setNewestId] = useState<string | null>(null);
  const subject = useMemo(() => buildTarget(night.userId, [night.rlName]), [night.userId, night.rlName]);

  const list = useMemo(() => [...night.games].sort((a, b) => a.at - b.at || a.id - b.id), [night.games]);
  const reading = list.filter((g) => g.status === "waiting" || g.status === "reading").length;
  const failed = list.filter((g) => g.status === "failed").length;
  const ready = list.filter((g) => canSave(g) || g.status === "saving");
  const saved = list.filter((g) => g.status === "saved");
  const who = list.filter((g) => g.status === "ready" && !g.logged && !meIn(g)).length;
  const skipped = list.filter((g) => g.logged).length;
  const left = list.filter((g) => g.status !== "saved");
  const guessed = left.filter((g) => g.guessed);
  const unranked = left.filter((g) => g.unranked && g.status === "ready" && !g.logged);

  // Closing the app would lose them; moving between tabs doesn't.
  const atRisk = ready.length > 0 || reading > 0;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  const save = async () => {
    const r = await saveNight();
    if (r.newestId) setNewestId((id) => id ?? r.newestId);
    for (const n of r.notify) {
      void sendNotification(n.userId, "game_shared", "New game logged", undefined, { game_id: n.gameId, requires_approval: n.pending });
    }
    if (r.failed) toast({ title: `${games(r.failed)} didn't save`, description: "They're still in the list. Tap Save to try again.", variant: "destructive" });
    if (r.saved) window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const wins = saved.filter((g) => g.result === "win").length;
  const mmr = saved.map((g) => (g.type === "competitive" ? meIn(g)?.mmr_change : null)).filter((m): m is number => m != null);
  const current = list.find((g) => g.id === open) ?? null;

  return (
    <div className="space-y-4">
      {saved.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">{games(saved.length)} saved</p>
          <p className="mt-1 flex items-baseline gap-3 font-mono text-5xl font-semibold tracking-tight">
            {wins}–{saved.length - wins}
            {mmr.length > 0 && (
              <span className={cn("text-xl", mmr.reduce((a, b) => a + b, 0) >= 0 ? "text-win" : "text-loss")}>{signed(mmr.reduce((a, b) => a + b, 0))} MMR</span>
            )}
          </p>
          <div className="mt-4 flex gap-2">
            {newestId && <Button size="lg" className="flex-1" onClick={() => { if (!left.some(canSave)) clearNight(); navigate(`/games?recap=${newestId}`); }}>See the recap</Button>}
            <Button size="lg" variant="outline" className="flex-1" onClick={clearNight} disabled={night.saving}>{left.some(canSave) ? "Discard the rest" : "Log more"}</Button>
          </div>
        </section>
      )}

      {left.length > 0 && (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">{saved.length ? `${photos(left.length)} left` : "Your games"}</h1>
              <p className="text-sm text-muted-foreground" role="status">
                {reading > 0 ? `Reading ${photos(list.length)}. ${list.length - reading} done.` : "Tap a game to check or fix it."}
              </p>
            </div>
            {!saved.length && (
              <button type="button" onClick={clearNight} disabled={night.saving} aria-label="Cancel and go back" className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
          {reading > 0 && (
            <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-border">
              <div className="h-full bg-primary" style={{ width: `${((list.length - reading) / list.length) * 100}%` }} />
            </div>
          )}

          {reading === 0 && unranked.length > 0 && (
            <Panel title={unranked.length === 1 ? "1 game shows no rank" : `${unranked.length} games show no rank`} text={`${unranked.length === 1 ? "Was it a tournament game?" : "Were they tournament games?"}${tournament
              ? " They'll count in your stats, but they won't move your bracket. For that, log them one at a time." : ""}`}>
              <label className="block text-xs text-muted-foreground">
                Last game ended
                <Input
                  type="datetime-local" className="mt-1" max={local(Date.now())} value={local(Math.max(...guessed.map((g) => g.at)))}
                  onChange={(e) => { const at = Date.parse(e.target.value); if (at) moveGuessed(Math.min(at, Date.now())); }}
                />
              </label>
              {guessed.length > 1 && <Button variant="outline" className="w-full" onClick={flipGuessed}>Reverse the order</Button>}
            </Panel>
          )}

          <div className="space-y-1">
            {left.map((g, i) => (
              <div key={g.id}>
                {(i === 0 || !sameDay(left[i - 1].at, g.at)) && <h2 className={cn("px-0.5 pb-1.5 text-sm font-medium", i > 0 && "pt-3")}>{format(g.at, "EEEE, MMM d")}</h2>}
                <Item game={g} night={night} subject={subject} onOpen={() => setOpen(g.id)} />
              </div>
            ))}
          </div>

          <div
            className="sticky z-30 -mx-4 space-y-2 border-t border-border bg-background px-4 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:px-0"
            style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 4rem)" }}
          >
            {reading === 0 && (failed > 0 || who > 0 || skipped > 0) && (
              <p className="text-center text-xs text-muted-foreground">
                {[who && `${games(who)} need${who === 1 ? "s" : ""} you to say which player you are`, failed && `${photos(failed)} couldn't be read`, skipped && `${skipped} left out`].filter(Boolean).join(" · ")}
              </p>
            )}
            <div className="flex gap-2">
              {reading === 0 && failed > 0 && <Button size="lg" variant="outline" onClick={() => void retryFailed()} disabled={night.saving}>Read again</Button>}
              <Button size="lg" className="flex-1" onClick={save} disabled={night.saving || reading > 0 || !ready.length}>
                {(night.saving || reading > 0) && <Loader2 className="h-4 w-4 animate-spin" />}
                {night.saving ? "Saving" : reading > 0 ? "Reading your photos" : ready.length ? `Save ${games(ready.length)}` : "Nothing to save yet"}
              </Button>
            </div>
          </div>
        </>
      )}

      <Sheet open={!!current && current.status !== "saved"} onOpenChange={(o) => { if (!o) { if (open) void recheck(open); setOpen(null); } }}>
        <SheetContent side="bottom" className="mx-auto max-w-lg px-4" onOpenAutoFocus={(e) => e.preventDefault()}>
          {current && <Edit game={current} rlName={night.rlName} onDone={() => { void recheck(current.id); setOpen(null); }} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

const Panel = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <section className="space-y-3 rounded-xl border border-gold/40 bg-card p-4">
    <div>
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
    </div>
    {children}
  </section>
);

/** Why a game won't be saved as it is, if there's a reason. */
function issue(g: NightGame): string | null {
  if (g.status === "failed") return g.error ?? "Couldn't read this photo.";
  if (g.status !== "ready") return null;
  if (g.error) return `Didn't save: ${g.error}`;
  if (g.logged?.by === "you") return "Already logged, so it's left out.";
  if (g.logged?.by === "again") return "The same game twice, so this one's left out.";
  if (g.logged) return g.logged.pending ? `${g.logged.name} already logged this. Accept it in Notifications.` : `${g.logged.name} already logged this, so it's left out.`;
  return meIn(g) ? null : "Which player are you? Tap to choose.";
}

function Item({ game, night, subject, onOpen }: { game: NightGame; night: Night; subject: ReturnType<typeof buildTarget>; onOpen: () => void }) {
  const problem = issue(game);
  if (game.status === "waiting" || game.status === "reading") {
    return (
      <div className="flex h-14 items-center gap-3 rounded-lg bg-card px-4 text-sm text-muted-foreground">
        <Loader2 className={cn("h-4 w-4", game.status === "reading" ? "animate-spin text-primary" : "opacity-40")} />
        {game.status === "reading" ? "Reading" : "Waiting"}
        <span className="ml-auto text-2xs">{format(game.at, "h:mm")}</span>
      </div>
    );
  }
  if (game.status === "failed") {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-card py-1.5 pl-4 pr-1">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-1.5 text-left">
          <span className="block text-sm">Couldn't read this photo</span>
          <span className="block text-xs text-muted-foreground">{problem}</span>
        </button>
        <button type="button" onClick={() => removeGame(game.id)} aria-label="Remove this photo" className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-foreground"><Trash2 className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <div className={cn(game.logged && "opacity-55", game.status === "saving" && "animate-pulse")}>
      <GameRow
        view={viewGame(asGame(game, night.userId), subject)}
        colorOf={(p) => (p.user_id ? "hsl(var(--tier-platinum))" : null)}
        onClick={onOpen}
        missing="Your name wasn't found"
      />
      {problem && (
        <button type="button" onClick={onOpen} className="flex w-full items-center gap-1 px-3 pb-2 pt-1 text-left text-xs text-gold">
          <span className="flex-1">{problem}</span>{!game.logged && <ChevronRight aria-hidden className="h-3.5 w-3.5" />}
        </button>
      )}
    </div>
  );
}

function Edit({ game: g, rlName, onDone }: { game: NightGame; rlName: string | null; onDone: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  useEffect(() => {
    const u = URL.createObjectURL(g.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [g.file]);
  const me = meIn(g);

  return (
    <div className="space-y-4">
      <SheetTitle className="text-base">{g.status === "failed" ? "Couldn't read this photo" : "Check this game"}</SheetTitle>
      <SheetDescription className="sr-only">Fix anything the photo reader got wrong</SheetDescription>
      {url && (
        <button type="button" onClick={() => setBig((b) => !b)} aria-label={big ? "Make the photo smaller" : "Make the photo bigger"} className="block w-full overflow-hidden rounded-lg border border-border">
          <img src={url} alt="Your scoreboard" onError={() => setUrl(null)} className={cn("w-full bg-background", big ? "max-h-[70vh] object-contain" : "max-h-36 object-cover")} />
        </button>
      )}

      {g.status === "failed" ? (
        <p className="text-sm text-muted-foreground">{g.error} You can tap Read again, or remove it and enter the game by hand.</p>
      ) : (
        <>
          {!me && (
            <div className="space-y-2.5 rounded-xl border border-gold/50 p-4">
              <p className="font-semibold">Which one is you?</p>
              <p className="text-sm text-muted-foreground">{rlName ? `We couldn't find ${rlName} on this scoreboard.` : "Tap your name so it counts for you."}</p>
              <div className="flex flex-wrap gap-2">
                {g.players.filter((p) => p.name.trim()).map((p) => (
                  <button key={`${p.team}-${p.name}`} type="button" onClick={() => void pickMe(g.id, p.name)}
                    className={cn("h-10 rounded-md border px-3.5 text-sm font-medium", p.team === "blue" ? "border-team-blue/40" : "border-team-orange/40")}>{p.name}</button>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {(["win", "loss"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={g.result === r} onClick={() => editGame(g.id, { result: r })}
                className={cn("h-11 rounded-md border text-sm font-semibold", g.result !== r ? "border-border text-muted-foreground" : r === "win" ? "border-win bg-win/15 text-win" : "border-loss bg-loss/15 text-loss")}>
                {r === "win" ? "Win" : "Loss"}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select value={g.mode} onValueChange={(v) => editGame(g.id, { mode: v as NightGame["mode"] })}>
              <SelectTrigger aria-label="Playlist"><SelectValue /></SelectTrigger>
              <SelectContent>{MODES.map((m) => <SelectItem key={m} value={m}>{modeName(m)}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={g.type} onValueChange={(v) => editGame(g.id, { type: v as NightGame["type"] })}>
              <SelectTrigger aria-label="Kind of game"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="competitive">Ranked</SelectItem>
                <SelectItem value="tournament">Tournament</SelectItem>
                <SelectItem value="casual">Casual</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="block text-xs text-muted-foreground">
            Played at
            <Input type="datetime-local" className="mt-1" max={local(Date.now())} value={local(g.at)}
              onChange={(e) => { const at = Date.parse(e.target.value); if (at) editGame(g.id, { at: Math.min(at, Date.now()) }); }} />
          </label>
          <PlayerStatsEditor players={g.players} userRlName={g.me} showDamage={g.mode === "dropshot_3v3"} onChange={(players) => editGame(g.id, { players })} />
        </>
      )}
      <div className="flex gap-2 pb-2">
        <Button variant="outline" size="lg" onClick={() => { removeGame(g.id); onDone(); }}><Trash2 className="h-4 w-4" /> Remove</Button>
        <Button size="lg" className="flex-1" onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
