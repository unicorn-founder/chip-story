-- Guests: the web studio lets a visitor try it before making an account
-- (apps/web src/app/try). A guest is a Supabase anonymous user (is_anonymous),
-- signed in with the public key, so anyone can make one; anonymous sign-ins are
-- on for the whole project. Three guards for that, beside the backend's own
-- (apps/backend app/lib/user-auth.ts turns guests away from every route but a
-- read, its cancel, Ask and usage; app/lib/usage.ts gives them one read):
--
-- 1. chip-photos is public and took any file from any signed-in user, anywhere.
--    A guest may now add only what a hand read needs: the frame mosaic
--    (runouts/<uid>/) and the reel's poster (reels/<uid>/). Restrictive, so it
--    narrows the existing "authenticated upload" policy for guests only;
--    everyone with an account uploads as before.
--
-- 2. public.guest_reads_today() counts today's reads (UTC) by guests, all of
--    them together, for the backend's daily cap (GUEST_READS_PER_DAY). Only the
--    service role may call it. Until this migration is in, the backend can't
--    count, and refuses guests' reads ("create a free account").
--
-- 3. A nightly pg_cron job deletes guests nobody has opened in 30 days: no
--    session refreshed since. Their rows go with them (every table cascades on
--    the user). Their files stay — storage.objects can't be deleted with SQL
--    (protect_objects_delete); clearing hand-clips/<uid>/ and chip-photos
--    runouts/<uid>/ needs the Storage API, a follow-up. A guest who made an
--    account is no longer anonymous and is never touched.

-- 1. What a guest may upload to chip-photos.
drop policy if exists "Guests upload only what a read needs" on storage.objects;
create policy "Guests upload only what a read needs"
on storage.objects
as restrictive
for insert
to authenticated
with check (
    bucket_id <> 'chip-photos'
    or coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
    or (
        (storage.foldername(name))[1] in ('runouts', 'reels')
        and (storage.foldername(name))[2] = (select auth.uid())::text
    )
);

-- 2. Guests' reads today, for the backend's cap.
create or replace function public.guest_reads_today()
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
      and u.kind = 'reel'
      and u.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
$$;

revoke all on function public.guest_reads_today() from public, anon, authenticated;
grant execute on function public.guest_reads_today() to service_role;

-- 3. Guests nobody has opened in 30 days.
create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid) from cron.job where jobname = 'delete-stale-guests';

select cron.schedule(
    'delete-stale-guests',
    '27 3 * * *',
    $$
        delete from auth.users u
        where u.is_anonymous
          and u.created_at < now() - interval '30 days'
          and not exists (
              select 1 from auth.sessions s
              where s.user_id = u.id
                and greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc') > now() - interval '30 days'
          );
    $$
);
