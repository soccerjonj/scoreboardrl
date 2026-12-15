/**
 * What an emailed auth link (confirm sign-up, reset password) said when the
 * app opened. supabase-js strips the URL as soon as it has used the tokens,
 * usually before a lazy page has loaded, so it is read once at startup.
 */
export type AuthLink = { type: string | null; failed: boolean };

export function parseAuthLink(url: string): AuthLink {
  const { hash, searchParams } = new URL(url);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ""));
  const get = (key: string) => hashParams.get(key) ?? searchParams.get(key);
  return {
    type: hashParams.has("access_token") ? hashParams.get("type") : null,
    failed: Boolean(get("error_code") || get("error_description")),
  };
}

let current = parseAuthLink(window.location.href);

export const getAuthLink = () => current;

/** Call once the link has been dealt with, so it isn't acted on twice. */
export const clearAuthLink = () => {
  current = { type: null, failed: false };
};
