import { Home, BarChart2, Plus, Users, User } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

const FRIEND_PROFILE_RE = /^\/profile\/.+/;
const SQUAD_RE = /^\/squad\//;

const tabs = [
  { to: "/dashboard", label: "Home",    icon: Home },
  { to: "/stats",     label: "Stats",   icon: BarChart2 },
  { to: "/log-game",  label: "Log",     icon: Plus },
  { to: "/friends",   label: "Friends", icon: Users },
  { to: "/profile",   label: "Profile", icon: User },
];

const BottomNav = () => {
  const { pathname } = useLocation();

  const isActive = (to: string) => {
    if (to === "/friends") return pathname === "/friends" || FRIEND_PROFILE_RE.test(pathname) || SQUAD_RE.test(pathname);
    if (to === "/stats") return pathname === "/stats" || pathname === "/leaderboard" || pathname === "/tournaments";
    return pathname === to;
  };

  return (
    <nav
      aria-label="Main"
      className="fixed bottom-0 left-0 right-0 z-50 md:hidden border-t border-border bg-background"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="flex items-stretch justify-around h-16 max-w-lg mx-auto px-1">
        {tabs.map((tab) => {
          const active = isActive(tab.to);

          if (tab.to === "/log-game") {
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                aria-label="Log a game"
                className="flex items-center justify-center w-16 active:scale-95 transition-transform"
              >
                <span className="w-12 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
                  <tab.icon className="w-6 h-6" strokeWidth={2.5} />
                </span>
              </NavLink>
            );
          }

          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 w-16 transition-colors active:scale-95",
                active ? "text-foreground" : "text-muted-foreground"
              )}
            >
              {active && <span className="absolute top-0 h-0.5 w-6 rounded-full bg-primary" />}
              <tab.icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.25 : 1.75} />
              <span className="text-2xs font-medium">{tab.label}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNav;
