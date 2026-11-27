-- Guests are the web studio's Free plan now (apps/web src/app/try): a visitor
-- without an account gets everything Free has, and the account is made only
-- when they go Pro (checkout's first step). Three changes to
-- 20261127130000_web_guests.sql for that:
--
-- 1. What a guest may upload to the public chip-photos bucket grows from what a
--    hand read needs to everything the studio's Free plan uploads, each into
--    the guest's own place: runouts/<uid>/ and reels/<uid>/ (a read's frame
--    mosaic and poster), reel-media/<uid>/ (their own pictures and sounds on a
--    reel or end card), avatars/<uid>/ (the brand kit's picture), and
--    <event id>/snapshots/ for a tournament of theirs (a stack photo). Still
--    restrictive, so it narrows the "authenticated upload" policy for guests
--    only; everyone with an account uploads as before.
--
-- 2. public.guest_drawings_today() counts today's drawings (UTC: pictures,
--    animations, voice-overs) by guests, all of them together, for the
--    backend's GUEST_DRAWINGS_PER_DAY cap, beside guest_reads_today(). Only the
--    service role may call it. Until it exists the backend can't count and
--    refuses guests' drawings ("paused for today").
--
-- 3. A guest is someone's whole Free plan, so the nightly clean-up keeps one
--    for 90 days without a visit instead of 30. Their files still stay (the
--    Storage API is needed to delete those; a follow-up).

-- 1. What a guest may upload to chip-photos.
drop policy if exists "Guests upload only what a read needs" on storage.objects;
drop policy if exists "Guests upload only into their own places" on storage.objects;
create policy "Guests upload only into their own places"
on storage.objects
as restrictive
for insert
to authenticated
with check (
    bucket_id <> 'chip-photos'
    or coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
    or (
        (storage.foldername(name))[1] in ('runouts', 'reels', 'reel-media', 'avatars')
        and (storage.foldername(name))[2] = (select auth.uid())::text
    )
    or (
        (storage.foldername(name))[2] = 'snapshots'
        and exists (
            select 1 from public.events e
            where e.id::text = (storage.foldername(name))[1]
              and e.user_id = (select auth.uid())
        )
    )
);

-- 2. Guests' drawings today, for the backend's cap.
create or replace function public.guest_drawings_today()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select count(*)::integer
    from public.ai_usage u
    join auth.users a on a.id = u.user_id
    where a.is_anonymous
      and u.kind = 'drawing'
      and u.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
$$;

revoke all on function public.guest_drawings_today() from public, anon, authenticated;
grant execute on function public.guest_drawings_today() to service_role;

-- 3. Guests nobody has opened in 90 days.
select cron.unschedule(jobid) from cron.job where jobname = 'delete-stale-guests';

select cron.schedule(
    'delete-stale-guests',
    '27 3 * * *',
    $$
        delete from auth.users u
        where u.is_anonymous
          and u.created_at < now() - interval '90 days'
          and not exists (
              select 1 from auth.sessions s
              where s.user_id = u.id
                and greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc') > now() - interval '90 days'
          );
    $$
);
