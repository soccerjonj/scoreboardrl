import { ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Bell, ArrowDown, Loader2, Settings } from "lucide-react";
import BottomNav from "./BottomNav";
import TopNav from "./TopNav";
import TournamentLiveBanner from "@/components/tournament/TournamentLiveBanner";
import { requestTournamentSync } from "@/hooks/useTournamentSession";
import { useNotifications } from "@/hooks/useNotifications";
import { cn } from "@/lib/utils";
import Logo from "@/components/ui/Logo";
import PageSkeleton from "./PageSkeleton";

const PULL_THRESHOLD = 72;

const MobileHeader = () => {
  const location = useLocation();
  const { unreadCount } = useNotifications();

  const iconLink = (active: boolean) =>
    cn(
      "relative h-11 w-11 -mr-1 flex items-center justify-center rounded-md transition-colors active:scale-95",
      active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
    );

  return (
    <header
      className="md:hidden sticky top-0 z-40 border-b border-border bg-background"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <div className="h-12 px-4 flex items-center justify-between">
        <NavLink to="/dashboard" aria-label="Home"><Logo size="sm" /></NavLink>
        <div className="flex items-center">
          <NavLink
            to="/notifications"
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
            className={iconLink(location.pathname === "/notifications")}
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 min-w-[16px] h-4 rounded-full bg-loss text-2xs font-semibold text-white flex items-center justify-center px-1 leading-none">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </NavLink>
          <NavLink
            to="/settings"
            aria-label="Settings"
            className={iconLink(location.pathname === "/settings")}
          >
            <Settings className="w-5 h-5" />
          </NavLink>
        </div>
      </div>
    </header>
  );
};

/**
 * Persistent app chrome, mounted once as a layout route so the header and
 * tab bar don't unmount (and flash) on every navigation or lazy chunk load.
 */
export const AppShell = () => {
  const location = useLocation();
  const [pullY, setPullY] = useState(0);
  const [releasing, setReleasing] = useState(false);
  // Bumping this remounts the current page, which re-runs its data fetches
  // without throwing away the JS bundle and auth session like a full reload.
  const [refreshKey, setRefreshKey] = useState(0);
  const pullYRef = useRef(0);
  const touchStartY = useRef(0);
  const active = useRef(false);

  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (window.scrollY > 0) return;
    // Nothing to refresh while logging, and it would throw the game away.
    if (window.location.pathname === "/log-game") return;
    // Don't hijack drags inside sheets, dialogs or menus.
    if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
    touchStartY.current = e.touches[0].clientY;
    active.current = true;
  }, []);

  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (!active.current) return;
    const dy = e.touches[0].clientY - touchStartY.current;
    if (dy > 0 && window.scrollY <= 0) {
      const clamped = Math.min(dy * 0.5, PULL_THRESHOLD + 20);
      pullYRef.current = clamped;
      setPullY(clamped);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    if (pullYRef.current >= PULL_THRESHOLD) {
      setReleasing(true);
      setRefreshKey((k) => k + 1);
      requestTournamentSync(); // the banner sits outside the page, so ask it directly
      setTimeout(() => {
        setReleasing(false);
        pullYRef.current = 0;
        setPullY(0);
      }, 600);
    } else {
      pullYRef.current = 0;
      setPullY(0);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd);
    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
    };
  }, [handleTouchStart, handleTouchMove, handleTouchEnd]);

  // New page starts at the top, and picks up any invite the app missed.
  useEffect(() => {
    window.scrollTo(0, 0);
    requestTournamentSync();
  }, [location.pathname]);

  const ready = pullY >= PULL_THRESHOLD;
  const progress = Math.min(pullY / PULL_THRESHOLD, 1);
  const showIndicator = pullY > 2 || releasing;

  const indicatorTop = releasing
    ? "calc(env(safe-area-inset-top, 0px) + 60px)"
    : `calc(env(safe-area-inset-top, 0px) + ${44 + pullY - 20}px)`;

  return (
    <div className="min-h-dvh bg-background">
      <TopNav />
      <MobileHeader />
      <TournamentLiveBanner />

      {showIndicator && (
        <div
          className="md:hidden fixed left-0 right-0 z-50 pointer-events-none flex justify-center"
          style={{ top: indicatorTop, transition: releasing ? "top 0.2s ease" : "none" }}
        >
          <div className="w-8 h-8 rounded-full bg-card border border-border flex items-center justify-center">
            {releasing ? (
              <Loader2 className="w-4 h-4 text-foreground animate-spin" />
            ) : (
              <ArrowDown
                className="w-4 h-4"
                style={{
                  color: ready ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))",
                  transform: `rotate(${progress * 180}deg)`,
                  transition: "color 0.15s",
                }}
              />
            )}
          </div>
        </div>
      )}

      <main
        className="max-w-5xl mx-auto px-4 pt-5 md:pt-6 md:pb-8"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 6rem)" }}
      >
        <Suspense fallback={<PageSkeleton />}>
          <Outlet key={refreshKey} />
        </Suspense>
      </main>
      <BottomNav />
    </div>
  );
};

/**
 * Pages still wrap themselves in <AppLayout>. The chrome now lives in
 * AppShell, so this is a pass-through kept to avoid touching every page.
 */
const AppLayout = ({ children }: { children: ReactNode }) => <>{children}</>;

export default AppLayout;
