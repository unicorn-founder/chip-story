-- Style kits for hand reels, and what each user spends on AI.
--
-- reel_kits: a whole look for a reel, drawn from the user's description by
-- /api/kits (apps/backend/src/app/lib/kits): the style brief the pieces were
-- drawn from, and the pieces themselves — URLs of PNGs in chip-photos under
-- kits/{user_id}/{kit_id}/ with where the app draws cards and words on each.
-- The row fills in piece by piece while status is 'drawing'; the app reads it
-- for progress (lib/hand/kits.ts). Kits are private: a user reads only their
-- own; only the backend (service role) writes.
--
-- ai_usage: one row per new style, drawing (a redrawn piece, a sticker), Ask
-- message or hand reel read (/api/runout/read), recorded as it starts, with its
-- cost filled in after. The backend counts these against the monthly and daily
-- limits (app/lib/usage.ts); reel reads have no limit unless one is set.

create table if not exists public.reel_kits (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    name text not null default 'New style',
    prompt text not null,
    status text not null default 'drawing' check (status in ('drawing', 'ready', 'failed')),
    progress jsonb not null default '{"done": 0, "total": 10}'::jsonb,
    pieces jsonb not null default '{}'::jsonb,
    palette jsonb not null default '[]'::jsonb,
    brief jsonb,
    error text,
    cost_usd numeric(10, 4) not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists reel_kits_user_id_idx on public.reel_kits (user_id, created_at desc);

alter table public.reel_kits enable row level security;

drop policy if exists "Users read their own kits" on public.reel_kits;
create policy "Users read their own kits"
    on public.reel_kits for select
    using (auth.uid() = user_id);

create table if not exists public.ai_usage (
    id bigint generated always as identity primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    kind text not null check (kind in ('style', 'drawing', 'ask', 'reel')),
    cost_usd numeric(10, 4) not null default 0,
    created_at timestamptz not null default now()
);

create index if not exists ai_usage_user_kind_idx on public.ai_usage (user_id, kind, created_at);

alter table public.ai_usage enable row level security;

drop policy if exists "Users read their own AI usage" on public.ai_usage;
create policy "Users read their own AI usage"
    on public.ai_usage for select
    using (auth.uid() = user_id);
