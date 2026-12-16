import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { MoreHorizontal, Plus } from "lucide-react";
import { Face } from "@/components/profile/PlaysWith";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { buildTarget } from "@/lib/playerMatch";
import type { Row } from "@/lib/statsEngine";
import { togetherPath, togetherRecord } from "@/lib/together";
import { cn } from "@/lib/utils";
import SquadEditor, { type SquadFriendOption } from "./SquadEditor";

type SquadCardData = { id: string; name: string; members: Array<{ userId: string; rlName: string; avatarUrl: string | null }> };

interface SquadTabProps {
  friends: SquadFriendOption[];
  /** Your games, for the record with each squad. */
  rows: Row[];
}

const SquadTab = ({ friends, rows }: SquadTabProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [squads, setSquads] = useState<SquadCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleting, setDeleting] = useState<SquadCardData | null>(null);
  const [editingSquad, setEditingSquad] = useState<SquadCardData | null>(null);

  const loadSquads = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      // Fetch squads with their members in one query
      const { data, error } = await supabase
        .from("squads")
        .select("id, name, created_at, updated_at, squad_members(member_user_id)")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false });
      if (error) throw error;

      const rows = (data ?? []) as any[];
      if (rows.length === 0) { setSquads([]); return; }

      // Resolve member display names + avatars from profiles in one round-trip
      const memberIds = Array.from(
        new Set(rows.flatMap((s) => (s.squad_members ?? []).map((m: any) => m.member_user_id)))
      );
      const profileMap = new Map<string, { rl_account_name: string | null; username: string | null; avatar_url: string | null }>();
      if (memberIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("user_id, rl_account_name, username, avatar_url")
          .in("user_id", memberIds);
        (profiles ?? []).forEach((p: any) => profileMap.set(p.user_id, p));
      }

      const enriched: SquadCardData[] = rows.map((s) => ({
        id: s.id,
        name: s.name,
        members: (s.squad_members ?? []).map((m: any) => {
          const prof = profileMap.get(m.member_user_id);
          return {
            userId: m.member_user_id,
            rlName: prof?.rl_account_name ?? prof?.username ?? "Unknown",
            avatarUrl: prof?.avatar_url ?? null,
          };
        }),
      }));

      setSquads(enriched);
    } catch (err: any) {
      toast({ title: "Failed to load squads", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => { loadSquads(); }, [loadSquads]);

  const handleDelete = async (squadId: string) => {
    try {
      const { error } = await supabase.from("squads").delete().eq("id", squadId);
      if (error) throw error;
      setSquads((prev) => prev.filter((s) => s.id !== squadId));
      toast({ title: "Squad deleted" });
    } catch (err: any) {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    }
  };

  const openCreate = () => { setEditingSquad(null); setEditorOpen(true); };
  const openEdit = (squad: SquadCardData) => { setEditingSquad(squad); setEditorOpen(true); };

  if (!user) return null;
  if (loading) return <div className="h-32 animate-pulse rounded-xl bg-card" />;

  return (
    <div className="space-y-3">
      {squads.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-4 py-8 text-center">
          <p className="font-semibold">Save your line-ups</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">
            {friends.length ? "Pick two or three friends you queue with to keep your record together in one place." : "Add a couple of friends first, then save the group you queue with."}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {squads.map((s, i) => {
            const r = togetherRecord(rows, s.members.map((m) => buildTarget(m.userId, [m.rlName])));
            return (
              <div key={s.id} className={cn("flex items-center", i > 0 && "border-t border-border")}>
                <Link to={togetherPath(s.members.map((m) => m.userId))} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3.5 hover:bg-secondary">
                  <span className="flex shrink-0">{s.members.map((m, k) => <Face key={m.userId} name={m.rlName} url={m.avatarUrl} className={cn("h-10 w-10 ring-2 ring-card", k > 0 && "-ml-3")} />)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{s.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">You, {s.members.map((m) => m.rlName).join(", ")}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-mono text-lg font-semibold leading-tight">{r.games ? `${r.wins}–${r.games - r.wins}` : "–"}</span>
                    <span className="block text-2xs text-muted-foreground">{r.games ? `${r.games} ${r.games === 1 ? "game" : "games"}` : "No games yet"}</span>
                  </span>
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger aria-label={`Options for ${s.name}`} className="flex h-12 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"><MoreHorizontal className="h-4 w-4" /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openEdit(s)}>Edit squad</DropdownMenuItem>
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleting(s)}>Delete squad</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      )}
      {friends.length > 0 && <Button variant="outline" size="lg" className="w-full" onClick={openCreate}><Plus className="h-4 w-4" /> New squad</Button>}

      <AlertDialog open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Only the saved group goes. Your games together stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (deleting) void handleDelete(deleting.id); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SquadEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        friends={friends}
        mode={
          editingSquad
            ? {
                kind: "edit",
                squadId: editingSquad.id,
                initialName: editingSquad.name,
                initialMemberIds: editingSquad.members.map((m) => m.userId),
              }
            : { kind: "create" }
        }
        onSaved={() => loadSquads()}
      />
    </div>
  );
};

export default SquadTab;
