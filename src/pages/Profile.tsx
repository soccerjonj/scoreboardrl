import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera, ChevronRight, Pencil, Share2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePlayerProfile, type PlayerProfile } from "@/hooks/usePlayerProfile";
import { useSeasonCard } from "@/hooks/useSeasonCard";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { Button, buttonVariants } from "@/components/ui/button";
import EditProfile from "@/components/profile/EditProfile";
import LoadFailed from "@/components/profile/LoadFailed";
import PlayerCard from "@/components/profile/PlayerCard";
import PlaysWith from "@/components/profile/PlaysWith";
import SeasonCards from "@/components/profile/SeasonCards";
import ShareCardSheet from "@/components/profile/ShareCardSheet";
import Trophies from "@/components/profile/Trophies";

const Profile = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { profile, state, retry, setProfile } = usePlayerProfile(user?.id);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

  if (!authLoading && user && !profile && state !== "loading") return <LoadFailed onRetry={retry} />;
  if (authLoading || !user || !profile) return <PageSkeleton />;

  if (editing) {
    const close = () => { setEditing(false); window.scrollTo(0, 0); };
    return (
      <EditProfile
        userId={user.id}
        info={profile.info}
        ranks={profile.ranks}
        onAvatar={(avatarUrl) => setProfile((p) => p && { ...p, info: { ...p.info, avatarUrl } })}
        onSaved={({ ranks, ...info }) => { setProfile((p) => p && { ...p, ranks, info: { ...p.info, ...info } }); close(); }}
        onCancel={close}
      />
    );
  }
  return (
    <MyProfile
      profile={profile}
      hidden={user.user_metadata?.hidden_teammates as string[] | undefined}
      onEdit={() => { setEditing(true); window.scrollTo(0, 0); }}
    />
  );
};

function MyProfile({ profile, hidden, onEdit }: { profile: PlayerProfile; hidden?: string[]; onEdit: () => void }) {
  const { target, every, cards, active, pick, otherRanks, trophies, next } = useSeasonCard(profile);
  const [sharing, setSharing] = useState(false);
  const hiddenIds = useMemo(() => hidden ?? [], [hidden]);
  const { info, games, tournaments, userId } = profile;
  const card = {
    title: active.title, name: info.name?.trim() || info.username || "Player", avatarUrl: info.avatarUrl, bio: info.bio, car: info.car,
    rows: active.rows, rank: active.rank, otherRanks, mine: true,
  };

  return (
    <div className="pb-4">
      <h1 className="mb-4 text-xl font-semibold">Profile</h1>
      <div className="grid gap-6 md:grid-cols-[minmax(0,400px)_minmax(0,1fr)] md:gap-8">
        <div className="space-y-3 md:sticky md:top-20 md:self-start">
          <PlayerCard {...card} />
          {games.length ? (
            <div className="grid grid-cols-[2fr_1fr] gap-2">
              <Button size="lg" onClick={() => setSharing(true)}><Share2 /> Share card</Button>
              <Button size="lg" variant="outline" onClick={onEdit}><Pencil /> Edit</Button>
            </div>
          ) : (
            <div className="grid grid-cols-[2fr_1fr] gap-2">
              <Link to="/log-game" className={buttonVariants({ size: "lg" })}><Camera /> Log your first game</Link>
              <Button size="lg" variant="outline" onClick={onEdit}><Pencil /> Edit</Button>
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <Trophies trophies={trophies} games={games} subject={target} next={next} />
          <PlaysWith userId={userId} rows={every} hidden={hiddenIds} />
          <SeasonCards cards={cards} active={active.number} onPick={pick} />
          <nav aria-label="More about you" className="divide-y divide-border overflow-hidden rounded-[10px] border border-border bg-card text-sm">
            {[
              { to: "/stats", label: "All stats" },
              { to: "/games", label: "All games", count: games.length },
              { to: "/tournaments", label: "Tournaments", count: tournaments.length },
            ].map((l) => (
              <Link key={l.to} to={l.to} className="flex h-12 items-center gap-2 px-3 hover:bg-secondary">
                <span className="flex-1">{l.label}</span>
                {!!l.count && <span className="font-mono text-muted-foreground">{l.count.toLocaleString("en-US")}</span>}
                <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground" />
              </Link>
            ))}
          </nav>
        </div>
      </div>
      <ShareCardSheet open={sharing} onOpenChange={setSharing} userId={userId} card={card} />
    </div>
  );
}

export default Profile;
