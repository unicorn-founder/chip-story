-- Results on events, game types, and editable stack snapshots (app redesign v2).
--
-- Until now an event had no outcome: "Bust" inserted a 0-chip snapshot and
-- wrote events.busted_at, a column that never existed, so the update failed
-- silently. Lifetime profit, ROI and cashes need the result recorded.
--
--   game_type    what was played; sets which fields the app asks for
--   field_size   entrants, for average stack and "212th of 1,850"
--   result       how it ended; null while the event is still running
--   finish_place tournament finish, when cashed or won
--   payout       money taken out, in the event's currency (cash-out for cash games)
--   finished_at  when the result was recorded
--
-- Snapshots gain `source` (typed or scanned) and `updated_at`, and owners may
-- now edit their own snapshots, not only insert and delete them.

alter table public.events
  add column if not exists game_type text not null default 'tournament'
    check (game_type in ('tournament', 'cash', 'home')),
  add column if not exists field_size integer check (field_size is null or field_size > 0),
  add column if not exists result text check (result is null or result in ('busted', 'cashed', 'won')),
  add column if not exists finish_place integer check (finish_place is null or finish_place > 0),
  add column if not exists payout integer check (payout is null or payout >= 0),
  add column if not exists finished_at timestamptz;

alter table public.stack_snapshots
  add column if not exists source text not null default 'scan' check (source in ('scan', 'typed')),
  add column if not exists updated_at timestamptz;

-- Events busted the old way (a final 0-chip snapshot) get a result, so they
-- count in lifetime stats.
update public.events e
set result = 'busted',
    payout = 0,
    finished_at = (select max(s.created_at) from public.stack_snapshots s where s.event_id = e.id)
where e.result is null
  and exists (
    select 1 from public.stack_snapshots s
    where s.event_id = e.id
      and s.total_value = 0
      and s.created_at = (select max(s2.created_at) from public.stack_snapshots s2 where s2.event_id = e.id)
  );

-- Owners may update their own snapshots. The table's existing select/insert/
-- delete policies live only in the database, so create this one only if no
-- update policy is there yet.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'stack_snapshots' and cmd in ('UPDATE', 'ALL')
  ) then
    create policy "Users update their own snapshots" on public.stack_snapshots
      for update to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'events' and cmd in ('UPDATE', 'ALL')
  ) then
    create policy "Users update their own events" on public.events
      for update to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;
