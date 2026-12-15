-- The parse counters are only ever called by the parse-scoreboard edge function
-- (service role). Postgres lets every role execute new functions by default, so
-- any client could call them with someone else's user id and use up that
-- person's limit. Restrict both to the service role.
revoke execute on function public.increment_parse_count(uuid, date, integer)
  from public, anon, authenticated;
revoke execute on function public.check_parse_rate(uuid, integer, integer)
  from public, anon, authenticated;

grant execute on function public.increment_parse_count(uuid, date, integer)
  to service_role;
grant execute on function public.check_parse_rate(uuid, integer, integer)
  to service_role;
