-- Scoreboard photos move to a private bucket. The app asks for a short-lived
-- link each time one is opened, and only gets it if this person logged the game
-- or is tagged in it. games.screenshot_url holds 'scoreboards/<uid>/<file>' for
-- these. Photos already in the public `screenshots` bucket keep working until
-- the daily cleanup removes them at 30 days; profile pictures stay there.
-- Safe to run twice.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select 'scoreboards', 'scoreboards', false, file_size_limit, allowed_mime_types
from storage.buckets where id = 'screenshots'
on conflict (id) do update set public = false;

alter table public.games drop constraint if exists games_own_photo;
alter table public.games add constraint games_own_photo check (
  screenshot_url is null
  or screenshot_url like 'scoreboards/' || created_by || '/%'
  or screenshot_url like
    'https://zpdxcizzaklqvmwpvocs.supabase.co/storage/v1/object/public/screenshots/' || created_by || '/%'
) not valid;

create index if not exists games_screenshot_url_idx on public.games (screenshot_url) where screenshot_url is not null;

create or replace function private.own_file(bucket text, path text)
returns boolean language sql stable set search_path = '' as $$
  select (bucket in ('screenshots', 'scoreboards') and split_part(path, '/', 1) = (select auth.uid())::text)
    or (bucket = 'screenshots' and split_part(path, '/', 1) = 'avatars' and split_part(path, '/', 2) = (select auth.uid())::text)
$$;

-- Everyone signed in can read every game (profiles need that), so being able to
-- see the game isn't enough: this person must be tagged in it. People who logged
-- it are covered by "Own files: view". Rejecting a tag removes the access.
drop policy if exists "Photos of my games: view" on storage.objects;
create policy "Photos of my games: view" on storage.objects for select to authenticated using (
  bucket_id = 'scoreboards'
  and exists (select 1 from public.games g where g.screenshot_url = 'scoreboards/' || objects.name
              and public.user_is_game_participant(g.id, (select auth.uid())))
);

commit;
