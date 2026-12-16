import { Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Friends } from "@/hooks/useFriends";
import { cn } from "@/lib/utils";

/** Add, answer or wait, depending on where you stand with them. Nothing once you're friends. */
export default function FriendButton({ id, friends: f, wide }: { id: string; friends: Friends; wide?: boolean }) {
  const standing = f.standing(id);
  const busy = f.busy === id;
  const size = wide ? "lg" as const : "sm" as const;
  const cls = cn(wide ? "flex-1" : "h-9 shrink-0 px-3.5");
  if (f.loading || standing === "friends") return null;
  if (standing === "outgoing") return <Button size={size} variant="outline" className={cls} disabled={busy} onClick={() => void f.cancel(id)}>Cancel request</Button>;
  if (standing === "incoming") {
    return (
      <span className={cn("flex gap-2", wide && "w-full")}>
        <Button size={size} className={cls} disabled={busy} onClick={() => void f.accept(id)}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Accept</Button>
        <Button size={size} variant="outline" className={cls} disabled={busy} onClick={() => void f.decline(id)}>Decline</Button>
      </span>
    );
  }
  return (
    <Button size={size} className={cls} disabled={busy} onClick={() => void f.add(id)}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} {wide ? "Add friend" : "Add"}
    </Button>
  );
}
