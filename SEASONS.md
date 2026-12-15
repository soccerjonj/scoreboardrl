# Season Management

A game belongs to a season by when it was played, and the current season is the latest one that has started. Nothing has to be switched over by hand.

Season dates come from two places:

- `src/lib/seasons.ts`: the dates known when the app was built.
- The `public.seasons` table in Supabase: adds to those and wins over them. The leaderboard's season window reads only this table, so keep it up to date.

They drive the leaderboard, the Stats time range, the season filter and headings on Games, and the countdown on Home.

| # | Starts (UTC) | Ends (UTC) |
|---|------|------|
| 22 | 2026-03-11 17:00 | 2026-06-10 17:00 |
| 23 | 2026-06-10 17:00 | 2026-09-23 16:00 |
| 24 | 2026-09-23 16:00 | 2026-12-14 17:00 |
| 25 | 2026-12-14 17:00 | not announced |

## When the next season is announced

Run this in the **Supabase SQL Editor**. It can be done ahead of time, and no deployment is needed. The app moves over by itself at `starts_at`.

```sql
UPDATE public.seasons SET ends_at = '2027-03-18 16:00:00+00' WHERE number = 25;  -- use the announced time

INSERT INTO public.seasons (number, name, starts_at)
VALUES (26, 'Season 26', '2027-03-18 16:00:00+00');
```

Setting `ends_at` turns on the countdown on Home, and the "ending soon" banner on the leaderboard for the last 14 days.

## Notes

- A season ends when the next one starts, even if its `ends_at` is empty.
- `is_current` is no longer read by anything. Leave it alone.
