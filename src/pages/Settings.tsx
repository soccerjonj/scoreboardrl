import { useEffect, useState } from "react";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { useNavigate } from "react-router-dom";
import { LayoutList, LogOut } from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

const Settings = () => {
  const { user, loading: authLoading, signOut } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [showOnLeaderboard, setShowOnLeaderboard] = useState(true);
  const [savingLeaderboard, setSavingLeaderboard] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    const loadSettings = async () => {
      setLoading(true);
      try {
        const { data } = await supabase
          .from("profiles")
          .select("show_on_leaderboard")
          .eq("user_id", user.id)
          .single();
        setShowOnLeaderboard(data?.show_on_leaderboard ?? true);
      } finally {
        setLoading(false);
      }
    };
    loadSettings();
  }, [user]);

  if (authLoading || loading) {
    return (
      <AppLayout>
        <PageSkeleton />
      </AppLayout>
    );
  }

  if (!user) return null;

  return (
    <AppLayout>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-display font-bold">Settings</h1>
          <p className="text-sm text-muted-foreground">Control app behavior and account-level preferences.</p>
        </div>

        <Card className="border-border/50 bg-card">
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-start gap-2">
                <LayoutList className="w-4 h-4 text-muted-foreground mt-0.5" />
                <div>
                  <p className="text-sm font-medium">Public card and leaderboard</p>
                  <p className="text-xs text-muted-foreground">Anyone with your profile link sees your card, and you appear in the rankings.</p>
                </div>
              </div>
              <button
                disabled={savingLeaderboard}
                onClick={async () => {
                  const next = !showOnLeaderboard;
                  setSavingLeaderboard(true);
                  try {
                    await supabase.from("profiles").update({ show_on_leaderboard: next }).eq("user_id", user.id);
                    setShowOnLeaderboard(next);
                  } finally {
                    setSavingLeaderboard(false);
                  }
                }}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  showOnLeaderboard ? "bg-primary" : "bg-muted"
                } ${savingLeaderboard ? "opacity-50 cursor-not-allowed" : ""}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${showOnLeaderboard ? "translate-x-6" : "translate-x-1"}`} />
              </button>
            </div>
          </CardContent>
        </Card>

        <div className="pt-1">
          <Button variant="outline" className="w-full gap-2 text-muted-foreground" onClick={() => signOut()}>
            <LogOut className="w-4 h-4" />
            Sign Out
          </Button>
        </div>
      </div>
    </AppLayout>
  );
};

export default Settings;
