-- The web app's own storage: hand reels, the creator profile, and exports.
--
-- On the phone a hand reel lives only on the device (apps/mobile/lib/hand/
-- store.ts: JSON files in the app's documents), and so does the creator profile
-- (AsyncStorage, lib/hand/creator.ts). The web app (apps/web) has no device to
-- keep them on, and a reel started on one computer has to open on another, so
-- here they are rows. The phone does not read these yet.
--
-- reel_drafts: one row per hand reel made on the web. `id` doubles as the read's
-- job id (runout_reads.job_id) and the clip's name in hand-clips
-- (`{user_id}/{id}.mp4`), the same convention the phone uses. `read` keeps the
-- runout read as the backend returned it; `doc` is the reel itself (layers,
-- hook, timing; apps/web/src/lib/reel/types.ts); `captions` and `posts` are
-- per platform.
--
-- creator_profiles: one row per user, what the phone keeps in AsyncStorage
-- plus the web's preferences (reel language, currency, notifications).
--
-- reel-exports: a PRIVATE bucket for rendered reels, under `{user_id}/`, read
-- through short-lived signed URLs (Download, Copy share link).
--
-- hand-clips gains QuickTime and WebM: a browser uploads the file as filmed and
-- cannot re-encode it the way the phone does.
--
-- Rows go with the account by cascade. account_storage_paths (20261109121000)
-- does not list reel-exports yet; extend it before the web app ships so
-- delete-account removes exported reels too.

create table if not exists public.reel_drafts (
    id              uuid primary key default gen_random_uuid(),
    user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
    title           text not null default 'Untitled hand',
    status          text not null default 'uploading'
                    check (status in ('uploading', 'reading', 'needs_check', 'ready', 'failed')),
    event_id        uuid references public.events (id) on delete set null,
    clip_path       text,
    clip_duration_s numeric,
    clip_width      integer,
    clip_height     integer,
    read            jsonb,
    read_error      text,
    doc             jsonb not null default '{}'::jsonb,
    captions        jsonb not null default '{}'::jsonb,
    export_path     text,
    exported_at     timestamptz,
    posts           jsonb not null default '{}'::jsonb,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

create index if not exists reel_drafts_user_updated on public.reel_drafts (user_id, updated_at desc);

alter table public.reel_drafts enable row level security;

drop policy if exists "Users read their own reels" on public.reel_drafts;
create policy "Users read their own reels" on public.reel_drafts
    for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users add their own reels" on public.reel_drafts;
create policy "Users add their own reels" on public.reel_drafts
    for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users change their own reels" on public.reel_drafts;
create policy "Users change their own reels" on public.reel_drafts
    for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users delete their own reels" on public.reel_drafts;
create policy "Users delete their own reels" on public.reel_drafts
    for delete to authenticated using (auth.uid() = user_id);

create table if not exists public.creator_profiles (
    user_id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
    handle          text,
    avatar_url      text,
    platforms       text,
    cta             text,
    primary_color   text,
    secondary_color text,
    end_card        text not null default 'neon'
                    check (end_card in ('spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon')),
    end_card_on     boolean not null default true,
    badge_on        boolean not null default true,
    kit_id          uuid references public.reel_kits (id) on delete set null,
    density         real not null default 0.5 check (density between 0 and 1),
    sounds          real not null default 0.5 check (sounds between 0 and 1),
    reel_lang       text not null default 'en',
    currency        text not null default 'USD',
    notify          jsonb not null default '{}'::jsonb,
    updated_at      timestamptz not null default now()
);

alter table public.creator_profiles enable row level security;

drop policy if exists "Users read their own profile" on public.creator_profiles;
create policy "Users read their own profile" on public.creator_profiles
    for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users create their own profile" on public.creator_profiles;
create policy "Users create their own profile" on public.creator_profiles
    for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users change their own profile" on public.creator_profiles;
create policy "Users change their own profile" on public.creator_profiles
    for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- A browser uploads the clip as filmed.
update storage.buckets
    set allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm']
    where id = 'hand-clips';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reel-exports', 'reel-exports', false, 262144000, array['video/mp4', 'video/webm'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users upload reel exports into their own folder" on storage.objects;
create policy "Users upload reel exports into their own folder"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'reel-exports' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users see their own reel exports" on storage.objects;
create policy "Users see their own reel exports"
    on storage.objects for select to authenticated
    using (bucket_id = 'reel-exports' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users replace their own reel exports" on storage.objects;
create policy "Users replace their own reel exports"
    on storage.objects for update to authenticated
    using (bucket_id = 'reel-exports' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete their own reel exports" on storage.objects;
create policy "Users delete their own reel exports"
    on storage.objects for delete to authenticated
    using (bucket_id = 'reel-exports' and (storage.foldername(name))[1] = auth.uid()::text);
