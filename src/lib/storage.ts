import { supabase } from "@/integrations/supabase/client";

// Scoreboard photos live in a private bucket and are saved as "scoreboards/<path>".
// Profile pictures, and photos from before that bucket existed, are public URLs.
const PRIVATE = "scoreboards";
const MARKER = "/storage/v1/object/public/screenshots/";

/** Which file a saved photo or picture refers to, or null if it isn't one of ours. */
export function storedFile(saved: string | null | undefined): { bucket: string; path: string } | null {
  if (!saved) return null;
  if (saved.startsWith(`${PRIVATE}/`)) return { bucket: PRIVATE, path: saved.slice(PRIVATE.length + 1) };
  const i = saved.indexOf(MARKER);
  const path = i < 0 ? "" : decodeURIComponent(saved.slice(i + MARKER.length).split(/[?#]/)[0]);
  return path ? { bucket: "screenshots", path } : null;
}

/** Uploads a scoreboard photo and returns what to save on the game. */
export async function uploadScoreboard(userId: string, photo: Blob, ext: string): Promise<string> {
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(PRIVATE).upload(path, photo, { contentType: photo.type || "image/jpeg" });
  if (error) throw error;
  return `${PRIVATE}/${path}`;
}

/** An address the photo can be shown from. Links to private photos last five minutes. */
export async function photoUrl(saved: string): Promise<string> {
  const file = storedFile(saved);
  if (file?.bucket !== PRIVATE) return saved;
  const { data, error } = await supabase.storage.from(PRIVATE).createSignedUrl(file.path, 300);
  if (error) throw error;
  return data.signedUrl;
}

/** Best effort: a leftover file shouldn't make the action that orphaned it look failed. */
export async function removeUpload(saved: string | null | undefined): Promise<void> {
  try {
    const file = storedFile(saved);
    if (file) await supabase.storage.from(file.bucket).remove([file.path]);
  } catch { /* nothing the user can do about it */ }
}
