import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import AuthLayout from "@/components/auth/AuthLayout";
import { FormError, PasswordField, textLink } from "@/components/auth/AuthField";
import { checkNewPassword, describeAuthError, MIN_PASSWORD } from "@/lib/authErrors";
import { clearAuthLink, getAuthLink } from "@/lib/authLink";

/** Opened from the reset email, which signs the person in. */
const ResetPassword = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Dealt with from here on; otherwise the home page would keep sending them back.
  useEffect(() => {
    if (getAuthLink().type) clearAuthLink();
  }, []);

  if (loading) return <div className="min-h-dvh bg-background" />;

  // The session, not the URL, says whether the link worked: the URL is cleared
  // once used, so refreshing here must still show the form.
  if (!user || getAuthLink().failed) {
    return (
      <AuthLayout title="This link has expired" subtitle="Reset links work once and only for a short time. We can send you a new one.">
        <div className="space-y-3 text-center">
          <Button asChild size="lg" className="w-full">
            <Link to="/auth?mode=forgot" replace>Send a new link</Link>
          </Button>
          <Link to="/auth?mode=signin" replace className={`${textLink} text-sm`}>Back to sign in</Link>
        </div>
      </AuthLayout>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const invalid = checkNewPassword(password);
    setFieldError(invalid);
    setError(null);
    if (invalid) return passwordRef.current?.focus();
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast({ title: "Password updated", description: "You're signed in." });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      const problem = describeAuthError(err);
      if (problem.field === "password") {
        setFieldError(problem.message);
        passwordRef.current?.focus();
      } else {
        setError(problem.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Set a new password" subtitle={<>For <span className="font-medium text-foreground break-all">{user.email}</span></>}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <FormError>{error}</FormError>}
        {/* Lets password managers update the right login. */}
        <input type="text" name="username" autoComplete="username" value={user.email ?? ""} readOnly hidden />
        <PasswordField
          ref={passwordRef}
          id="password"
          name="password"
          label="New password"
          autoComplete="new-password"
          enterKeyHint="go"
          required
          value={password}
          onChange={(e) => { setPassword(e.target.value); setFieldError(null); }}
          hint={`At least ${MIN_PASSWORD} characters.`}
          error={fieldError}
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? "Saving…" : "Save new password"}
        </Button>
      </form>
    </AuthLayout>
  );
};

export default ResetPassword;
