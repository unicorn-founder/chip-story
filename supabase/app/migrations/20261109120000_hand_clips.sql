-- The raw clips hand reels are made from, and whether we may feature them.
--
-- Until now a clip never left the phone: the read only uploads a mosaic of
-- sampled frames (chip-photos/runouts/). Now every clip is uploaded too, once
-- its read is under way (apps/mobile/lib/hand/clip-upload.ts), re-encoded on
-- the phone to 1080p HEVC. That lets us re-read a hand, see what a user filmed
-- when they write to support, and, where they allow it, use the clip in our
-- marketing.
--
-- hand-clips: a PRIVATE bucket, unlike chip-photos. A user may add files only
-- under their own `{user_id}/` folder and see only those; nobody but the
-- service role can replace or delete one. The team reaches clips through the
-- /review Clips tab, which signs short-lived URLs.
--
-- hand_clips: one row per clip, keyed by the app's draft id (the same id
-- runout_reads uses as job_id). `feature_ok` is the Ready-to-post sheet's
-- "Let Poker Creator feature this hand" switch: null until the user has been
-- shown it, then whatever they left it at, with when and the version of the
-- wording they saw. Only rows with feature_ok = true may be used in marketing.
-- Turning the account-level switch off in Profile sets every row to false.
--
-- Rows and files go with the account: the row by cascade, the files through
-- the delete-account edge function.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hand-clips', 'hand-clips', false, 262144000, array['video/mp4'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users upload hand clips into their own folder" on storage.objects;
create policy "Users upload hand clips into their own folder"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'hand-clips' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users see their own hand clips" on storage.objects;
create policy "Users see their own hand clips"
    on storage.objects for select to authenticated
    using (bucket_id = 'hand-clips' and (storage.foldername(name))[1] = auth.uid()::text);

create table if not exists public.hand_clips (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    draft_id uuid not null,
    path text not null,
    status text not null default 'pending' check (status in ('pending', 'uploaded')),
    bytes bigint,
    duration_s real,
    filmed_at timestamptz,
    feature_ok boolean,
    feature_ok_at timestamptz,
    feature_terms text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, draft_id),
    check (path = user_id::text || '/' || draft_id::text || '.mp4')
);

create index if not exists hand_clips_featured_idx on public.hand_clips (feature_ok_at desc) where feature_ok and status = 'uploaded';

alter table public.hand_clips enable row level security;

drop policy if exists "Users read their own hand clips" on public.hand_clips;
create policy "Users read their own hand clips"
    on public.hand_clips for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users add their own hand clips" on public.hand_clips;
create policy "Users add their own hand clips"
    on public.hand_clips for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users update their own hand clips" on public.hand_clips;
create policy "Users update their own hand clips"
    on public.hand_clips for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);
