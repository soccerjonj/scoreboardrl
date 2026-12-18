import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { AppShell } from "@/components/layout/AppLayout";
import { hasRlName, rlNameKnown } from "@/lib/rlName";

/**
 * The app proper. Games are matched to people by in-game name, so an account
 * without one goes to onboarding first, however it got here (email link,
 * sign-in, refresh or back button).
 */
const RequireRlName = () => {
  const { user, loading } = useAuth();
  const userId = user?.id;
  const { pathname } = useLocation();
  const [checked, setChecked] = useState<{ userId: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (!userId || rlNameKnown(userId)) return;
    let stale = false;
    hasRlName(userId)
      // Can't tell (offline, server busy): don't lock anyone out.
      .catch(() => true)
      .then((ok) => { if (!stale) setChecked({ userId, ok }); });
    return () => { stale = true; };
  }, [userId]);

  // A shared profile link opens for anyone, without the app around it.
  if (!userId && pathname.startsWith("/profile/")) return loading ? <div className="min-h-dvh bg-background" /> : <Outlet />;
  // Signed-out visitors are sent to sign in by the pages themselves.
  if (loading || !userId || rlNameKnown(userId)) return <AppShell />;
  if (checked?.userId !== userId) return <div className="min-h-dvh bg-background" />;
  return checked.ok ? <AppShell /> : <Navigate to="/onboarding" replace />;
};

export default RequireRlName;
