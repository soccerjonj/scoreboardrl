import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft, Link as LinkIcon, User } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { usePlayerProfile, type PlayerProfile } from "@/hooks/usePlayerProfile";
import { useSeasonCard } from "@/hooks/useSeasonCard";
import { useToast } from "@/hooks/use-toast";
import PageSkeleton from "@/components/layout/PageSkeleton";
import GameList from "@/components/game/GameList";
import LoadFailed from "@/components/profile/LoadFailed";
import PlayerCard from "@/components/profile/PlayerCard";
import SeasonCards from "@/components/profile/SeasonCards";
import Trophies from "@/components/profile/Trophies";
import YouTwo from "@/components/profile/YouTwo";
import { cardRows } from "@/lib/playerCard";
import { buildTarget } from "@/lib/playerMatch";
import { toRows } from "@/lib/statsEngine";

type Viewer = { userId: string; name: string | null; avatarUrl: string | null };

const FriendProfile = () => {
  const { userId } = useParams<{ userId: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { profile, state, retry } = usePlayerProfile(user ? userId : undefined);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

  const viewerId = user?.id;
  useEffect(() => {
    if (!viewerId) return;
    let gone = false;
    supabase.from("profiles").select("rl_account_name, avatar_url").eq("user_id", viewerId).maybeSingle().then(
      ({ data }) => { if (!gone) setViewer({ userId: viewerId, name: data?.rl_account_name ?? null, avatarUrl: data?.avatar_url ?? null }); },
      () => {},
    );
    return () => { gone = true; };
  }, [viewerId]);

  if (user && userId === user.id) return <Navigate to="/profile" replace />;
  if (state === "missing") {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center">
        <User aria-hidden className="h-12 w-12 text-subtle" />
        <p className="font-semibold">Player not found</p>
        <p className="text-sm text-muted-foreground">This profile doesn't exist any more.</p>
      </div>
    );
  }
  if (state === "failed") return <LoadFailed onRetry={retry} />;
  if (authLoading || !profile) return <PageSkeleton />;
  return <Theirs key={profile.userId} profile={profile} viewer={viewer} />;
};

function Theirs({ profile, viewer }: { profile: PlayerProfile; viewer: Viewer | null }) {
  const { toast } = useToast();
  const { target, cards, active, pick, otherRanks, trophies } = useSeasonCard(profile);
  const { info, games, userId } = profile;
  const name = info.name?.trim() || info.username || "Unknown player";

  // Their games that you were in too, from your seat. The results are theirs,
  // which are yours as well in every game YouTwo counts: ones on the same team.
  const shared = useMemo(() => {
    if (!viewer) return [];
    return cardRows(toRows(games.map((g) => ({ ...g, game_players: g.game_players.map((p) => ({ ...p, team: p.team ?? "" })) })), buildTarget(viewer.userId, [viewer.name])));
  }, [games, viewer]);
  const ids = useMemo(() => new Set(active.rows.map((r) => r.game.id)), [active.rows]);
  const thisSeason = useMemo(() => shared.filter((r) => ids.has(r.game.id)), [shared, ids]);

  const copyLink = async () => {
    const url = `${window.location.origin}/profile/${userId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Profile link copied" });
    } catch {
      toast({ title: "Profile link", description: url });
    }
  };

  return (
    <div className="pb-4">
      <div className="mb-3 flex items-center justify-between">
        <Link to="/friends" className="-ml-1.5 flex h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft aria-hidden className="h-5 w-5" /> Friends
        </Link>
        <button type="button" onClick={copyLink} aria-label="Copy profile link" className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
          <LinkIcon className="h-4 w-4" />
        </button>
      </div>
      <div className="grid gap-6 md:grid-cols-[minmax(0,400px)_minmax(0,1fr)] md:gap-8">
        <div className="md:sticky md:top-20 md:self-start">
          <PlayerCard
            title={active.title} name={name} avatarUrl={info.avatarUrl} bio={info.bio} car={info.car}
            rows={active.rows} rank={active.rank} otherRanks={otherRanks} mine={false}
          />
        </div>
        <div className="min-w-0 space-y-6">
          {viewer && (
            <YouTwo
              rows={thisSeason.length ? thisSeason : shared}
              title={thisSeason.length ? active.title : "All time"}
              you={{ name: viewer.name ?? "You", avatarUrl: viewer.avatarUrl }}
              them={{ userId, name, avatarUrl: info.avatarUrl, target }}
            />
          )}
          {trophies.length > 0 && <Trophies trophies={trophies} games={games} subject={target} subjectLabel={name} />}
          <SeasonCards cards={cards} active={active.number} onPick={pick} />
          {games.length > 0 && (
            <section>
              <h2 className="mb-2.5 text-base font-semibold">Recent games</h2>
              <GameList games={games} subject={target} subjectLabel={name} limit={5} readOnly />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default FriendProfile;
