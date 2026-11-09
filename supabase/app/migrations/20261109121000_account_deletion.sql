-- What the delete-account edge function needs to delete an account.
--
-- The app has always invoked `delete-account` (apps/mobile/services/account.ts),
-- but the function was never deployed, so every deletion failed. It is in
-- supabase/app/functions/delete-account/ now. It removes the user's files
-- through the Storage API (objects can't be deleted with SQL), then deletes the
-- auth user, and the rows go by cascade.
--
-- 1. chip_test_cases.event_id referenced events with no ON DELETE action, so a
--    user whose event had become a test case could not be deleted at all. The
--    test case stays; it just loses the link to the deleted event.
--
-- 2. account_storage_paths(uid) lists every file that belongs to the user:
--    whatever they uploaded themselves (owner_id), plus what the backend wrote
--    for them with the service role: their kits, their reel-read mosaics and
--    anything in their events' folders. Service role only.

alter table public.chip_test_cases drop constraint if exists chip_test_cases_event_id_fkey;
alter table public.chip_test_cases
    add constraint chip_test_cases_event_id_fkey
    foreign key (event_id) references public.events (id) on delete set null;

create or replace function public.account_storage_paths(uid uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
    select o.bucket_id, o.name
    from storage.objects o
    where o.bucket_id in ('chip-photos', 'hand-clips')
      and (
          o.owner_id = uid::text
          or (o.bucket_id = 'hand-clips' and o.name like uid::text || '/%')
          or o.name like 'kits/' || uid::text || '/%'
          or o.name like 'runouts/' || uid::text || '/%'
          or split_part(o.name, '/', 1) in (select e.id::text from public.events e where e.user_id = uid)
      );
$$;

revoke execute on function public.account_storage_paths(uuid) from public, anon, authenticated;
grant execute on function public.account_storage_paths(uuid) to service_role;
