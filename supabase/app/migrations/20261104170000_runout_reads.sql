-- Hand reel reads that outlive the phone's connection.
--
-- /api/runout/read streams its progress to the app, but iOS suspends an app a
-- few seconds after it goes to the background, which drops that stream while
-- the read carries on on the server. The route now stores each read's outcome
-- here, keyed by the app's draft id, and the app picks it up when it comes back
-- (lib/hand/read.ts, resumeReads).
--
-- Written by the backend with the service role; a signed-in user can only read
-- their own rows. Rows are small (cards, timings, equity) and only useful for a
-- few minutes; nothing deletes them yet.

create table if not exists public.runout_reads (
    job_id uuid primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    result jsonb,
    error text,
    created_at timestamptz not null default now()
);

create index if not exists runout_reads_user_id_idx on public.runout_reads (user_id);

alter table public.runout_reads enable row level security;

drop policy if exists "Users read their own runout reads" on public.runout_reads;
create policy "Users read their own runout reads"
    on public.runout_reads for select
    using (auth.uid() = user_id);
