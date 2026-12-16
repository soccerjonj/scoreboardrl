/**
 * Edit / delete / remove-from-profile for a logged game. Shared by every
 * place the game detail sheet opens. Behaviour matches what the Home page did
 * inline before: renamed rows are re-linked with the same approval rules as
 * logging, linked/unlinked players are notified, and contribution scores are
 * recalculated.
 */
import { useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { calculateContributionScores } from "@/lib/carryScore";
import { linkPlayersByName } from "@/lib/playerLinking";
import { bracketUndoFor, settleRound, STALE_AFTER_MS, type RoundKey } from "@/lib/tournamentProgress";
import { requestTournamentSync } from "@/hooks/useTournamentSession";
import { removeUpload } from "@/lib/storage";
import { tournamentLinkOf, type GGame, type GPlayer } from "@/lib/gameView";

export type PlayerEdit = { id: string; player_name: string; score: number; goals: number; assists: number; saves: number; shots: number; is_mvp: boolean };

/** Flips a saved result, and moves the bracket with it when the game is in one. */
async function saveResult(game: GGame, result: "win" | "loss") {
  const set = async (value: string) => {
    // A blocked update comes back as zero rows, not as an error.
    const { data, error } = await supabase.from("games").update({ result: value }).eq("id", game.id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Only the person who logged this game can change the result.");
  };
  await set(result);
  const link = tournamentLinkOf(game);
  if (!link?.round) return;
  try {
    await settleRound(link.tournament_id, link.round as RoundKey, { reopen: Date.now() - Date.parse(game.played_at) < STALE_AFTER_MS });
    requestTournamentSync(true);
  } catch (err) {
    await set(game.result);
    throw err;
  }
}

export function useGameActions(rlName: string | null) {
  const { user } = useAuth();
  const { toast } = useToast();

  const saveEdits = useCallback(async (game: GGame, edits: PlayerEdit[], result: string = game.result): Promise<GGame | null> => {
    if (!user) return null;
    try {
      if (result !== game.result && (result === "win" || result === "loss")) {
        await saveResult(game, result);
        game = { ...game, result };
      }
      const byId = new Map(edits.map((e) => [e.id, e]));
      const players = game.game_players.filter((p): p is GPlayer & { id: string } => !!p.id);
      const changed = players.filter((p) => {
        const e = byId.get(p.id);
        return e && (e.player_name !== p.player_name || e.score !== p.score || e.goals !== p.goals || e.assists !== p.assists
          || e.saves !== p.saves || e.shots !== p.shots || e.is_mvp !== p.is_mvp);
      });
      if (!changed.length) {
        toast({ title: "Game updated" });
        return game;
      }

      const results = await Promise.all(changed.map((p) => {
        const e = byId.get(p.id)!;
        return supabase.from("game_players").update({
          player_name: e.player_name.trim(), score: e.score, goals: e.goals, assists: e.assists, saves: e.saves, shots: e.shots, is_mvp: e.is_mvp,
        }).eq("id", p.id);
      }));
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;

      const merged = players.map((p) => ({ ...p, ...(byId.get(p.id) ?? {}), player_name: (byId.get(p.id)?.player_name ?? p.player_name).trim() }));
      const contribution = calculateContributionScores(merged.map((p) => ({
        name: p.player_name, team: (p.team ?? "blue") as "blue" | "orange",
        score: p.score, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots,
      })));
      await Promise.all(merged.map((p) =>
        supabase.from("game_players").update({ contribution_score: contribution.get(p.player_name.toLowerCase()) ?? 1 }).eq("id", p.id)
      ));

      // Re-link renamed rows using the same rules as logging a game.
      const renamed = players.filter((p) => {
        const n = byId.get(p.id)?.player_name;
        return n && n.trim().toLowerCase() !== p.player_name.toLowerCase();
      });
      const userIds = new Map<string, string | null>();
      const linked: Array<{ userId: string; status: "approved" | "pending" }> = [];
      const unlinked: string[] = [];
      if (renamed.length) {
        const links = await linkPlayersByName(renamed.map((p) => byId.get(p.id)!.player_name.trim()), user.id, rlName);
        await Promise.all(renamed.map((p) => {
          const link = links.get(byId.get(p.id)!.player_name.trim()) ?? { userId: null, status: "approved" as const };
          userIds.set(p.id, link.userId);
          if (link.userId && link.userId !== p.user_id && link.userId !== user.id) linked.push({ userId: link.userId, status: link.status });
          if (p.user_id && p.user_id !== link.userId && p.user_id !== user.id) unlinked.push(p.user_id);
          return supabase.from("game_players").update({ user_id: link.userId, submission_status: link.status }).eq("id", p.id);
        }));
      }

      const editor = rlName ?? "A teammate";
      await Promise.all([
        ...linked.filter((l) => l.status === "pending").map((l) => supabase.from("notifications").insert({
          user_id: l.userId, type: "game_shared",
          title: `${editor} tagged you in a game`,
          body: `A ${game.game_mode} game was edited and your gamertag now matches your account.`,
          payload: { game_id: game.id, requires_approval: true },
        })),
        ...unlinked.map((uid) => supabase.from("notifications").insert({
          user_id: uid, type: "stat_edit",
          title: `${editor} removed your link from a game`,
          body: `A ${game.game_mode} game you were tagged in was edited and your account is no longer linked to it.`,
          payload: { game_id: game.id },
        })),
      ]);

      toast({ title: "Game updated" });
      return {
        ...game,
        game_players: merged.map((p) => ({
          ...p,
          user_id: userIds.has(p.id) ? userIds.get(p.id) ?? null : p.user_id,
          contribution_score: contribution.get(p.player_name.toLowerCase()) ?? p.contribution_score,
        })),
      };
    } catch (err) {
      toast({ title: "Couldn't save changes", description: (err as Error).message, variant: "destructive" });
      return null;
    }
  }, [user, rlName, toast]);

  const deleteGame = useCallback(async (game: GGame): Promise<boolean> => {
    const gameId = game.id;
    try {
      const undoBracket = await bracketUndoFor(gameId);
      const a = await supabase.from("game_players").delete().eq("game_id", gameId);
      if (a.error) throw a.error;
      const b = await supabase.from("games").delete().eq("id", gameId);
      if (b.error) throw b.error;
      void removeUpload(game.screenshot_url);
      if (undoBracket) {
        try {
          await undoBracket();
          requestTournamentSync(true);
        } catch {
          toast({ title: "Game deleted, but the bracket didn't update", description: "Open the tournament to check its round.", variant: "destructive" });
          return true;
        }
      }
      toast({ title: "Game deleted", description: undoBracket ? "Your bracket is back to that round." : undefined });
      return true;
    } catch (err) {
      toast({ title: "Couldn't delete", description: (err as Error).message, variant: "destructive" });
      return false;
    }
  }, [toast]);

  /** Unlink the user from a game someone else logged. The game stays for everyone else. */
  const removeFromProfile = useCallback(async (gameId: string): Promise<boolean> => {
    if (!user) return false;
    const { error } = await supabase.from("game_players").update({ user_id: null }).eq("game_id", gameId).eq("user_id", user.id);
    if (error) {
      toast({ title: "Couldn't remove", description: error.message, variant: "destructive" });
      return false;
    }
    toast({ title: "Removed from your profile", description: "The game stays for the other players." });
    return true;
  }, [user, toast]);

  return { saveEdits, deleteGame, removeFromProfile };
}
