/** Turns Supabase auth errors into something a person can act on. */
export type AuthProblem = {
  code: string;
  message: string;
  /** Which field to show it under; none means the form as a whole. */
  field?: "email" | "password";
};

export const MIN_PASSWORD = 8;

const OFFLINE = "Can't reach the server. Check your connection and try again.";

export function describeAuthError(err: unknown): AuthProblem {
  const e = (err ?? {}) as { code?: string; message?: string; status?: number; name?: string };
  const raw = e.message ?? "";
  const is = (code: string, pattern: RegExp) => e.code === code || (!e.code && pattern.test(raw));

  if (is("invalid_credentials", /invalid login credentials/i))
    return { code: "invalid_credentials", field: "password", message: "That email and password don't match. Try again, or reset your password." };
  if (is("email_not_confirmed", /email not confirmed/i))
    return { code: "email_not_confirmed", message: "Your email isn't confirmed yet. Open the link we sent you first." };
  if (e.code === "user_already_exists" || e.code === "email_exists" || /already registered/i.test(raw))
    return { code: "user_already_exists", field: "email", message: "There's already an account with this email." };
  if (e.code === "weak_password" || e.name === "AuthWeakPasswordError")
    return { code: "weak_password", field: "password", message: "That password is too easy to guess. Make it longer, or mix in numbers and symbols." };
  if (e.code === "same_password")
    return { code: "same_password", field: "password", message: "That's already your password. Choose a different one." };
  if (e.code === "email_address_invalid" || /unable to validate email|invalid format/i.test(raw))
    return { code: "email_address_invalid", field: "email", message: "That email address doesn't look right." };
  if (e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit" || e.status === 429) {
    const seconds = raw.match(/after (\d+) seconds?/i)?.[1];
    return {
      code: "rate_limited",
      message: seconds
        ? `We just sent one. Try again in ${seconds} seconds.`
        : "Too many tries right now. Wait a few minutes and try again.",
    };
  }
  if (e.code === "signup_disabled" || e.code === "email_provider_disabled")
    return { code: "signup_disabled", message: "New accounts are paused right now. Please try again later." };
  if (e.code === "email_address_not_authorized" || /sending .*email/i.test(raw))
    return { code: "email_failed", message: "We couldn't send the email. Please try again in a few minutes." };
  if (e.code === "session_not_found" || e.code === "session_expired" || e.name === "AuthSessionMissingError")
    return { code: "session_expired", message: "This link has expired. Ask for a new one." };
  if (e.status === 0 || e.name === "AuthRetryableFetchError" || /failed to fetch|load failed|networkerror/i.test(raw))
    return { code: "offline", message: OFFLINE };

  return { code: "unknown", message: "Something went wrong on our side. Please try again." };
}

export function checkEmail(email: string): string | null {
  if (!email.trim()) return "Enter your email.";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : "That email address doesn't look right.";
}

export function checkNewPassword(password: string): string | null {
  if (!password) return "Choose a password.";
  return password.length >= MIN_PASSWORD ? null : `Use at least ${MIN_PASSWORD} characters.`;
}
