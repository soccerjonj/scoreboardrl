import { returnPath } from "@/lib/returnTo";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import AuthLayout from "@/components/auth/AuthLayout";
import { AuthField, FormError, textLink } from "@/components/auth/AuthField";
import { checkRlName, cleanRlName, hasRlName, MAX_RL_NAME, rlNameInUse, saveRlName } from "@/lib/rlName";

/** The one thing we need beyond a login: the name to look for on scoreboards. */
const Onboarding = () => {
  const { user, loading, signOut } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();

  const [status, setStatus] = useState<"checking" | "ask" | "done">("checking");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The name we've already warned is in use; submitting it again accepts it. */
  const [warnedName, setWarnedName] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!userId) return;
    let stale = false;
    hasRlName(userId)
      .catch(() => false)
      .then((has) => { if (!stale) setStatus(has ? "done" : "ask"); });
    return () => { stale = true; };
  }, [userId]);

  if (!loading && !user) return <Navigate to="/auth" replace />;
  if (status === "done") return <Navigate to="/dashboard" replace />;
  if (loading || status === "checking") return <div className="min-h-dvh bg-background" />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !userId) return;
    const invalid = checkRlName(name);
    setFieldError(invalid);
    setError(null);
    if (invalid) return inputRef.current?.focus();

    const cleaned = cleanRlName(name);
    setBusy(true);
    try {
      if (warnedName !== cleaned && (await rlNameInUse(cleaned, userId))) {
        setWarnedName(cleaned);
        return;
      }
      await saveRlName(userId, cleaned);
      navigate(returnPath() ?? "/dashboard", { replace: true });
    } catch {
      setError("We couldn't save that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const preview = cleanRlName(name);
  const warned = warnedName !== null && warnedName === preview;

  return (
    <AuthLayout
      title="What's your in-game name?"
      subtitle="We look for it on every scoreboard you snap, so your stats land on you. Teammates find you by it too."
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <FormError>{error}</FormError>}
        <AuthField
          ref={inputRef}
          id="rl-name"
          name="rl-name"
          label="Rocket League name"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={MAX_RL_NAME}
          autoFocus
          required
          value={name}
          onChange={(e) => { setName(e.target.value); setFieldError(null); }}
          hint="Type it exactly as the scoreboard shows it. You can change it later."
          error={fieldError}
        />
        {warned && (
          <p role="alert" className="rounded-md border border-border bg-secondary p-3 text-sm">
            Another player here already uses <span className="font-medium">{preview}</span>. If it's your name in game, carry on:
            your own games will still count for you.
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? "Saving…" : warned ? "Use it anyway" : "Continue"}
        </Button>
      </form>

      <div aria-hidden className="mt-6 rounded-lg border border-border divide-y divide-border text-xs overflow-hidden select-none">
        <Row name={preview || "Your name"} score={612} you />
        <Row name="Teammate" score={348} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Other players can see your name and stats.</p>

      <p className="mt-4 text-sm text-muted-foreground text-center">
        <span className="break-all">{user?.email}</span>{" "}
        <button type="button" className={textLink} onClick={() => signOut()}>Not you? Sign out</button>
      </p>
    </AuthLayout>
  );
};

/** One line of a scoreboard, showing what the name is matched against. */
const Row = ({ name, score, you }: { name: string; score: number; you?: boolean }) => (
  <div className={`flex items-center gap-2 px-3 h-9 ${you ? "bg-primary/[0.06]" : ""}`}>
    <span className="w-1.5 h-1.5 rounded-full bg-team-blue shrink-0" />
    <span className={`flex-1 min-w-0 truncate ${you ? "font-semibold" : "text-muted-foreground"}`}>{name}</span>
    <span className="font-mono tabular-nums">{score}</span>
  </div>
);

export default Onboarding;
