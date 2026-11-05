-- Event moments: the photos and notes on an event's timeline.
--
-- Live and Event detail show one timeline per event: stack updates
-- (stack_snapshots), hand reels, and these — a photo of the table or a note to
-- self, added from the + sheet. Photos are uploaded to the chip-photos bucket
-- under <event_id>/moments/<id>.jpg, like scan photos; the row keeps the public
-- URL. A moment belongs to its event: deleting the event deletes its moments.
--
-- Users can only see and change their own moments, and only add them to their
-- own events.

create table if not exists public.event_moments (
    id uuid primary key default gen_random_uuid(),
    event_id uuid not null references public.events (id) on delete cascade,
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind text not null check (kind in ('photo', 'note')),
    photo_url text,
    body text,
    created_at timestamptz not null default now(),
    -- A photo needs its picture; a note needs its text. A photo's body is its caption.
    constraint event_moments_content check (
        (kind = 'photo' and photo_url is not null)
        or (kind = 'note' and length(btrim(coalesce(body, ''))) > 0)
    )
);

create index if not exists event_moments_event_id_idx on public.event_moments (event_id, created_at);

alter table public.event_moments enable row level security;

drop policy if exists "Users see their own moments" on public.event_moments;
create policy "Users see their own moments"
    on public.event_moments for select
    using (auth.uid() = user_id);

drop policy if exists "Users add moments to their own events" on public.event_moments;
create policy "Users add moments to their own events"
    on public.event_moments for insert
    with check (
        auth.uid() = user_id
        and exists (select 1 from public.events e where e.id = event_id and e.user_id = auth.uid())
    );

drop policy if exists "Users edit their own moments" on public.event_moments;
create policy "Users edit their own moments"
    on public.event_moments for update
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users delete their own moments" on public.event_moments;
create policy "Users delete their own moments"
    on public.event_moments for delete
    using (auth.uid() = user_id);
