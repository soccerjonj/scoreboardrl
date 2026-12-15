import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Camera, BarChart3, Users } from "lucide-react";
import Logo from "@/components/ui/Logo";

const Index = () => {
  const { user, loading, signIn } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) navigate("/dashboard", { replace: true });
  }, [user, loading, navigate]);

  if (loading || user) return null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await signIn(email, password);
      const { data: userData } = await supabase.auth.getUser();
      const { data: profile } = await supabase
        .from("profiles")
        .select("rl_account_name")
        .eq("user_id", userData.user?.id ?? "")
        .single();
      navigate(profile?.rl_account_name ? "/dashboard" : "/onboarding");
    } catch (err: any) {
      toast({ title: "Sign in failed", description: err.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh relative overflow-hidden flex flex-col">

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-5xl grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          {/* Left: brand + pitch */}
          <div className="text-center lg:text-left">
            <Link to="/" className="inline-block mb-6">
              <Logo size="lg" />
            </Link>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.05] mb-4">
              Track every <span className="text-primary">Rocket League</span> match.
            </h1>
            <p className="text-muted-foreground text-base sm:text-lg max-w-md mx-auto lg:mx-0 mb-6">
              Snap your scoreboard, log your stats, and see who really carries the team.
            </p>
            <div className="flex flex-wrap gap-2 justify-center lg:justify-start">
              <Pill icon={<Camera className="w-4 h-4 text-muted-foreground" />} text="Snap & log" />
              <Pill icon={<BarChart3 className="w-4 h-4 text-muted-foreground" />} text="Stats & trends" />
              <Pill icon={<Users className="w-4 h-4 text-muted-foreground" />} text="Squad compare" />
            </div>
            <Link to="/auth?mode=signup" className="block mt-6 lg:hidden">
              <Button size="lg" className="w-full max-w-md">Create a free account</Button>
            </Link>
            <ProductPreview />
          </div>

          {/* Right: sign in card */}
          <div className="w-full max-w-md mx-auto lg:mx-0 lg:ml-auto">
            <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <h2 className="text-2xl font-semibold tracking-tight mb-1">Sign in</h2>
              <p className="text-sm text-muted-foreground mb-6">Welcome back — let's check those stats.</p>

              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <Link to="/auth?mode=forgot" className="text-xs text-muted-foreground hover:text-foreground">
                      Forgot?
                    </Link>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    autoComplete="current-password"
                  />
                </div>

                <Button type="submit" variant="hero" className="w-full" disabled={submitting}>
                  {submitting ? "Signing in…" : "Sign In"}
                </Button>
              </form>

              <p className="text-sm text-muted-foreground text-center mt-6">
                New here?{" "}
                <Link to="/auth?mode=signup" className="text-foreground underline decoration-primary underline-offset-4 hover:decoration-2 font-medium">
                  Create an account
                </Link>
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 py-6 px-4 text-center text-xs text-muted-foreground">
        Not affiliated with Psyonix or Epic Games. Rocket League is a registered trademark.
      </footer>
    </div>
  );
};

/** Static example of what a logged game looks like — shows the product before sign-up. */
const ProductPreview = () => {
  const rows = [
    { name: "You", team: "blue", score: 612, g: 2, a: 1, sv: 3, mvp: true },
    { name: "Teammate", team: "blue", score: 348, g: 1, a: 1, sv: 1 },
    { name: "Opponent", team: "orange", score: 401, g: 1, a: 0, sv: 2 },
    { name: "Opponent", team: "orange", score: 255, g: 0, a: 1, sv: 1 },
  ];
  return (
    <div aria-hidden className="mt-8 max-w-md mx-auto lg:mx-0 text-left rounded-2xl border border-border bg-card overflow-hidden select-none">
      <div className="h-1 bg-win" />
      <div className="p-4 space-y-4">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs text-muted-foreground">2v2 · Ranked</p>
            <p className="text-3xl font-semibold tracking-tight text-win leading-none mt-1">Win</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-2xl font-semibold tabular-nums leading-none">3<span className="text-muted-foreground mx-1">–</span>1</p>
            <p className="font-mono text-xs text-win mt-1.5">+9 MMR · 1,142</p>
          </div>
        </div>
        <div className="rounded-lg border border-border divide-y divide-border text-xs">
          {rows.map((r, i) => (
            <div key={i} className={`flex items-center gap-2 px-3 h-9 ${r.name === "You" ? "bg-primary/[0.06]" : ""}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${r.team === "blue" ? "bg-team-blue" : "bg-team-orange"}`} />
              <span className={`flex-1 truncate ${r.name === "You" ? "font-semibold" : "text-muted-foreground"}`}>
                {r.name}{r.mvp && <span className="ml-1.5 text-gold">★</span>}
              </span>
              <span className="font-mono tabular-nums w-10 text-right">{r.score}</span>
              <span className="font-mono tabular-nums w-14 text-right text-muted-foreground">{r.g}/{r.a}/{r.sv}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Your contribution</span>
          <span className="flex items-center gap-2">
            <span className="relative w-24 h-1.5 rounded-full bg-secondary overflow-hidden">
              <span className="absolute inset-y-0 left-0 w-[63%] bg-win rounded-full" />
              <span className="absolute inset-y-0 left-1/2 w-px bg-foreground/40" />
            </span>
            <span className="font-mono font-semibold">126</span>
          </span>
        </div>
      </div>
    </div>
  );
};

const Pill = ({ icon, text }: { icon: React.ReactNode; text: string }) => (
  <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-card text-xs font-medium text-foreground">
    {icon}
    {text}
  </span>
);

export default Index;
