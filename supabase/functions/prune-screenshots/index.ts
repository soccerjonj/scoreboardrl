/**
 * prune-screenshots
 * ─────────────────
 * Deletes scoreboard photos (from the private `scoreboards` bucket, or the
 * public `screenshots` one for older games) for games older than the retention window, and clears the corresponding `games.screenshot_url`
 * column so the DB no longer holds a dangling URL.
 *
 * Why we run this
 * ───────────────
 * The screenshots are kept as a debug-aid / audit trail for the AI parse.
 * Once a game is more than 30 days old we never look at the photo again,
 * but each one is ~200–500 KB and they accumulate fast. On the Free tier
 * we have 1 GB of storage; pruning keeps the bucket flat instead of
 * growing linearly with usage.
 *
 * Auth model
 * ──────────
 * This function is intentionally privileged. The caller must present an
 * Authorization header with the project's SERVICE_ROLE_KEY (which is
 * already on the function's env), OR a matching PRUNE_SECRET env var.
 * Anonymous / anon-key callers are rejected.
 *
 * How to schedule it
 * ──────────────────
 *  Option A — pg_cron + pg_net (everything stays in Supabase, recommended)
 *    Once, in the Supabase SQL editor:
 *
 *      create extension if not exists pg_cron;
 *      create extension if not exists pg_net;
 *
 *      select cron.schedule(
 *        'prune-screenshots-daily',
 *        '15 3 * * *',                      -- every day at 03:15 UTC
 *        $$ select net.http_post(
 *             url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/prune-screenshots',
 *             headers := jsonb_build_object(
 *               'Authorization', 'Bearer <SERVICE_ROLE_KEY>',
 *               'Content-Type',  'application/json'
 *             ),
 *             body    := jsonb_build_object('retention_days', 30)
 *           ); $$
 *      );
 *
 *  Option B — GitHub Actions cron (free, runs on github.com)
 *    Add `.github/workflows/prune-screenshots.yml` with a `schedule:` trigger
 *    and a curl step that POSTs to the same URL with the same Authorization
 *    header (kept in repo secrets).
 *
 *  Option C — cron-job.org / EasyCron
 *    Any external scheduler works — just POST with the Authorization header.
 *
 * Body params (all optional)
 *   { retention_days?: number; dry_run?: boolean; batch_size?: number }
 *
 * Response
 *   { deleted, cleared, batches, errors, dry_run, retention_days }
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

const DEFAULT_RETENTION_DAYS = 30;
const DEFAULT_BATCH_SIZE     = 200;
const BUCKET                  = "screenshots"; // profile pictures and older photos
const PRIVATE_BUCKET          = "scoreboards";

/** The file behind a game's screenshot_url, only if it's in that player's own folder. */
function photoFile(saved: string, owner: string): { bucket: string; path: string } | null {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = saved.indexOf(marker);
  const file = saved.startsWith(`${PRIVATE_BUCKET}/`)
    ? { bucket: PRIVATE_BUCKET, path: saved.slice(PRIVATE_BUCKET.length + 1) }
    : i === -1 ? null : { bucket: BUCKET, path: saved.slice(i + marker.length) };
  return file?.path.startsWith(`${owner}/`) ? file : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST")    return json(405, { error: "method_not_allowed" });

  const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const SUPABASE_URL     = Deno.env.get("SUPABASE_URL");
  const PRUNE_SECRET     = Deno.env.get("PRUNE_SECRET"); // optional alt auth

  if (!SERVICE_ROLE_KEY || !SUPABASE_URL) {
    return json(500, { error: "service_role_or_url_missing" });
  }

  // Auth — accept either the service role JWT or a dedicated shared secret.
  const authHeader = req.headers.get("authorization") ?? "";
  const presented = authHeader.replace(/^Bearer\s+/i, "").trim();
  const authorized =
    (presented && presented === SERVICE_ROLE_KEY) ||
    (PRUNE_SECRET && presented === PRUNE_SECRET);
  if (!authorized) return json(401, { error: "unauthorized" });

  // Parse optional body
  let retentionDays = DEFAULT_RETENTION_DAYS;
  let batchSize     = DEFAULT_BATCH_SIZE;
  let dryRun        = false;
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.retention_days === "number" && body.retention_days > 0)
      retentionDays = Math.min(body.retention_days, 365);
    if (typeof body?.batch_size === "number" && body.batch_size > 0)
      batchSize = Math.min(body.batch_size, 1000);
    if (body?.dry_run === true) dryRun = true;
  } catch { /* tolerate empty body */ }

  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.2");
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let deleted = 0;
  let cleared = 0;
  let batches = 0;
  const errors: string[] = [];

  // Loop until we drain everything older than the cutoff. Each iteration is
  // capped to `batchSize` rows so a backlog can't single-shot the function
  // timeout (Edge Functions cap at ~60s).
  while (true) {
    const { data: rows, error: selErr } = await admin
      .from("games")
      .select("id, created_by, screenshot_url")
      .not("screenshot_url", "is", null)
      .lt("played_at", cutoff)
      .limit(batchSize);

    if (selErr) {
      errors.push(`select: ${selErr.message}`);
      break;
    }
    if (!rows || rows.length === 0) break;

    batches += 1;

    // Unrecognised values have no file to delete but are still cleared below,
    // so they aren't picked up again.
    const ids: string[] = [];
    const paths: Record<string, string[]> = { [BUCKET]: [], [PRIVATE_BUCKET]: [] };
    for (const r of rows as Array<{ id: string; created_by: string; screenshot_url: string }>) {
      ids.push(r.id);
      const file = photoFile(r.screenshot_url, r.created_by);
      if (file) paths[file.bucket].push(file.path);
    }
    const count = paths[BUCKET].length + paths[PRIVATE_BUCKET].length;

    if (dryRun) {
      // Don't mutate anything — just count
      deleted += count;
      cleared += ids.length;
      // Avoid infinite loop in dry-run by exiting after one batch
      break;
    }

    let failed = false;
    for (const [bucket, files] of Object.entries(paths)) {
      if (files.length === 0) continue;
      const { error: rmErr } = await admin.storage.from(bucket).remove(files);
      if (rmErr) {
        errors.push(`${bucket} remove (batch ${batches}): ${rmErr.message}`);
        failed = true;
      } else {
        deleted += files.length;
      }
    }
    // Keep the links so tomorrow's run tries these files again.
    if (failed) break;

    if (ids.length > 0) {
      const { error: updErr } = await admin
        .from("games")
        .update({ screenshot_url: null })
        .in("id", ids);
      if (updErr) {
        errors.push(`games.update (batch ${batches}): ${updErr.message}`);
      } else {
        cleared += ids.length;
      }
    }

    // If we got fewer than batchSize, the queue is drained.
    if (rows.length < batchSize) break;
  }

  // ── Orphaned avatar cleanup ────────────────────────────────────────────────
  // Avatars live at `avatars/<user_id>/<ts>.<ext>` and are never tied to a game,
  // so the loop above never touches them. The app deletes the previous avatar on
  // change, but older ones (and any left by earlier app versions) accumulate.
  // Delete every avatar object no profile currently points at that is older than
  // a 1-day grace window (so we never race a fresh upload).
  let avatarsDeleted = 0;
  try {
    const marker = `/storage/v1/object/public/${BUCKET}/`;
    // Page through every profile: a missed one would lose its picture.
    const profs: Array<{ avatar_url: string | null }> = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin
        .from("profiles")
        .select("avatar_url")
        .not("avatar_url", "is", null)
        .order("user_id")
        .range(from, from + 999);
      if (error) throw error;
      profs.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }

    const inUse = new Set<string>();
    for (const p of profs) {
      const u = (p as any).avatar_url as string | null;
      if (!u) continue;
      const i = u.indexOf(marker);
      if (i !== -1) inUse.add(u.slice(i + marker.length));
    }

    const graceCutoff = Date.now() - 24 * 60 * 60 * 1000;
    const { data: userDirs } = await admin.storage
      .from(BUCKET)
      .list("avatars", { limit: 1000 });

    for (const dir of userDirs ?? []) {
      // Storage folders come back with id === null; skip stray files at root.
      if ((dir as any).id) continue;
      const prefix = `avatars/${dir.name}`;
      const { data: files } = await admin.storage
        .from(BUCKET)
        .list(prefix, { limit: 1000 });

      const toRemove: string[] = [];
      for (const f of files ?? []) {
        const path = `${prefix}/${f.name}`;
        if (inUse.has(path)) continue;
        const created = (f as any).created_at ? new Date((f as any).created_at).getTime() : 0;
        if (created && created > graceCutoff) continue; // too new — may be mid-upload
        toRemove.push(path);
      }

      if (toRemove.length === 0) continue;
      if (dryRun) {
        avatarsDeleted += toRemove.length;
        continue;
      }
      const { error: rmErr } = await admin.storage.from(BUCKET).remove(toRemove);
      if (rmErr) errors.push(`avatar remove (${dir.name}): ${rmErr.message}`);
      else avatarsDeleted += toRemove.length;
    }
  } catch (e) {
    errors.push(`avatar cleanup: ${e instanceof Error ? e.message : String(e)}`);
  }

  return json(200, {
    deleted,
    cleared,
    avatars_deleted: avatarsDeleted,
    batches,
    errors,
    dry_run: dryRun,
    retention_days: retentionDays,
    cutoff,
  });
});
