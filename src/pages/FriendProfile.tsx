import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft, Link as LinkIcon, User } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { usePlayerProfile, type PlayerProfile } from "@/hooks/usePlayerProfile";
import { useFriends } from "@/hooks/useFriends";
import { useSeasonCard } from "@/hooks/useSeasonCard";
import { useToast } from "@/hooks/use-toast";
import FriendButton from "@/components/friends/FriendButton";
import PageSkeleton from "@/components/layout/PageSkeleton";
import GameList from "@/components/game/GameList";
import LoadFailed from "@/components/profile/LoadFailed";
import PlayerCard from "@/components/profile/PlayerCard";
import PublicProfile from "@/components/profile/PublicProfile";
import SeasonCards from "@/components/profile/SeasonCards";
import Trophies from "@/components/profile/Trophies";
import YouTwo from "@/components/profile/YouTwo";
import { fetchUserGames } from "@/lib/fetchGames";
import type { GGame } from "@/lib/gameView";
import { cardRows, seasonCards } from "@/lib/playerCard";
import { buildTarget } from "@/lib/playerMatch";
import { forgetReturn, rememberReturn } from "@/lib/returnTo";
import { useSeasons } from "@/lib/seasons";
import { squadRows, toRows } from "@/lib/statsEngine";

type Viewer = { userId: string; name: string | null; avatarUrl: string | null; games: GGame[] };

const FriendProfile = () => {
  const { userId } = useParams<{ userId: string }>();
  const { user, loading: authLoading } = useAuth();
  const { pathname } = useLocation();
  const { profile, state, retry } = usePlayerProfile(user ? userId : undefined);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (user) forgetReturn();
    else rememberReturn(pathname); // signing up shouldn't lose whose profile they came for
  }, [authLoading, user, pathname]);

  const viewerId = user?.id;
  useEffect(() => {
    if (!viewerId) return;
    let gone = false;
    Promise.all([
      supabase.from("profiles").select("rl_account_name, avatar_url").eq("user_id", viewerId).maybeSingle(),
      fetchUserGames(viewerId, 2000),
    ]).then(
      ([{ data }, games]) => { if (!gone) setViewer({ userId: viewerId, name: data?.rl_account_name ?? null, avatarUrl: data?.avatar_url ?? null, games }); },
      () => {}, // the rest of the page works without it
    );
    return () => { gone = true; };
  }, [viewerId]);

  if (!authLoading && !user && userId) return <PublicProfile userId={userId} />;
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
  const navigate = useNavigate();
  const friends = useFriends();
  const { target, cards, active, pick, otherRanks, trophies } = useSeasonCard(profile);
  const { info, games, userId } = profile;
  const name = info.name?.trim() || info.username || "Unknown player";

  // Your games, like every other record with them: theirs leave out any they haven't accepted.
  const { seasons } = useSeasons();
  const { played, thisSeason } = useMemo(() => {
    if (!viewer) return { played: [], thisSeason: [] };
    const you = buildTarget(viewer.userId, [viewer.name]);
    const rows = cardRows(toRows(viewer.games.map((g) => ({ ...g, game_players: g.game_players.map((p) => ({ ...p, team: p.team ?? "" })) })), you));
    const played = squadRows(rows, [{ key: "them", target }]);
    return { played, thisSeason: seasonCards(played, seasons).find((c) => c.number === active.number)?.rows ?? [] };
  }, [viewer, target, seasons, active.number]);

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
        <button type="button" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/friends"))} className="-ml-1.5 flex h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft aria-hidden className="h-5 w-5" /> Back
        </button>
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
          <div className="mt-3 flex empty:hidden"><FriendButton id={userId} friends={friends} wide /></div>
        </div>
        <div className="min-w-0 space-y-6">
          {viewer && (
            <YouTwo
              rows={thisSeason.length ? thisSeason : played}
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
              <GameList
                games={games} subject={target} subjectLabel={name} limit={5} readOnly
                colorOf={(p) => !p.user_id ? null : p.user_id === viewer?.userId ? "hsl(var(--primary))" : "hsl(var(--tier-platinum))"}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default FriendProfile;
