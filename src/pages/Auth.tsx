import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import AuthForm from "@/components/auth/AuthForm";
import AuthLayout from "@/components/auth/AuthLayout";
import { AuthField, FormError, textLink } from "@/components/auth/AuthField";
import ResendButton from "@/components/auth/ResendButton";
import { checkEmail, describeAuthError } from "@/lib/authErrors";
import { returnPath } from "@/lib/returnTo";
import { clearAuthLink } from "@/lib/authLink";

/**
 * The screen is in the URL (?mode=) and the email in history state, so refresh
 * and back keep people where they were instead of starting over.
 */
type AuthState = { email?: string; linkExpired?: boolean } | null;

const Auth = () => {
  const [searchParams] = useSearchParams();
  const state = useLocation().state as AuthState;
  const navigate = useNavigate();
  const { user } = useAuth();
  const mode = searchParams.get("mode");

  const [email, setEmail] = useState(state?.email ?? "");
  const [password, setPassword] = useState("");

  useEffect(() => clearAuthLink(), []);

  // RequireRlName sends brand-new accounts on to onboarding.
  if (user) return <Navigate to={returnPath() ?? "/dashboard"} replace />;

  const form = (kind: "signin" | "signup") => (
    <AuthForm
      mode={kind}
      email={email}
      onEmailChange={setEmail}
      password={password}
      onPasswordChange={setPassword}
      onConfirmNeeded={(address) => navigate("/auth?mode=confirm", { state: { email: address } })}
    />
  );

  if (mode === "confirm" && state?.email) return <ConfirmEmail email={state.email} password={password} />;
  if (mode === "forgot") return <ForgotPassword email={email} onEmailChange={setEmail} />;
  if (mode === "sent" && state?.email) return <ResetSent email={state.email} />;
  if (mode === "signup") {
    return (
      <AuthLayout title="Create your account" subtitle="Free. Next we'll ask for your in-game name.">
        {form("signup")}
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Sign in" subtitle={state?.linkExpired ? undefined : "Welcome back."}>
      {state?.linkExpired && (
        <div className="mb-4">
          <FormError>
            That email link has expired or was already used. If you've confirmed your email, just sign in. If not,
            sign in anyway and we'll help you get a new link.
          </FormError>
        </div>
      )}
      {form("signin")}
    </AuthLayout>
  );
};

const ConfirmEmail = ({ email, password }: { email: string; password: string }) => {
  const { signIn, resendConfirmation } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Confirming in this browser signs this tab in by itself. This is for people
  // who opened the link on another device.
  const proceed = async () => {
    const toSignIn = () => navigate("/auth?mode=signin", { state: { email } });
    if (!password) return toSignIn();
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (err) {
      const problem = describeAuthError(err);
      if (problem.code === "invalid_credentials") return toSignIn();
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Check your email"
      subtitle={<>We sent a link to <span className="font-medium text-foreground break-all">{email}</span>. Tap it to confirm your account and you're in.</>}
    >
      <div className="space-y-3">
        {error && <FormError>{error}</FormError>}
        <Button size="lg" className="w-full" disabled={busy} onClick={proceed}>
          {busy ? "Checking…" : "I've confirmed, sign me in"}
        </Button>
        <ResendButton onResend={() => resendConfirmation(email)} />
        <p className="text-sm text-muted-foreground text-center">
          Nothing there? Check spam, or{" "}
          <Link to="/auth?mode=signup" replace state={{ email }} className={textLink}>use a different email</Link>
        </p>
      </div>
    </AuthLayout>
  );
};

const ForgotPassword = ({ email, onEmailChange }: { email: string; onEmailChange: (email: string) => void }) => {
  const { resetPassword } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const invalid = checkEmail(email);
    setFieldError(invalid);
    setError(null);
    if (invalid) return emailRef.current?.focus();
    setBusy(true);
    try {
      await resetPassword(email.trim());
      navigate("/auth?mode=sent", { state: { email: email.trim() } });
    } catch (err) {
      const problem = describeAuthError(err);
      if (problem.field === "email") setFieldError(problem.message);
      else setError(problem.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Reset your password" subtitle="We'll email you a link to set a new one.">
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <FormError>{error}</FormError>}
        <AuthField
          ref={emailRef}
          id="email"
          name="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          required
          value={email}
          onChange={(e) => { onEmailChange(e.target.value); setFieldError(null); }}
          error={fieldError}
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? "Sending…" : "Send reset link"}
        </Button>
        <p className="text-sm text-center">
          <Link to="/auth?mode=signin" replace state={{ email }} className={textLink}>Back to sign in</Link>
        </p>
      </form>
    </AuthLayout>
  );
};

const ResetSent = ({ email }: { email: string }) => {
  const { resetPassword } = useAuth();
  return (
    <AuthLayout
      title="Check your email"
      subtitle={<>If there's an account for <span className="font-medium text-foreground break-all">{email}</span>, a link to set a new password is on its way. Check spam too.</>}
    >
      <div className="space-y-3">
        <ResendButton onResend={() => resetPassword(email)} />
        <p className="text-sm text-center">
          <Link to="/auth?mode=signin" replace state={{ email }} className={textLink}>Back to sign in</Link>
        </p>
      </div>
    </AuthLayout>
  );
};

export default Auth;
