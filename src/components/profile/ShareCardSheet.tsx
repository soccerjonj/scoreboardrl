import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Link as LinkIcon, Loader2, Share2 } from "lucide-react";
import Logo from "@/components/ui/Logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { drawImage, inlined, shareImage } from "@/lib/shareImage";
import { RECAP_SITE } from "@/lib/sessionRecap";
import PlayerCard from "./PlayerCard";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; userId: string; card: ComponentProps<typeof PlayerCard> };

const WIDTH = 430;

export default function ShareCardSheet({ open, onOpenChange, userId, card }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-lg px-4 pb-0">
        <SheetTitle className="text-base">Share your card</SheetTitle>
        <SheetDescription className="sr-only">A picture of your Player Card</SheetDescription>
        {open && <Share userId={userId} card={card} />}
      </SheetContent>
    </Sheet>
  );
}

function Share({ userId, card }: Pick<Props, "userId" | "card">) {
  const { toast } = useToast();
  const node = useRef<HTMLDivElement>(null);
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const [image, setImage] = useState<Blob | "failed" | null>(null);

  useEffect(() => {
    let gone = false;
    inlined(card.avatarUrl).then((url) => { if (!gone) setAvatar(url); });
    return () => { gone = true; };
  }, [card.avatarUrl]);

  // Phones only allow sharing straight after a tap, so the image is made ahead of it.
  const draw = useCallback(async () => {
    setImage(null);
    try {
      setImage((await drawImage(node.current!, 1080 / WIDTH)) ?? "failed");
    } catch {
      setImage("failed");
    }
  }, []);
  useEffect(() => { if (avatar !== undefined) void draw(); }, [avatar, draw]);

  const share = async () => {
    if (image === "failed") { void draw(); return; }
    if (!image) return;
    const done = await shareImage(image, "player-card.png");
    if (done === "saved") toast({ title: "Image saved to your downloads" });
    if (done === "failed") toast({ title: "Couldn't share that", description: "Tap Share image to try again.", variant: "destructive" });
  };
  const copyLink = async () => {
    const url = `${window.location.origin}/profile/${userId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Profile link copied", description: "Anyone can open it, unless you turned off your public card in Settings." });
    } catch {
      toast({ title: "Profile link", description: url });
    }
  };

  return (
    <>
      <div className="mx-auto mt-4 max-w-[400px]"><PlayerCard {...card} shared /></div>
      <div className="sticky bottom-0 -mx-4 mt-5 flex gap-2 border-t border-border bg-card px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <Button className="flex-1" onClick={share} disabled={!image}>
          {image ? <Share2 className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
          {image === "failed" ? "Try the image again" : image ? "Share image" : "Making your image"}
        </Button>
        <Button variant="outline" onClick={copyLink}><LinkIcon className="h-4 w-4" /> Copy link</Button>
      </div>
      {/* In a zero-size clipping box: anything positioned off-screen comes out blank. */}
      <div aria-hidden className="pointer-events-none fixed left-0 top-0 h-0 w-0 overflow-hidden opacity-0">
        <div ref={node} className="bg-background p-5 font-sans text-foreground" style={{ width: WIDTH }}>
          <PlayerCard {...card} avatarUrl={avatar ?? null} shared />
          <div className="mt-4 flex items-center justify-between">
            <Logo size="sm" />
            <span className="text-[13px] text-muted-foreground">{RECAP_SITE}</span>
          </div>
        </div>
      </div>
    </>
  );
}
