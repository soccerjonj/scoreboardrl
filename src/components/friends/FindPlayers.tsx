import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Search, Share2 } from "lucide-react";
import { Face } from "@/components/profile/PlaysWith";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { PERSON, bestRanks, handleOf, personName, type Friends, type Person } from "@/hooks/useFriends";
import { supabase } from "@/integrations/supabase/client";
import { rankName } from "@/lib/rankNames";
import { tierTextClass } from "@/lib/rankColors";
import FriendButton from "./FriendButton";

/** Share a link to your profile: whoever opens it can add you, signing up first if they need to. */
export function useInvite() {
  const { user } = useAuth();
  const { toast } = useToast();
  return async () => {
    const url = `${window.location.origin}/profile/${user?.id}`;
    try {
      if (navigator.share) await navigator.share({ title: "ScoreboardRL", text: "Add me on ScoreboardRL", url });
      else { await navigator.clipboard.writeText(url); toast({ title: "Invite link copied" }); }
    } catch (err) {
      if ((err as Error).name !== "AbortError") toast({ title: "Your invite link", description: url });
    }
  };
}

/** Find somebody by name, or send them a link. */
export default function FindPlayers({ friends }: { friends: Friends }) {
  const { user } = useAuth();
  const invite = useInvite();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; people: Person[]; ranks: Map<string, string> } | null>(null);
  const [failed, setFailed] = useState(false);
  // Commas, brackets and wildcards mean something to the search itself.
  const q = query.trim().replace(/[,()%*\\"]/g, "");

  useEffect(() => {
    if (!q || !user) return;
    let gone = false;
    setFailed(false);
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.from("profiles").select(PERSON).or(`username.ilike.%${q}%,rl_account_name.ilike.%${q}%`).neq("user_id", user.id).limit(8);
      const people = (data ?? []) as Person[];
      const ranks = await bestRanks(people.map((p) => p.user_id)).catch(() => new Map<string, string>());
      if (gone) return;
      setFailed(!!error);
      setFound({ q, people, ranks });
    }, 350);
    return () => { gone = true; clearTimeout(timer); };
  }, [q, user]);

  const searching = !!q && found?.q !== q;
  return (
    <div className="space-y-3">
      <div className="relative">
        {searching ? <Loader2 aria-hidden className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 animate-spin text-muted-foreground" /> : <Search aria-hidden className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />}
        <Input type="search" aria-label="Find a player" placeholder="Find a player by name" value={query} onChange={(e) => setQuery(e.target.value)} className="h-11 pl-9" />
      </div>
      {!!q && found?.q === q && (
        found.people.length ? (
          <div className="divide-y divide-border">
            {found.people.map((p) => {
              const rank = found.ranks.get(p.user_id);
              return (
                <div key={p.user_id} className="flex items-center gap-3 py-2.5">
                  <Link to={`/profile/${p.user_id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Face name={personName(p)} url={p.avatar_url} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{personName(p)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{rank ? <span className={tierTextClass(rank)}>{rankName(rank, null)}</span> : handleOf(p) ?? "No rank yet"}</span>
                    </span>
                  </Link>
                  {friends.standing(p.user_id) === "friends" ? <span className="text-xs text-muted-foreground">Friends</span> : <FriendButton id={p.user_id} friends={friends} />}
                </div>
              );
            })}
          </div>
        ) : <p className="py-2 text-sm text-muted-foreground">{failed ? "The search didn't work. Try again." : `Nobody called "${query.trim()}" yet. Send them your link instead.`}</p>
      )}
      <Button variant="outline" size="lg" className="w-full" onClick={() => void invite()}><Share2 className="h-4 w-4" /> Send an invite link</Button>
    </div>
  );
}
