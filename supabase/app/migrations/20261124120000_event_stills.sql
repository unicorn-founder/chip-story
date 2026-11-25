-- Event stills: the images made from a tournament in the web studio.
--
-- A tournament's "Post from today" card (apps/web, the tournament page) lists
-- what to post from it: hand reels not exported yet, the Stack story poster,
-- and a Stack update for the newest stack. Reels know they were exported
-- (reel_drafts.exported_at); the two stills are drawn in the browser and
-- saved to the device, so nothing recorded them. This table does, so their
-- rows can tick once made, Home's "Last 7 days" can count them as posts, and
-- the Reels library can list them beside the reels.
--
-- Each row names the newest stack at the moment it was made. The card counts a
-- still as made only while that is still the newest stack: log a new one and
-- the Stack story and a new Stack update come back as things to post.
-- Deleting that stack keeps the row (and its image in the library) but forgets
-- the stack. Deleting the event or the account deletes the rows.
--
-- stills: a PRIVATE bucket for the images themselves, under
-- `{user_id}/{event_id}/{still_id}.png`, with a small JPEG beside each for the
-- library's grid (`{still_id}.thumb.jpg`). The browser uploads both right
-- after the image is saved; `path` names the PNG, and stays null when the
-- upload failed (the row still ticks). Users read, add and delete only their
-- own folder, like reel-exports. Neither app deletes events yet; when one
-- does, it must remove the event's stills first, or they wait for the
-- account's deletion.
--
-- account_storage_paths now lists stills too, so deleting an account deletes
-- every image (the delete-account function removes whatever it lists).

create table if not exists public.event_stills (
    id uuid primary key default gen_random_uuid(),
    event_id uuid not null references public.events (id) on delete cascade,
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind text not null check (kind in ('stack_story', 'stack_update')),
    snapshot_id uuid references public.stack_snapshots (id) on delete set null,
    path text,
    created_at timestamptz not null default now()
);

create index if not exists event_stills_event_id_idx on public.event_stills (event_id, created_at);
create index if not exists event_stills_user_id_idx on public.event_stills (user_id, created_at desc);

alter table public.event_stills enable row level security;

drop policy if exists "Users see their own stills" on public.event_stills;
create policy "Users see their own stills"
    on public.event_stills for select
    using (auth.uid() = user_id);

drop policy if exists "Users add stills to their own events" on public.event_stills;
create policy "Users add stills to their own events"
    on public.event_stills for insert
    with check (
        auth.uid() = user_id
        and exists (select 1 from public.events e where e.id = event_id and e.user_id = auth.uid())
        and (path is null or path = auth.uid()::text || '/' || event_id::text || '/' || id::text || '.png')
    );

drop policy if exists "Users delete their own stills" on public.event_stills;
create policy "Users delete their own stills"
    on public.event_stills for delete
    using (auth.uid() = user_id);

-- ── The images ────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stills', 'stills', false, 10485760, array['image/png', 'image/jpeg'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users upload stills into their own folder" on storage.objects;
create policy "Users upload stills into their own folder"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'stills' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users see their own stills" on storage.objects;
create policy "Users see their own stills"
    on storage.objects for select to authenticated
    using (bucket_id = 'stills' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete their own stills" on storage.objects;
create policy "Users delete their own stills"
    on storage.objects for delete to authenticated
    using (bucket_id = 'stills' and (storage.foldername(name))[1] = auth.uid()::text);

-- ── Account deletion ──────────────────────────────────────────────────
-- As in 20261123120000_voice.sql, plus the stills bucket.

create or replace function public.account_storage_paths(uid uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
    select o.bucket_id, o.name
    from storage.objects o
    where o.bucket_id in ('chip-photos', 'hand-clips', 'reel-exports', 'voice-samples', 'stills')
      and (
          o.owner_id = uid::text
          or (o.bucket_id in ('hand-clips', 'reel-exports', 'voice-samples', 'stills') and o.name like uid::text || '/%')
          or o.name like 'kits/' || uid::text || '/%'
          or o.name like 'runouts/' || uid::text || '/%'
          or o.name like 'voice/' || uid::text || '/%'
          or split_part(o.name, '/', 1) in (select e.id::text from public.events e where e.user_id = uid)
      );
$$;

revoke execute on function public.account_storage_paths(uuid) from public, anon, authenticated;
grant execute on function public.account_storage_paths(uuid) to service_role;
