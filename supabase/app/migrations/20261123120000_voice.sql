-- Voice-overs in the creator's own voice (apps/backend src/app/lib/voice.ts).
--
-- voice-samples: a PRIVATE bucket holding each creator's recorded voice, at
-- `{user_id}/sample.wav`, with what they agreed to beside it
-- (`{user_id}/consent.json`: when, the words, their version, the client). No
-- policy lets a user read or write it: only the backend (service role) does,
-- to keep a sample, delete it, and send it with each voice-over request
-- (Mistral clones the voice from it on the spot and keeps nothing). The
-- backend also creates this bucket the first time it's needed, so voice-overs
-- work before this migration is applied; the account deletion below doesn't.
--
-- The voice-overs themselves go to chip-photos under `voice/{user_id}/`,
-- written by the service role (no owner), with an unlisted public link like
-- the creator's other sounds, so the editor and the MP4 export can play them.
--
-- account_storage_paths now lists both, so deleting an account deletes the
-- voice and every voice-over made with it.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice-samples', 'voice-samples', false, 4194304, array['audio/wav', 'application/json'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.account_storage_paths(uid uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
    select o.bucket_id, o.name
    from storage.objects o
    where o.bucket_id in ('chip-photos', 'hand-clips', 'reel-exports', 'voice-samples')
      and (
          o.owner_id = uid::text
          or (o.bucket_id in ('hand-clips', 'reel-exports', 'voice-samples') and o.name like uid::text || '/%')
          or o.name like 'kits/' || uid::text || '/%'
          or o.name like 'runouts/' || uid::text || '/%'
          or o.name like 'voice/' || uid::text || '/%'
          or split_part(o.name, '/', 1) in (select e.id::text from public.events e where e.user_id = uid)
      );
$$;

revoke execute on function public.account_storage_paths(uuid) from public, anon, authenticated;
grant execute on function public.account_storage_paths(uuid) to service_role;
