import { useRef, useState } from "react";
import { Camera, Check, Loader2, Pencil, Save, User, X as XIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { PlayerInfo } from "@/hooks/usePlayerProfile";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CarPicker } from "@/components/profile/CarSilhouette";
import { compressImageForStorage } from "@/lib/imageCompress";
import type { CardRank } from "@/lib/playerCard";
import { tierTextClass } from "@/lib/rankColors";
import { getRankIcon } from "@/lib/rankIcons";
import { rankName, TIER_ORDER, tierName } from "@/lib/rankNames";
import { cleanRlName } from "@/lib/rlName";
import { removeUpload } from "@/lib/storage";

type GameMode     = Database["public"]["Enums"]["game_mode"];
type GameType     = Database["public"]["Enums"]["game_type"];
type RankTier     = Database["public"]["Enums"]["rank_tier"];
type RankDivision = Database["public"]["Enums"]["rank_division"];
type RankInput = { rank_tier: RankTier; rank_division: RankDivision | null; mmr: number | null };

const gameModes = ["1v1", "2v2", "3v3"] as const;
const TIERS = TIER_ORDER as RankTier[];
const DIVISIONS: RankDivision[] = ["I", "II", "III", "IV"];
const BIO_MAX = 160;

type Props = {
  userId: string;
  info: PlayerInfo;
  ranks: CardRank[];
  onAvatar: (url: string) => void;
  onSaved: (next: { name: string | null; bio: string | null; car: string | null; ranks: CardRank[] }) => void;
  onCancel: () => void;
};

export default function EditProfile({ userId, info, ranks, onAvatar, onSaved, onCancel }: Props) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const startName = info.name ?? "";
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(info.avatarUrl);
  const [draftRlName, setDraftRlName] = useState(startName);
  const [draftBio, setDraftBio] = useState(info.bio ?? "");
  const [draftFavoriteCar, setDraftFavoriteCar] = useState(info.car);
  const [draftRanks, setDraftRanks] = useState(() => Object.fromEntries(gameModes.map((mode) => {
    const r = ranks.find((x) => x.mode === mode);
    return [mode, { rank_tier: r?.tier ?? "unranked", rank_division: r?.division ?? null, mmr: r?.mmr ?? null }];
  })) as Record<(typeof gameModes)[number], RankInput>);
  const [editingRlName, setEditingRlName] = useState(false);
  const [rlNameDraft, setRlNameDraft] = useState("");
  const [editingMode, setEditingMode] = useState<(typeof gameModes)[number] | null>(null);
  const [editDraft, setEditDraft] = useState<RankInput | null>(null);

  // ── Avatar upload ──────────────────────────────────────────────────────────
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !userId) return;
    const previousUrl = avatarUrl;
    // Avatars only ever render small — shrink to 256px so they cost a few KB
    // each instead of full-res photos eating the storage/egress budget.
    const blob = await compressImageForStorage(file, 256, 0.85);
    const ext = blob.type === "image/jpeg" ? "jpg" : (file.name.split(".").pop() ?? "jpg");
    const path = `avatars/${userId}/${Date.now()}.${ext}`;
    setUploadingAvatar(true);
    try {
      const { error: uploadError } = await supabase.storage.from("screenshots").upload(path, blob, { upsert: true, contentType: blob.type || "image/jpeg" });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from("screenshots").getPublicUrl(path);
      await supabase.from("profiles").update({ avatar_url: urlData.publicUrl } as any).eq("user_id", userId);
      setAvatarUrl(urlData.publicUrl);
      onAvatar(urlData.publicUrl);
      toast({ title: "Avatar updated" });
      // Delete the previous avatar so old ones don't accumulate forever — the
      // prune job only sweeps game screenshots, never avatars. Best-effort.
      if (previousUrl && previousUrl !== urlData.publicUrl) void removeUpload(previousUrl);
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // ── RL name confirm ────────────────────────────────────────────────────────
  const confirmRlNameEdit = () => {
    // Clearing the name would stop every game matching, so keep the old one.
    if (cleanRlName(rlNameDraft)) setDraftRlName(cleanRlName(rlNameDraft));
    setEditingRlName(false);
  };

  // ── Rank confirm ───────────────────────────────────────────────────────────
  const confirmRankEdit = () => {
    if (!editingMode || !editDraft) return;
    setDraftRanks((prev) => ({ ...prev, [editingMode]: editDraft }));
    setEditingMode(null);
    setEditDraft(null);
  };

  // ── Save ───────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      // Saving also takes whatever is still open for editing.
      const trimmedName = (editingRlName && cleanRlName(rlNameDraft)) || draftRlName.trim();
      const ranksNow = editingMode && editDraft ? { ...draftRanks, [editingMode]: editDraft } : draftRanks;
      const rankPayload = gameModes.map((mode) => ({
        user_id: userId, game_mode: mode, game_type: "competitive" as GameType,
        rank_tier: ranksNow[mode].rank_tier,
        rank_division: ranksNow[mode].rank_tier === "unranked" ? null : ranksNow[mode].rank_division ?? "I",
        mmr: ranksNow[mode].mmr ?? null,
      }));

      const [profileRes, ranksRes] = await Promise.all([
        supabase.from("profiles").update({
          rl_account_name: trimmedName || null,
          bio: draftBio || null,
          favorite_car: draftFavoriteCar,
        } as any).eq("user_id", userId),
        supabase.from("ranks").upsert(rankPayload, { onConflict: "user_id,game_mode,game_type" }),
      ]);
      if (profileRes.error) throw profileRes.error;
      if (ranksRes.error)   throw ranksRes.error;

      onSaved({
        name: trimmedName || null,
        bio: draftBio || null,
        car: draftFavoriteCar,
        ranks: rankPayload.map((r) => ({ mode: r.game_mode, tier: r.rank_tier, division: r.rank_division, mmr: r.mmr })),
      });
      toast({ title: "Profile saved" });
    } catch (err: any) {
      toast({ title: "Failed to save", description: err.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
      <div className="mx-auto max-w-lg space-y-5">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">Edit profile</h1>
          <button type="button" onClick={onCancel} aria-label="Close without saving" className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
            <XIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Avatar */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => !uploadingAvatar && fileInputRef.current?.click()}
            className="relative group w-24 h-24 rounded-full overflow-hidden border-2 border-border/60 bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Upload avatar"
          >
            {uploadingAvatar ? (
              <div className="absolute inset-0 flex items-center justify-center bg-background/70">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            ) : avatarUrl ? (
              <img src={avatarUrl} alt="Avatar" decoding="async" className="w-full h-full object-cover" />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <User className="w-10 h-10 text-muted-foreground/60" />
              </div>
            )}
            {!uploadingAvatar && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity rounded-full">
                <Camera className="w-6 h-6 text-white" />
              </div>
            )}
          </button>
          <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
        </div>

        <p className="!mt-2 text-center text-xs text-muted-foreground">Tap to change your photo</p>

        {/* RL Username */}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Rocket League Username</Label>

          {!startName && (
            <Input placeholder="e.g. Jstn" value={draftRlName} onChange={(e) => setDraftRlName(e.target.value)} />
          )}

          {startName && !editingRlName && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/60 px-4 py-2.5">
              <span className="font-semibold text-sm truncate">{draftRlName}</span>
              <button type="button" onClick={() => { setRlNameDraft(draftRlName); setEditingRlName(true); }}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors shrink-0">
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
            </div>
          )}

          {startName && editingRlName && (
            <div className="flex items-center gap-2">
              <Input autoFocus placeholder="e.g. Jstn" value={rlNameDraft} onChange={(e) => setRlNameDraft(e.target.value)} className="flex-1" />
              <button type="button" onClick={confirmRlNameEdit} className="p-1.5 rounded-md text-win hover:bg-win/10 transition-colors"><Check className="w-4 h-4" /></button>
              <button type="button" onClick={() => setEditingRlName(false)} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted/50 transition-colors"><XIcon className="w-4 h-4" /></button>
            </div>
          )}
        </div>

        {/* Bio */}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Short Bio</Label>
          <textarea
            className="w-full rounded-md border border-input bg-background/60 px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
            rows={3}
            maxLength={BIO_MAX}
            placeholder="e.g. Diamond 3v3 grinder, always rotating..."
            value={draftBio}
            onChange={(e) => setDraftBio(e.target.value.slice(0, BIO_MAX))}
          />
          <p className="text-right text-xs text-muted-foreground">{draftBio.length}/{BIO_MAX}</p>
        </div>

        {/* Favorite Car */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Favorite Car</Label>
          {draftFavoriteCar && (
            <p className="text-xs text-muted-foreground">Tap your car again to deselect.</p>
          )}
          <CarPicker value={draftFavoriteCar} onChange={setDraftFavoriteCar} />
        </div>

        {/* Ranks */}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Competitive Ranks</Label>
          <div className="space-y-2">
            {gameModes.map((mode) => {
              const rank = draftRanks[mode];
              const isEditingThisMode = editingMode === mode;
              const colorClass = tierTextClass(rank.rank_tier);

              return (
                <div key={mode} className="rounded-lg border border-border/50 bg-background/60 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="font-display font-bold text-sm w-8">{mode}</span>
                      <img src={getRankIcon(rank.rank_tier)} alt={tierName(rank.rank_tier)} className="w-7 h-7 object-contain" />
                      <div>
                        <span className={`font-semibold text-sm ${colorClass}`}>
                          {rankName(rank.rank_tier, rank.rank_division)}
                          
                        </span>
                        {rank.mmr != null && <span className="ml-2 text-xs text-muted-foreground font-mono">{rank.mmr} MMR</span>}
                      </div>
                    </div>
                    <button type="button"
                      onClick={() => {
                        if (isEditingThisMode) { setEditingMode(null); setEditDraft(null); }
                        else { setEditingMode(mode); setEditDraft({ ...rank }); }
                      }}
                      className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                    >
                      {isEditingThisMode ? <XIcon className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
                    </button>
                  </div>

                  {isEditingThisMode && editDraft && (
                    <div className="border-t border-border/50 bg-muted/20 px-4 py-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">Rank</Label>
                          <Select value={editDraft.rank_tier} onValueChange={(v) =>
                            setEditDraft((p) => p ? { ...p, rank_tier: v as RankTier, rank_division: v === "unranked" ? null : p.rank_division ?? "I" } : p)}>
                            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>{TIERS.map((t) => <SelectItem key={t} value={t}>{tierName(t)}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Division</Label>
                          <Select value={editDraft.rank_division ?? ""}
                            onValueChange={(v) => setEditDraft((p) => p ? { ...p, rank_division: v as RankDivision } : p)}
                            disabled={editDraft.rank_tier === "unranked" || editDraft.rank_tier === "supersonic_legend"}>
                            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder={editDraft.rank_tier === "unranked" ? "N/A" : "Div"} /></SelectTrigger>
                            <SelectContent>{DIVISIONS.map((d) => <SelectItem key={d} value={d}>Div {d}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">MMR (optional)</Label>
                        <Input type="number" min={0} placeholder="e.g. 950" className="h-9 text-xs"
                          value={editDraft.mmr ?? ""}
                          onChange={(e) => setEditDraft((p) => p ? { ...p, mmr: e.target.value === "" ? null : Number(e.target.value) } : p)} />
                      </div>
                      <Button type="button" size="sm" variant="hero" className="w-full gap-1.5" onClick={confirmRankEdit}>
                        <Check className="w-3.5 h-3.5" /> Apply
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Save / Cancel */}
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
          <Button variant="hero" className="flex-1 gap-2" disabled={saving} onClick={handleSave}>
            {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</> : <><Save className="w-4 h-4" /> Save</>}
          </Button>
        </div>
      </div>
  );
}
