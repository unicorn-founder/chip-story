-- Sync between the phone and the web studio: the same account sees the same
-- brand kit, saved styles and hand reels on both, and an edit on one shows up
-- on the other. Supabase is the source of truth; the phone keeps its local
-- files as a working copy and an outbox (design: the sync report, 2026-11-17).
--
-- 1. updated_at is set by the database, never by the client: the phone and a
--    browser disagree about the time, and last-write-wins compares it.
--
-- 2. creator_profiles gets that trigger. The phone now reads and writes this
--    row too (apps/mobile/lib/hand/creator.ts), instead of AsyncStorage only.
--
-- 3. reel_styles: the styles a creator saved ("mine:…" ids, lib/reel/style.ts
--    ReelStyle on both apps), until now in AsyncStorage on the phone and
--    localStorage on the web. Deleting one sets deleted_at, so a phone that was
--    offline learns of it; the row itself stays.
--
-- 4. reel_drafts, ready for the phone's reels (sync step 3):
--      doc_format  whose model `doc` is in: 'web-1' (apps/web lib/reel/types.ts
--                  ReelDoc) or 'mobile-1' (apps/mobile lib/hand/store.ts
--                  HandDraft without its device-only fields). The app that
--                  saved last writes its own; each reads both.
--      revision    bumped on every update. A save sends the revision it read
--                  (`where revision = $seen`); no row back means the other
--                  device saved in between.
--      updated_by  'web' or 'ios'/'android', for the conflict copy's name.
--      deleted_at  a tombstone, like reel_styles. Nothing sets it yet.
--
-- 5. account_storage_paths lists reel-exports, so deleting an account removes
--    the exported reels too (20261110120000_web_studio.sql left this open).
--    Clips in hand-clips still stay when a reel is deleted; only deleting the
--    account removes them.

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

-- ── creator_profiles ──────────────────────────────────────────────────

drop trigger if exists creator_profiles_touch on public.creator_profiles;
create trigger creator_profiles_touch
    before insert or update on public.creator_profiles
    for each row execute function public.touch_updated_at();

-- ── reel_styles ───────────────────────────────────────────────────────

create table if not exists public.reel_styles (
    user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
    id          text not null check (id like 'mine:%' and length(id) <= 64),
    style       jsonb not null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    primary key (user_id, id)
);

create index if not exists reel_styles_user_updated on public.reel_styles (user_id, updated_at);

alter table public.reel_styles enable row level security;

drop policy if exists "Users read their own styles" on public.reel_styles;
create policy "Users read their own styles" on public.reel_styles
    for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users add their own styles" on public.reel_styles;
create policy "Users add their own styles" on public.reel_styles
    for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users change their own styles" on public.reel_styles;
create policy "Users change their own styles" on public.reel_styles
    for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users delete their own styles" on public.reel_styles;
create policy "Users delete their own styles" on public.reel_styles
    for delete to authenticated using (auth.uid() = user_id);

drop trigger if exists reel_styles_touch on public.reel_styles;
create trigger reel_styles_touch
    before insert or update on public.reel_styles
    for each row execute function public.touch_updated_at();

-- ── reel_drafts ───────────────────────────────────────────────────────

alter table public.reel_drafts
    add column if not exists doc_format text not null default 'web-1' check (doc_format in ('web-1', 'mobile-1')),
    add column if not exists revision   integer not null default 0,
    add column if not exists updated_by text check (updated_by is null or updated_by in ('web', 'ios', 'android')),
    add column if not exists deleted_at timestamptz;

create index if not exists reel_drafts_user_sync on public.reel_drafts (user_id, updated_at);

create or replace function public.reel_drafts_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at := now();
    if tg_op = 'UPDATE' then
        new.revision := old.revision + 1;
    end if;
    return new;
end;
$$;

drop trigger if exists reel_drafts_touch on public.reel_drafts;
create trigger reel_drafts_touch
    before insert or update on public.reel_drafts
    for each row execute function public.reel_drafts_touch();

-- ── Account deletion ──────────────────────────────────────────────────

create or replace function public.account_storage_paths(uid uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
    select o.bucket_id, o.name
    from storage.objects o
    where o.bucket_id in ('chip-photos', 'hand-clips', 'reel-exports')
      and (
          o.owner_id = uid::text
          or (o.bucket_id in ('hand-clips', 'reel-exports') and o.name like uid::text || '/%')
          or o.name like 'kits/' || uid::text || '/%'
          or o.name like 'runouts/' || uid::text || '/%'
          or split_part(o.name, '/', 1) in (select e.id::text from public.events e where e.user_id = uid)
      );
$$;

revoke execute on function public.account_storage_paths(uuid) from public, anon, authenticated;
grant execute on function public.account_storage_paths(uuid) to service_role;
