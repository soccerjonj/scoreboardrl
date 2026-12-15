import { FormEvent, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { AuthProblem, checkEmail, checkNewPassword, describeAuthError, MIN_PASSWORD } from "@/lib/authErrors";
import { AuthField, FormError, PasswordField, textLink } from "./AuthField";

type Props = {
  mode: "signin" | "signup";
  email: string;
  onEmailChange: (email: string) => void;
  password: string;
  onPasswordChange: (password: string) => void;
  /** The account exists but its email still has to be confirmed. */
  onConfirmNeeded: (email: string) => void;
};

/**
 * Email and password, for both signing in and signing up. Nothing to do on
 * success: the page hosting it moves on as soon as there's a signed-in user.
 */
const AuthForm = ({ mode, email, onEmailChange, password, onPasswordChange, onConfirmNeeded }: Props) => {
  const { signIn, signUp } = useAuth();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<(AuthProblem & { mode: string }) | null>(null);
  const [invalid, setInvalid] = useState<{ email?: string; password?: string }>({});
  const inFlight = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const signup = mode === "signup";
  // An error belongs to the form it happened on, not the one switched to.
  const shown = problem?.mode === mode ? problem : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;

    const emailError = checkEmail(email) ?? undefined;
    const passwordError = (signup ? checkNewPassword(password) : password ? null : "Enter your password.") ?? undefined;
    setInvalid({ email: emailError, password: passwordError });
    setProblem(null);
    if (emailError) return emailRef.current?.focus();
    if (passwordError) return passwordRef.current?.focus();

    inFlight.current = true;
    setBusy(true);
    const address = email.trim();
    try {
      if (signup) {
        const { needsConfirmation } = await signUp(address, password);
        if (needsConfirmation) onConfirmNeeded(address);
      } else {
        await signIn(address, password);
      }
    } catch (err) {
      const next = describeAuthError(err);
      if (next.code === "email_not_confirmed") return onConfirmNeeded(address);
      setProblem({ ...next, mode });
      if (next.field === "email") emailRef.current?.focus();
      if (next.field === "password") passwordRef.current?.focus();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const emailError = invalid.email ?? (shown?.field === "email" ? shown.message : undefined);
  const passwordError = invalid.password ?? (shown?.field === "password" ? shown.message : undefined);

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {shown && !shown.field && <FormError>{shown.message}</FormError>}

      <AuthField
        ref={emailRef}
        id="email"
        name="email"
        label="Email"
        type="email"
        inputMode="email"
        autoComplete={signup ? "email" : "username"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        required
        value={email}
        onChange={(e) => {
          onEmailChange(e.target.value);
          setInvalid((v) => ({ ...v, email: undefined }));
          setProblem(null);
        }}
        error={
          emailError && shown?.code === "user_already_exists" ? (
            <>
              {emailError}{" "}
              <Link to="/auth?mode=signin" replace state={{ email: email.trim() }} className="underline underline-offset-4">Sign in instead</Link>
            </>
          ) : emailError
        }
      />
      <PasswordField
        ref={passwordRef}
        id="password"
        name="password"
        label="Password"
        autoComplete={signup ? "new-password" : "current-password"}
        enterKeyHint="go"
        required
        value={password}
        onChange={(e) => {
          onPasswordChange(e.target.value);
          setInvalid((v) => ({ ...v, password: undefined }));
          setProblem(null);
        }}
        hint={signup ? `At least ${MIN_PASSWORD} characters.` : undefined}
        error={passwordError}
      />

      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? (signup ? "Creating account…" : "Signing in…") : signup ? "Create account" : "Sign in"}
      </Button>

      <div className="text-sm text-muted-foreground text-center">
        {signup ? (
          <p>
            Already have an account?{" "}
            <Link to="/auth?mode=signin" replace state={{ email }} className={textLink}>Sign in</Link>
          </p>
        ) : (
          <>
            <p>
              <Link to="/auth?mode=forgot" state={{ email }} className={textLink}>Forgot your password?</Link>
            </p>
            <p>
              New here?{" "}
              <Link to="/auth?mode=signup" replace state={{ email }} className={textLink}>Create an account</Link>
            </p>
          </>
        )}
      </div>
    </form>
  );
};

export default AuthForm;
