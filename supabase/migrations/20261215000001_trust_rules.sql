-- Who may write what. Until now the app was trusted to fill in approvals, text
-- and links itself, so anyone calling the API directly could put games on other
-- people's profiles, change their rank, force friendships, forge the
-- leaderboard, or send notifications saying anything.
--
-- These rules allow exactly what the app does. Requests without a signed-in
-- user (the dashboard, edge functions) are left alone. Safe to run twice.
--
-- Changes that need new columns written by the app (for example marking a game
-- as a duplicate, or profile pictures from another site) must extend the grants
-- and limits below.

begin;

-- ── Helpers ─────────────────────────────────────────────────────────────────
-- In their own schema, so they can't be called through the API.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friend_requests f
    where f.status = 'accepted'
      and ((f.sender_id = a and f.receiver_id = b) or (f.sender_id = b and f.receiver_id = a))
  )
$$;

-- Does `target` let `actor` put games on their profile without asking?
create or replace function private.auto_approves(target uuid, actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target = actor or exists (
    select 1 from public.friend_requests f
    where f.status = 'accepted'
      and ((f.sender_id = target and f.receiver_id = actor and f.sender_auto_approve)
        or (f.receiver_id = target and f.sender_id = actor and f.receiver_auto_approve))
  )
$$;

create or replace function private.joined_tournament(t uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournament_participants p
    where p.tournament_id = t and p.user_id = (select auth.uid()) and p.status = 'joined'
  )
$$;

create or replace function private.in_game(g uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.games x where x.id = g and x.created_by = (select auth.uid()))
      or exists (select 1 from public.game_players p
                 where p.game_id = g and p.user_id = (select auth.uid()) and p.submission_status = 'approved')
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- ── Games ───────────────────────────────────────────────────────────────────
-- No future dates. "Logged by photo", which is what puts a game on the
-- leaderboard, only sticks if the photo reader was really used: at most one
-- game per photo read since yesterday (UTC).
create or replace function private.games_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_since date := (now() at time zone 'utc')::date - 1;
  v_reads bigint;
  v_used  bigint;
begin
  if auth.uid() is null then return new; end if;
  new.created_at := now();
  new.played_at  := least(coalesce(new.played_at, now()), now());
  if new.logged_via_photo then
    select coalesce(sum(u.parse_count), 0) into v_reads
      from public.parse_usage u where u.user_id = auth.uid() and u.month >= v_since;
    select count(*) into v_used
      from public.games g
      where g.created_by = auth.uid() and g.logged_via_photo
        and g.created_at >= v_since::timestamp at time zone 'utc';
    new.logged_via_photo := v_used < v_reads;
  end if;
  return new;
end $$;

drop trigger if exists games_before_insert on public.games;
create trigger games_before_insert before insert on public.games
  for each row execute function private.games_before_insert();

-- The app only ever corrects the result of a saved game.
revoke update on public.games from anon, authenticated;
grant update (result) on public.games to authenticated;

-- ── Players in a game ───────────────────────────────────────────────────────
-- The server decides whether a tag needs accepting, whatever the request says.
create or replace function private.game_players_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return new; end if;

  if tg_op = 'INSERT' then
    new.submitted_by := v_uid;
    if (select count(*) from public.game_players p where p.game_id = new.game_id) >= 8 then
      raise exception 'A game has at most 8 players.' using errcode = '23514';
    end if;
    -- One seat per person, so stats can't be counted twice.
    if new.user_id is not null and exists (
      select 1 from public.game_players p where p.game_id = new.game_id and p.user_id = new.user_id
    ) then
      new.user_id := null;
    end if;
    new.submission_status := case
      when new.user_id is null or private.auto_approves(new.user_id, v_uid) then 'approved' else 'pending'
    end::public.stat_submission_status;
    return new;
  end if;

  if new.user_id is distinct from old.user_id then
    if new.user_id is null then
      -- Untagged, by the uploader or the person themselves.
      if new.submission_status <> 'rejected' then new.submission_status := 'approved'; end if;
    elsif old.submitted_by is distinct from v_uid then
      raise exception 'Only the person who logged this game can tag players.' using errcode = '42501';
    elsif exists (
      select 1 from public.game_players p
      where p.game_id = old.game_id and p.user_id = new.user_id and p.id <> old.id
    ) then
      raise exception 'That player is already in this game.' using errcode = '23505';
    else
      new.submission_status := case
        when private.auto_approves(new.user_id, v_uid) then 'approved' else 'pending'
      end::public.stat_submission_status;
    end if;
  elsif new.submission_status is distinct from old.submission_status
    and old.user_id is distinct from v_uid then
    new.submission_status := old.submission_status; -- only the tagged person accepts
  end if;
  return new;
end $$;

drop trigger if exists game_players_before_write on public.game_players;
create trigger game_players_before_write before insert or update on public.game_players
  for each row execute function private.game_players_before_write();

-- Without its own check, the old rule applied to the row *after* the change
-- too, so rejecting a tag (which clears your id from it) always failed.
drop policy if exists "Users can update own stats or submitted stats" on public.game_players;
create policy "Users can update own stats or submitted stats" on public.game_players
  for update to authenticated
  using ((select auth.uid()) in (user_id, submitted_by))
  with check (user_id is null or (select auth.uid()) in (user_id, submitted_by));

revoke update on public.game_players from anon, authenticated;
grant update (player_name, score, goals, assists, saves, shots, is_mvp, contribution_score, user_id, submission_status)
  on public.game_players to authenticated;

-- ── Ranks read from scoreboards ─────────────────────────────────────────────
-- Same as before, but a game only moves your rank once it's approved: straight
-- away for your own games and friends you trust, otherwise when you accept.
create or replace function public.update_rank_from_game_player()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games%rowtype;
begin
  if new.user_id is null or new.rank_tier is null or new.submission_status <> 'approved' then
    return new;
  end if;
  select * into v_game from public.games where id = new.game_id;
  if v_game.game_type is distinct from 'competitive' then return new; end if;

  insert into public.ranks (user_id, game_mode, game_type, rank_tier, rank_division)
  values (new.user_id, v_game.game_mode, 'competitive', new.rank_tier, new.rank_division)
  on conflict (user_id, game_mode, game_type) do update set
    rank_tier = excluded.rank_tier, rank_division = excluded.rank_division, updated_at = now()
  where public.ranks.updated_at < v_game.played_at;
  return new;
end $$;

drop trigger if exists on_game_player_approved_update_rank on public.game_players;
create trigger on_game_player_approved_update_rank
  after update of submission_status on public.game_players
  for each row when (old.submission_status = 'pending' and new.submission_status = 'approved')
  execute function public.update_rank_from_game_player();

-- ── Friend requests ─────────────────────────────────────────────────────────
drop policy if exists "Users can send friend requests" on public.friend_requests;
create policy "Users can send friend requests" on public.friend_requests
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and status = 'pending');

drop policy if exists "Users can update received requests" on public.friend_requests;
create policy "Users can update received requests" on public.friend_requests
  for update to authenticated
  using (receiver_id = (select auth.uid()))
  with check (receiver_id = (select auth.uid()));

revoke update on public.friend_requests from anon, authenticated;
grant update (status) on public.friend_requests to authenticated;

-- ── Notifications ───────────────────────────────────────────────────────────
alter table public.notifications
  add column if not exists sender_id uuid references auth.users(id) on delete set null;
create index if not exists notifications_sender_created_idx
  on public.notifications (sender_id, created_at);

-- A notification has to match something that really happened between the two
-- people, and the server writes its text. Repeats and floods are dropped.
create or replace function private.notifications_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_name   text;
  v_friend boolean;
  v_sent   bigint;
  v_game   public.games%rowtype;
  v_label  text;
  v_status text;
  v_tour   public.tournaments%rowtype;
begin
  if v_uid is null then return new; end if;
  if new.user_id = v_uid then return null; end if;

  select left(coalesce(nullif(trim(p.rl_account_name), ''), p.username), 40) into v_name
    from public.profiles p where p.user_id = v_uid;
  v_name   := coalesce(v_name, 'Someone');
  v_friend := private.are_friends(v_uid, new.user_id);

  new.sender_id := v_uid;
  new.read := false;
  new.created_at := now();

  if new.type in ('game_shared', 'stat_edit') then
    select * into v_game from public.games g
      where g.id = (new.payload->>'game_id')::uuid and g.created_by = v_uid;
    if not found then raise exception 'Not your game.' using errcode = '42501'; end if;
    v_label := case when v_game.game_mode::text like '%\_%'
      then initcap(split_part(v_game.game_mode::text, '_', 1)) else v_game.game_mode::text end;

    if new.type = 'game_shared' then
      select p.submission_status::text into v_status from public.game_players p
        where p.game_id = v_game.id and p.user_id = new.user_id;
      if not found then raise exception 'They are not in that game.' using errcode = '42501'; end if;
      new.title := case when v_status = 'pending' then v_name || ' tagged you in a game' else 'New game logged' end;
      new.body  := case when v_status = 'pending'
        then 'Confirm whether you played in this ' || v_label || ' game.'
        else v_name || ' logged a ' || v_label || ' game that includes you.' end;
      new.payload := jsonb_build_object('game_id', v_game.id, 'requires_approval', v_status = 'pending');
    else
      if not exists (select 1 from public.notifications n
                     where n.user_id = new.user_id and n.sender_id = v_uid and n.type = 'game_shared'
                       and n.payload->>'game_id' = v_game.id::text) and not v_friend then
        raise exception 'They were not in that game.' using errcode = '42501';
      end if;
      new.title := v_name || ' removed your link from a game';
      new.body  := 'A ' || v_label || ' game you were tagged in was edited and your account is no longer linked to it.';
      new.payload := jsonb_build_object('game_id', v_game.id);
    end if;
    if exists (select 1 from public.notifications n
               where n.user_id = new.user_id and n.type = new.type and n.payload->>'game_id' = v_game.id::text) then
      return null;
    end if;

  elsif new.type = 'friend_request' then
    if not exists (select 1 from public.friend_requests f
                   where f.sender_id = v_uid and f.receiver_id = new.user_id and f.status = 'pending') then
      raise exception 'No friend request was sent.' using errcode = '42501';
    end if;
    if exists (select 1 from public.notifications n
               where n.user_id = new.user_id and n.sender_id = v_uid and n.type = 'friend_request'
                 and (not n.read or n.created_at > now() - interval '1 day')) then
      return null;
    end if;
    new.title   := v_name || ' sent you a friend request';
    new.body    := 'Open the Friends tab to accept or decline.';
    new.payload := jsonb_build_object('sender_id', v_uid);

  elsif new.type = 'tournament_invite' then
    select t.* into v_tour from public.tournaments t
      join public.tournament_participants p on p.tournament_id = t.id and p.user_id = new.user_id
      where t.id = (new.payload->>'tournament_id')::uuid and t.user_id = v_uid;
    if not found then raise exception 'They are not invited to that tournament.' using errcode = '42501'; end if;
    if exists (select 1 from public.notifications n
               where n.user_id = new.user_id and n.type = new.type and n.payload->>'tournament_id' = v_tour.id::text) then
      return null;
    end if;
    new.title   := v_name || ' invited you to a tournament';
    new.body    := v_tour.game_mode::text || ' ' || initcap(replace(v_tour.tournament_type::text, '_', ' '))
                   || '. Tap Join in the banner to enter Tournament Mode.';
    new.payload := jsonb_build_object('tournament_id', v_tour.id);

  else
    raise exception 'Unknown notification.' using errcode = '42501';
  end if;

  select count(*) into v_sent from public.notifications n
    where n.sender_id = v_uid and n.created_at > now() - interval '1 day';
  if v_sent >= (case when v_friend then 400 else 50 end) then return null; end if;
  return new;
end $$;

drop trigger if exists notifications_before_insert on public.notifications;
create trigger notifications_before_insert before insert on public.notifications
  for each row execute function private.notifications_before_insert();

drop policy if exists "Service role can insert notifications" on public.notifications;
drop policy if exists "Anyone can insert notifications" on public.notifications;
drop policy if exists "Signed-in users send notifications" on public.notifications;
create policy "Signed-in users send notifications" on public.notifications
  for insert to authenticated with check (sender_id = (select auth.uid()));

revoke update on public.notifications from anon, authenticated;
grant update (read) on public.notifications to authenticated;

-- ── Tournaments ─────────────────────────────────────────────────────────────
-- Owners can add themselves, and invite friends. Nobody is added as "joined"
-- without joining.
drop policy if exists "Owner manages roster" on public.tournament_participants;
create policy "Owner manages roster" on public.tournament_participants
  for insert to authenticated
  with check (
    exists (select 1 from public.tournaments t
            where t.id = tournament_participants.tournament_id and t.user_id = (select auth.uid()))
    and (user_id = (select auth.uid())
         or (status = 'invited' and not is_owner and private.are_friends((select auth.uid()), user_id)))
  );

-- Only joined players change a bracket, and only with games they were in.
drop policy if exists "Participants insert tournament games" on public.tournament_games;
create policy "Participants insert tournament games" on public.tournament_games
  for insert to authenticated
  with check (private.joined_tournament(tournament_id) and private.in_game(game_id));

drop policy if exists "Participants update tournament games" on public.tournament_games;
create policy "Participants update tournament games" on public.tournament_games
  for update to authenticated
  using (private.joined_tournament(tournament_id))
  with check (private.joined_tournament(tournament_id) and private.in_game(game_id));

drop policy if exists "Participants delete tournament games" on public.tournament_games;
create policy "Participants delete tournament games" on public.tournament_games
  for delete to authenticated using (private.joined_tournament(tournament_id));

revoke update on public.tournament_games from anon, authenticated;
grant update (game_id) on public.tournament_games to authenticated;

-- ── Sensible limits ─────────────────────────────────────────────────────────
-- NOT VALID: applies to new and edited rows without rechecking old ones.
alter table public.game_players drop constraint if exists game_players_sane;
alter table public.game_players add constraint game_players_sane check (
  score between 0 and 9999 and goals between 0 and 99 and assists between 0 and 99
  and saves between 0 and 99 and shots between 0 and 99
  and coalesce(damage, 0) between 0 and 99999
  and coalesce(mmr, 0) between 0 and 9999 and coalesce(mmr_change, 0) between -999 and 999
  and coalesce(contribution_score, 0) between 0 and 1000
  and char_length(player_name) <= 64
) not valid;

-- Pictures only from this project's own storage, in the owner's own folder.
alter table public.games drop constraint if exists games_own_photo;
alter table public.games add constraint games_own_photo check (
  screenshot_url is null or screenshot_url like
    'https://zpdxcizzaklqvmwpvocs.supabase.co/storage/v1/object/public/screenshots/' || created_by || '/%'
) not valid;

alter table public.profiles drop constraint if exists profiles_sane;
alter table public.profiles add constraint profiles_sane check (
  char_length(username) <= 64 and coalesce(char_length(rl_account_name), 0) <= 64
  and coalesce(char_length(bio), 0) <= 500 and coalesce(char_length(favorite_car), 0) <= 100
  and (banner_url is null or banner_url like
    'https://zpdxcizzaklqvmwpvocs.supabase.co/storage/v1/object/public/screenshots/%' || user_id || '/%')
  and (avatar_url is null or avatar_url like
    'https://zpdxcizzaklqvmwpvocs.supabase.co/storage/v1/object/public/screenshots/avatars/' || user_id || '/%')
) not valid;

-- ── Photo storage ───────────────────────────────────────────────────────────
-- Photos still open from their link, but nobody can list everyone's files, or
-- upload or delete outside their own folders.
drop policy if exists "Anyone can view screenshots" on storage.objects;
drop policy if exists "Authenticated users can upload screenshots" on storage.objects;
drop policy if exists "Users can delete own screenshots" on storage.objects;
drop policy if exists "Own files: view" on storage.objects;
drop policy if exists "Own files: upload" on storage.objects;
drop policy if exists "Own files: delete" on storage.objects;

create or replace function private.own_file(bucket text, path text)
returns boolean language sql stable set search_path = '' as $$
  select bucket = 'screenshots' and (
    split_part(path, '/', 1) = (select auth.uid())::text
    or (split_part(path, '/', 1) = 'avatars' and split_part(path, '/', 2) = (select auth.uid())::text)
  )
$$;
revoke all on function private.own_file(text, text) from public;
grant execute on function private.own_file(text, text) to authenticated;

create policy "Own files: view"   on storage.objects for select to authenticated using (private.own_file(bucket_id, name));
create policy "Own files: upload" on storage.objects for insert to authenticated with check (private.own_file(bucket_id, name));
create policy "Own files: delete" on storage.objects for delete to authenticated using (private.own_file(bucket_id, name));

-- ── Leaderboard ─────────────────────────────────────────────────────────────
-- Same as 20261215000000, except that tags nobody accepted don't count, and a
-- win is judged from the player's own team rather than the uploader's.
create or replace function public.get_leaderboard(p_window text, p_stat text default 'games')
returns table(user_id uuid, rl_name text, avatar_url text, stat_value bigint, rank bigint)
language sql stable security definer set search_path = public as $$
  with base as (
    select
      p.user_id,
      coalesce(p.rl_account_name, p.username) as rl_name,
      p.avatar_url,
      case p_stat
        when 'wins' then count(distinct g.id) filter (
          where g.result = case when up.team is null or gp.team is null or up.team = gp.team then 'win' else 'loss' end)
        when 'goals'   then coalesce(sum(gp.goals), 0)
        when 'assists' then coalesce(sum(gp.assists), 0)
        when 'saves'   then coalesce(sum(gp.saves), 0)
        when 'score'   then coalesce(sum(gp.score), 0)
        else                count(distinct g.id)
      end::bigint as stat_value
    from public.profiles p
    join public.game_players gp on gp.user_id = p.user_id and gp.submission_status = 'approved'
    join public.games g on g.id = gp.game_id
    left join lateral (
      select c.team from public.game_players c
      where c.game_id = g.id and c.user_id = g.created_by limit 1
    ) up on true
    where p.show_on_leaderboard = true
      and g.logged_via_photo = true
      and (
        (g.game_type = 'competitive' and g.game_mode in ('1v1', '2v2', '3v3'))
        or (g.game_type = 'tournament' and g.game_mode in ('2v2', '3v3') and g.tournament_type = 'soccar')
      )
      and (
        p_window = 'all'
        or (p_window = '7d'  and g.played_at >= now() - interval '7 days')
        or (p_window = '28d' and g.played_at >= now() - interval '28 days')
        or (p_window = 'season' and g.played_at >= (
              select s.starts_at from public.seasons s
              where s.starts_at <= now() order by s.starts_at desc limit 1))
      )
    group by p.user_id, p.rl_account_name, p.username, p.avatar_url
  )
  select user_id, rl_name, avatar_url, stat_value, rank() over (order by stat_value desc)
  from base where stat_value > 0 order by stat_value desc limit 100;
$$;

commit;
