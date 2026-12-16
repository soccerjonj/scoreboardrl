import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as htmlToImage from "html-to-image";
import { format } from "date-fns";
import { Copy, Loader2, Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import GameSheet from "@/components/game/GameSheet";
import { averagesByMode, type GGame } from "@/lib/gameView";
import type { PlayerMatchTarget } from "@/lib/playerMatch";
import { buildSessionRecap, recapText, type Friend } from "@/lib/sessionRecap";
import RecapView from "./RecapView";
import RecapImage from "./RecapImage";

type Props = {
  /** Any game of the session. */
  gameId: string;
  onClose: () => void;
  /** Every game loaded: earlier ones decide what counts as a record. */
  games: GGame[];
  subject: PlayerMatchTarget;
  rlName: string | null;
};

/** As data, so a picture that can't be read across sites never spoils the image. */
async function inlined(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function loadPeople(userId: string): Promise<{ me: Partial<Friend>; friends: Friend[] }> {
  const { data: rows } = await supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted")
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
  const ids = [userId, ...(rows ?? []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id))];
  const { data } = await supabase.from("profiles").select("user_id, username, rl_account_name, avatar_url").in("user_id", ids);
  const all = (data ?? []).map((p) => ({ userId: p.user_id, name: p.rl_account_name ?? p.username ?? "Friend", avatarUrl: p.avatar_url }));
  return { me: all.find((p) => p.userId === userId) ?? {}, friends: all.filter((p) => p.userId !== userId) };
}

export default function RecapSheet({ gameId, onClose, games, subject, rlName }: Props) {
  const [open, setOpen] = useState(true);
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) { setOpen(false); setTimeout(onClose, 300); } }}>
      <SheetContent
        side="bottom"
        className="mx-auto max-w-lg px-4 pb-0 outline-none"
        // Start on the sheet itself, not with the first game highlighted.
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}
      >
        <SheetTitle className="text-base">Session recap</SheetTitle>
        <SheetDescription className="sr-only">How your games went</SheetDescription>
        <Recap gameId={gameId} games={games} subject={subject} rlName={rlName} />
      </SheetContent>
    </Sheet>
  );
}

function Recap({ gameId, games, subject, rlName }: Omit<Props, "onClose">) {
  const { toast } = useToast();
  const [people, setPeople] = useState<Awaited<ReturnType<typeof loadPeople>> | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const recap = useMemo(
    () => buildSessionRecap(games, gameId, subject, people?.friends, { ...people?.me, name: rlName ?? undefined }),
    [games, gameId, subject, rlName, people]
  );
  const newestFirst = useMemo(() => [...(recap?.games ?? [])].reverse().map((g) => g.view.game), [recap]);
  const averages = useMemo(() => averagesByMode(games, subject), [games, subject]);

  // The people in it, with their pictures ready to draw, before the image is made.
  useEffect(() => {
    let gone = false;
    const inGames = new Set(games.flatMap((g) => g.game_players.map((p) => p.user_id)));
    (async () => {
      const loaded = subject.userId ? await loadPeople(subject.userId).catch(() => null) : null;
      if (!loaded) { if (!gone) setPeople({ me: {}, friends: [] }); return; }
      const [mine, ...theirs] = await Promise.all(
        [loaded.me.avatarUrl ?? null, ...loaded.friends.map((f) => (inGames.has(f.userId) ? f.avatarUrl : null))].map(inlined)
      );
      if (!gone) setPeople({ me: { ...loaded.me, avatarUrl: mine }, friends: loaded.friends.map((f, i) => ({ ...f, avatarUrl: theirs[i] })) });
    })();
    return () => { gone = true; };
  }, [subject.userId]); // eslint-disable-line react-hooks/exhaustive-deps -- once per opening

  // Phones only allow sharing straight after a tap, so the image is made ahead of it.
  const node = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<Blob | "failed" | null>(null);
  const draw = useCallback(async () => {
    setImage(null);
    try {
      await document.fonts?.ready;
      const el = node.current!;
      const options = { width: el.offsetWidth, height: el.offsetHeight, pixelRatio: 1.5, backgroundColor: getComputedStyle(el).backgroundColor };
      await htmlToImage.toBlob(el, options); // Safari leaves fonts and pictures out of the first one
      setImage((await htmlToImage.toBlob(el, options)) ?? "failed");
    } catch {
      setImage("failed");
    }
  }, []);
  useEffect(() => { if (people && recap) void draw(); }, [people, recap, draw]);

  if (!recap) return <p className="py-10 text-center text-sm text-muted-foreground">There's nothing left to recap here.</p>;

  const share = async () => {
    if (image === "failed") { void draw(); return; }
    if (!image) return;
    const file = new File([image], `rocket-league-${format(new Date(recap.startAt), "yyyy-MM-dd")}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (err) {
        if ((err as Error).name !== "AbortError") toast({ title: "Couldn't share that", description: "Tap Share image to try again.", variant: "destructive" });
      }
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(image);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    toast({ title: "Image saved to your downloads" });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recapText(recap));
      toast({ title: "Recap copied" });
    } catch {
      toast({ title: "Couldn't copy that", variant: "destructive" });
    }
  };

  return (
    <>
      <div className="mt-4 text-sm">
        <RecapView recap={recap} onOpenGame={(id) => setOpen(newestFirst.findIndex((g) => g.id === id))} />
      </div>
      <div className="sticky bottom-0 -mx-4 mt-6 flex gap-2 border-t border-border bg-card px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <Button className="flex-1" onClick={share} disabled={!image}>
          {image ? <Share2 className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
          {image === "failed" ? "Try the image again" : image ? "Share image" : "Making your image"}
        </Button>
        <Button variant="outline" onClick={copy}><Copy className="h-4 w-4" /> Copy text</Button>
      </div>
      <RecapImage ref={node} recap={recap} />
      <GameSheet games={newestFirst} index={open} onIndexChange={setOpen} subject={subject} averages={averages} rlName={rlName} readOnly />
    </>
  );
}
