import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

/**
 * Teammates you've chosen not to list. Kept in the auth user's metadata so the
 * choice follows the account across devices without a schema change.
 */
export function useHiddenTeammates() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [changed, setChanged] = useState<string[] | null>(null);
  const hidden = changed ?? ((user?.user_metadata?.hidden_teammates as string[] | undefined) ?? []);
  const saveHidden = async (ids: string[]) => {
    const before = hidden;
    setChanged(ids);
    const { error } = await supabase.auth.updateUser({ data: { hidden_teammates: ids } });
    if (error) {
      setChanged(before);
      toast({ title: "Couldn't save that change", description: error.message, variant: "destructive" });
    }
  };
  return { hidden, saveHidden };
}
