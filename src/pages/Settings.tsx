import { useEffect, useState } from "react";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { useNavigate } from "react-router-dom";
import { ExternalLink, LayoutList, Loader2, LogOut, Monitor } from "lucide-react";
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
                  <p className="text-sm font-medium">Appear on leaderboard</p>
                  <p className="text-xs text-muted-foreground">Show your name in the global photo-parse rankings.</p>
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

        <Card className="border-border/50 bg-card">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold">PC Companion</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Auto-log games directly from Rocket League on PC. Install the extension, sign in, and matches save automatically.
            </p>
            <div className="space-y-1.5 text-xs text-muted-foreground">
              <p className="font-medium text-foreground/80">Setup:</p>
              <ol className="space-y-1 list-decimal list-inside">
                <li>Install the Chrome extension.</li>
                <li>Sign in with your ScoreboardRL credentials in the extension popup.</li>
                <li>Set <code className="bg-muted px-1 py-0.5 rounded text-2xs">PacketSendRate=60</code> in <code className="bg-muted px-1 py-0.5 rounded text-2xs">DefaultStatsAPI.ini</code>.</li>
                <li>Restart Rocket League.</li>
              </ol>
            </div>
            <a
              href="https://github.com/soccerjonj/scoreboardrl/tree/main/extension"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline font-medium"
            >
              <ExternalLink className="w-3 h-3" />
              View extension installation guide
            </a>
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
