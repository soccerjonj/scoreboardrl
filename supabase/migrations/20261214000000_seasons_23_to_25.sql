-- ──────────────────────────────────────────────────────────────────────────────
-- Catch the seasons table up to Season 25.
--
-- Season 22 ended 2026-06-10 but no later seasons were ever inserted, so the
-- app still labelled everything "Season 22" and the "this season" window
-- started in March. Patch-day start times are 9am PT.
--
--   Season 23  2026-06-10 16:00 UTC
--   Season 24  2026-09-23 16:00 UTC  (v2.76)
--   Season 25  2026-12-14 17:00 UTC  (v2.80, Rocket Pass ends 2027-03-18)
--
-- Season 25's end date isn't announced yet; set ends_at when it is and the
-- "season ending" banner appears automatically 14 days out.
--
-- Idempotent: safe to run more than once.
-- ──────────────────────────────────────────────────────────────────────────────

-- Only one row may be current (partial unique index), so clear it first.
UPDATE public.seasons SET is_current = false WHERE is_current = true;

INSERT INTO public.seasons (number, name, starts_at, ends_at, is_current) VALUES
  (23, 'Season 23', '2026-06-10 16:00:00+00', '2026-09-23 16:00:00+00', false),
  (24, 'Season 24', '2026-09-23 16:00:00+00', '2026-12-14 17:00:00+00', false),
  (25, 'Season 25', '2026-12-14 17:00:00+00', NULL, true)
ON CONFLICT (number) DO UPDATE
  SET name = EXCLUDED.name,
      starts_at = EXCLUDED.starts_at,
      ends_at = EXCLUDED.ends_at,
      is_current = EXCLUDED.is_current;
