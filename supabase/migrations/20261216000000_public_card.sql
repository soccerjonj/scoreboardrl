-- The Player Card for people who aren't signed in, so a shared profile link
-- shows something before asking anyone to sign up.
--
-- Games stay closed to signed-out visitors. This returns only what the card
-- draws: one player's latest season, as numbers. No dates, no ids, no photos,
-- and nobody else's name; the other players in a game are added together.
--
-- Players who turned off "Appear on leaderboard" have no public card.
-- Safe to run twice.

begin;

create or replace function public.public_card(player uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with person as (
    select p.user_id, p.rl_account_name, p.username, p.avatar_url, p.bio, p.favorite_car
    from public.profiles p
    where p.user_id = player and p.show_on_leaderboard
  ),
  -- Ranked 1v1, 2v2 and 3v3 and Soccar tournaments: the games every record counts.
  mine as (
    select g.id, g.played_at, g.game_mode, g.game_type, g.tournament_type, g.result, g.created_by,
           me.id as seat, me.team, me.score, me.goals, me.assists, me.saves, me.shots, me.is_mvp, me.mmr
    from person
    cross join lateral (
      select * from public.game_players gp where gp.user_id = person.user_id
      union all
      -- Their own older games, from before their name was linked to their account.
      select gp.* from public.games own join public.game_players gp on gp.game_id = own.id
      where own.created_by = person.user_id and gp.user_id is null
        and lower(trim(gp.player_name)) = lower(trim(person.rl_account_name))
        and not exists (select 1 from public.game_players x where x.game_id = own.id and x.user_id = person.user_id)
    ) me
    join public.games g on g.id = me.game_id
    where (g.created_by = person.user_id or me.submission_status = 'approved')
      and ((g.game_type = 'competitive' and g.game_mode in ('1v1', '2v2', '3v3'))
        or (g.game_type = 'tournament' and g.game_mode in ('2v2', '3v3') and g.tournament_type = 'soccar'))
  ),
  season as (
    select s.number, s.name, s.starts_at,
           (select min(n.starts_at) from public.seasons n where n.starts_at > s.starts_at) as ends_at
    from public.seasons s
    where s.starts_at <= coalesce((select max(played_at) from mine), now())
    order by s.starts_at desc limit 1
  ),
  played as (
    select m.*, o.*
    from mine m
    join season s on m.played_at >= s.starts_at and (s.ends_at is null or m.played_at < s.ends_at)
    cross join lateral (
      select
        coalesce(sum(p.goals)   filter (where p.team = m.team), 0) as mate_goals,
        coalesce(sum(p.assists) filter (where p.team = m.team), 0) as mate_assists,
        coalesce(sum(p.saves)   filter (where p.team = m.team), 0) as mate_saves,
        coalesce(sum(p.shots)   filter (where p.team = m.team), 0) as mate_shots,
        coalesce(sum(p.score)   filter (where p.team = m.team), 0) as mate_score,
        count(*)                filter (where p.team <> m.team)    as opps,
        coalesce(sum(p.goals)   filter (where p.team <> m.team), 0) as opp_goals,
        coalesce(sum(p.assists) filter (where p.team <> m.team), 0) as opp_assists,
        coalesce(sum(p.saves)   filter (where p.team <> m.team), 0) as opp_saves,
        coalesce(sum(p.shots)   filter (where p.team <> m.team), 0) as opp_shots,
        coalesce(sum(p.score)   filter (where p.team <> m.team), 0) as opp_score,
        max(p.team::text) filter (where p.user_id = m.created_by) as uploader_team
      from public.game_players p
      where p.game_id = m.id and p.id <> m.seat
    ) o
    order by m.played_at desc limit 2000
  )
  select jsonb_build_object(
    'name', coalesce(nullif(trim(person.rl_account_name), ''), person.username),
    'avatar_url', person.avatar_url,
    'bio', person.bio,
    'car', person.favorite_car,
    'season', (select jsonb_build_object('number', number, 'name', name) from season),
    'ranks', coalesce((
      select jsonb_agg(jsonb_build_object('mode', r.game_mode, 'tier', r.rank_tier, 'division', r.rank_division, 'mmr', r.mmr) order by r.game_mode)
      from public.ranks r where r.user_id = person.user_id and r.game_type = 'competitive'), '[]'::jsonb),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object(
        'mode', d.game_mode,
        'type', d.game_type,
        -- The stored result is the uploader's. A player on the other side saw
        -- the opposite; if the uploader wasn't playing, go by goals.
        'win', case
          when d.created_by = person.user_id or d.team is null or d.uploader_team = d.team::text then d.result = 'win'
          when d.uploader_team is not null then d.result <> 'win'
          when d.goals + d.mate_goals = d.opp_goals then d.result = 'win'
          else d.goals + d.mate_goals > d.opp_goals end,
        'mvp', d.is_mvp,
        'mmr', d.mmr,
        -- score, goals, assists, saves, shots
        'me',    jsonb_build_array(d.score, d.goals, d.assists, d.saves, d.shots),
        'mates', jsonb_build_array(d.mate_score, d.mate_goals, d.mate_assists, d.mate_saves, d.mate_shots),
        'opps',  jsonb_build_array(d.opp_score, d.opp_goals, d.opp_assists, d.opp_saves, d.opp_shots),
        'opp_count', d.opps
      ) order by d.played_at) from played d), '[]'::jsonb)
  )
  from person
$$;

revoke all on function public.public_card(uuid) from public;
grant execute on function public.public_card(uuid) to anon, authenticated;

commit;
