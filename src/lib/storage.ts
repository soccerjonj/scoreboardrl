import { supabase } from "@/integrations/supabase/client";

const MARKER = "/storage/v1/object/public/screenshots/";

/** Where a public `screenshots` URL points inside the bucket, or null for anything else. */
export function storagePath(url: string | null | undefined): string | null {
  const i = url?.indexOf(MARKER) ?? -1;
  return i < 0 ? null : decodeURIComponent(url!.slice(i + MARKER.length).split(/[?#]/)[0]) || null;
}

/** Best effort: a leftover file shouldn't make the action that orphaned it look failed. */
export async function removeUpload(url: string | null | undefined): Promise<void> {
  try {
    const path = storagePath(url);
    if (path) await supabase.storage.from("screenshots").remove([path]);
  } catch { /* the daily sweep catches photos that slip through */ }
}
