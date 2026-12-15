-- Teammates who joined a tournament can log its games, but only the owner could
-- update the tournament row, so the round never moved when a teammate logged.
-- Let joined players update it too. People who were only invited still can't.
drop policy if exists "Joined players update tournament" on public.tournaments;
create policy "Joined players update tournament"
  on public.tournaments
  for update
  to authenticated
  using (
    exists (
      select 1 from public.tournament_participants tp
      where tp.tournament_id = tournaments.id
        and tp.user_id = auth.uid()
        and tp.status = 'joined'
    )
  )
  with check (
    exists (
      select 1 from public.tournament_participants tp
      where tp.tournament_id = tournaments.id
        and tp.user_id = auth.uid()
        and tp.status = 'joined'
    )
  );

-- Policies can't limit columns, so limit them here to what the app changes:
-- nobody can hand a tournament to another account or rewrite its mode.
revoke update on public.tournaments from anon, authenticated;
grant update (status, outcome, current_round) on public.tournaments to authenticated;

-- People may update their own participant row to accept an invite. Without this
-- they could also point that row at a tournament they were never invited to,
-- which would now let them change it.
revoke update on public.tournament_participants from anon, authenticated;
grant update (status) on public.tournament_participants to authenticated;
