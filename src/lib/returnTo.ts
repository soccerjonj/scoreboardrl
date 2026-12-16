/**
 * Where somebody was headed when they were asked to sign in. Kept on the
 * device because confirming an email opens a new tab.
 */
const KEY = "return_to";
const KEEP_MS = 24 * 60 * 60 * 1000;

/** Only ever a page of this app, never another site. */
const safe = (path: unknown): path is string => typeof path === "string" && /^\/(?![/\\])/.test(path);

export function rememberReturn(path: string) {
  try { if (safe(path)) localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* private mode */ }
}

export function returnPath(now = Date.now()): string | null {
  try {
    const { path, at } = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {};
    return safe(path) && now - at < KEEP_MS ? path : null;
  } catch { return null; }
}

export const forgetReturn = () => { try { localStorage.removeItem(KEY); } catch { /* private mode */ } };
