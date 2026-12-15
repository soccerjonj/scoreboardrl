import { ReactNode } from "react";
import { Link } from "react-router-dom";
import Logo from "@/components/ui/Logo";

/**
 * Frame for every signed-out screen. Content starts near the top on phones so
 * the button stays above the on-screen keyboard; it's a centred card from sm up.
 */
const AuthLayout = ({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) => (
  <div
    className="min-h-dvh flex flex-col items-center sm:justify-center px-4"
    style={{
      paddingTop: "calc(env(safe-area-inset-top, 0px) + 1rem)",
      paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 2rem)",
    }}
  >
    <header className="w-full max-w-sm sm:text-center mb-5 sm:mb-6">
      <Link to="/" aria-label="ScoreboardRL home" className="inline-flex min-h-11 items-center">
        <Logo size="md" className="sm:text-2xl" />
      </Link>
    </header>
    <main className="w-full max-w-sm sm:rounded-2xl sm:border sm:border-border sm:bg-card sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="text-sm text-muted-foreground mt-1.5">{subtitle}</p>}
      <div className="mt-5">{children}</div>
    </main>
  </div>
);

export default AuthLayout;
