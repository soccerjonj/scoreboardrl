import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import RequireRlName from "@/components/auth/RequireRlName";

const Index = lazy(() => import("./pages/Index.tsx"));
const Auth = lazy(() => import("./pages/Auth.tsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.tsx"));
const Games = lazy(() => import("./pages/Games.tsx"));
const Stats = lazy(() => import("./pages/Stats.tsx"));
const LogGame = lazy(() => import("./pages/LogGame.tsx"));
const Friends = lazy(() => import("./pages/Friends.tsx"));
const Notifications = lazy(() => import("./pages/Notifications.tsx"));
const Profile = lazy(() => import("./pages/Profile.tsx"));
const Settings = lazy(() => import("./pages/Settings.tsx"));
const FriendProfile = lazy(() => import("./pages/FriendProfile.tsx"));
const Together = lazy(() => import("./pages/Together.tsx"));
const ResetPassword = lazy(() => import("./pages/ResetPassword.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));
const Onboarding = lazy(() => import("./pages/Onboarding.tsx"));
const Tournaments = lazy(() => import("./pages/Tournaments.tsx"));

const queryClient = new QueryClient();

// Routes outside the app shell (sign-in, onboarding) are small; a blank
// frame avoids a spinner flash while their chunk loads.
const RouteLoader = () => <div className="min-h-dvh bg-background" />;

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/squad" element={<Navigate to="/friends?tab=squad" replace />} />
              <Route path="/squad/:id/compare" element={<Navigate to="/friends?tab=squad" replace />} />
              <Route path="/leaderboard" element={<Navigate to="/friends?tab=leaderboard" replace />} />
              <Route element={<RequireRlName />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/stats" element={<Stats />} />
                <Route path="/games" element={<Games />} />
                <Route path="/log-game" element={<LogGame />} />
                <Route path="/friends" element={<Friends />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/profile/:userId" element={<FriendProfile />} />
                <Route path="/with/:ids" element={<Together />} />
                <Route path="/tournaments" element={<Tournaments />} />
                <Route path="/notifications" element={<Notifications />} />
              </Route>
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/onboarding" element={<Onboarding />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
