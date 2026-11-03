-- API Portal: organizations, members, API keys, metering and rate limiting.
--
-- Design notes
--   * Everything here is namespaced `api_*` so it sits clearly apart from the
--     consumer-app tables (events / event_chips / stack_snapshots).
--   * Keys are never stored in plaintext. Node generates the secret, hashes it
--     with SHA-256, and only the hash reaches Postgres. `prefix` and `last_four`
--     exist purely so the portal can render a recognisable stub.
--   * `api_gate()` is the single atomic entry point for the public API: it
--     authenticates the key, applies the per-minute rate limit and the monthly
--     quota, and stamps last_used_at — one round trip, no read-then-write races.
--   * Quota is RESERVED at the gate and refunded via `api_refund_units()` when
--     the request fails for a reason that isn't the caller's fault (5xx).

-- ---------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------

create table if not exists public.api_organizations (
    id                    uuid primary key default gen_random_uuid(),
    name                  text        not null check (length(btrim(name)) between 1 and 120),
    slug                  text        not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$'),
    plan                  text        not null default 'free' check (plan in ('free', 'pro', 'scale')),
    monthly_quota         integer     not null default 250 check (monthly_quota >= 0),
    rate_limit_per_minute integer     not null default 10 check (rate_limit_per_minute > 0),
    suspended_at          timestamptz,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now()
);

comment on table public.api_organizations is
    'A business account in the API portal. Quota and rate limit live here, not on the key, so every key an org issues shares one budget.';

-- ---------------------------------------------------------------------------
-- Membership
-- ---------------------------------------------------------------------------

create table if not exists public.api_org_members (
    org_id     uuid        not null references public.api_organizations (id) on delete cascade,
    user_id    uuid        not null references auth.users (id) on delete cascade,
    role       text        not null default 'member' check (role in ('owner', 'admin', 'member')),
    created_at timestamptz not null default now(),
    primary key (org_id, user_id)
);

create index if not exists api_org_members_user_idx on public.api_org_members (user_id);

-- ---------------------------------------------------------------------------
-- API keys
-- ---------------------------------------------------------------------------

create table if not exists public.api_keys (
    id           uuid        primary key default gen_random_uuid(),
    org_id       uuid        not null references public.api_organizations (id) on delete cascade,
    name         text        not null check (length(btrim(name)) between 1 and 80),
    -- SHA-256 of the full secret, lowercase hex. The secret itself is shown to
    -- the user exactly once, at creation, and is not recoverable afterwards.
    key_hash     text        not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
    prefix       text        not null,   -- e.g. 'cs_live_' — display only
    last_four    text        not null,   -- display only
    environment  text        not null default 'live' check (environment in ('live', 'test')),
    created_by   uuid        references auth.users (id) on delete set null,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz,
    expires_at   timestamptz,
    revoked_at   timestamptz
);

create index if not exists api_keys_org_idx on public.api_keys (org_id, created_at desc);

comment on column public.api_keys.key_hash is
    'SHA-256 of the plaintext key. Lookups hash the presented key and match on this column, so a database leak does not yield usable credentials.';

-- ---------------------------------------------------------------------------
-- Usage log — one row per public API request
-- ---------------------------------------------------------------------------

create table if not exists public.api_usage (
    id          bigint      generated always as identity primary key,
    org_id      uuid        not null references public.api_organizations (id) on delete cascade,
    api_key_id  uuid        references public.api_keys (id) on delete set null,
    endpoint    text        not null,
    method      text        not null,
    status_code integer     not null,
    duration_ms integer,
    units       integer     not null default 1,
    error_code  text,
    created_at  timestamptz not null default now()
);

create index if not exists api_usage_org_time_idx on public.api_usage (org_id, created_at desc);
create index if not exists api_usage_key_time_idx on public.api_usage (api_key_id, created_at desc);

comment on column public.api_usage.units is
    'Billable units consumed. Currently one per image analysed; kept separate from row count so pricing can change without rewriting history.';

-- ---------------------------------------------------------------------------
-- Counters — quota (per org per month) and rate limit (per key per minute)
-- ---------------------------------------------------------------------------

create table if not exists public.api_usage_counters (
    org_id uuid    not null references public.api_organizations (id) on delete cascade,
    period date    not null,               -- first day of the UTC month
    used   integer not null default 0,
    primary key (org_id, period)
);

create table if not exists public.api_rate_windows (
    api_key_id   uuid        not null references public.api_keys (id) on delete cascade,
    window_start timestamptz not null,     -- truncated to the minute
    hits         integer     not null default 0,
    primary key (api_key_id, window_start)
);

create index if not exists api_rate_windows_gc_idx on public.api_rate_windows (window_start);

comment on table public.api_rate_windows is
    'Fixed-window rate limiter. Rows older than a few minutes are dead weight — see api_gc_rate_windows(), which the gate calls opportunistically.';

-- ---------------------------------------------------------------------------
-- Helper: membership check, SECURITY DEFINER to keep RLS policies non-recursive
-- ---------------------------------------------------------------------------

create or replace function public.api_is_org_member(p_org_id uuid)
    returns boolean
    language sql
    stable
    security definer
    set search_path = public, pg_temp
as
$$
select exists (select 1
               from public.api_org_members m
               where m.org_id = p_org_id
                 and m.user_id = auth.uid());
$$;

create or replace function public.api_org_role(p_org_id uuid)
    returns text
    language sql
    stable
    security definer
    set search_path = public, pg_temp
as
$$
select m.role
from public.api_org_members m
where m.org_id = p_org_id
  and m.user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- RLS. The portal reads through the *user's* JWT, not the service-role key, so
-- a bug in a portal query cannot spill another org's keys or usage.
-- ---------------------------------------------------------------------------

alter table public.api_organizations  enable row level security;
alter table public.api_org_members    enable row level security;
alter table public.api_keys           enable row level security;
alter table public.api_usage          enable row level security;
alter table public.api_usage_counters enable row level security;
alter table public.api_rate_windows   enable row level security;

drop policy if exists api_orgs_select on public.api_organizations;
create policy api_orgs_select on public.api_organizations
    for select using (public.api_is_org_member(id));

drop policy if exists api_orgs_update on public.api_organizations;
create policy api_orgs_update on public.api_organizations
    for update using (public.api_org_role(id) in ('owner', 'admin'))
    with check (public.api_org_role(id) in ('owner', 'admin'));

drop policy if exists api_members_select on public.api_org_members;
create policy api_members_select on public.api_org_members
    for select using (public.api_is_org_member(org_id));

drop policy if exists api_keys_select on public.api_keys;
create policy api_keys_select on public.api_keys
    for select using (public.api_is_org_member(org_id));

-- Inserting a key through the portal is done server-side (the plaintext secret
-- never round-trips through the browser), but the policy is scoped anyway so
-- that a leaked anon session cannot mint keys for an org it doesn't belong to.
drop policy if exists api_keys_insert on public.api_keys;
create policy api_keys_insert on public.api_keys
    for insert with check (public.api_org_role(org_id) in ('owner', 'admin'));

drop policy if exists api_keys_update on public.api_keys;
create policy api_keys_update on public.api_keys
    for update using (public.api_org_role(org_id) in ('owner', 'admin'))
    with check (public.api_org_role(org_id) in ('owner', 'admin'));

drop policy if exists api_usage_select on public.api_usage;
create policy api_usage_select on public.api_usage
    for select using (public.api_is_org_member(org_id));

drop policy if exists api_usage_counters_select on public.api_usage_counters;
create policy api_usage_counters_select on public.api_usage_counters
    for select using (public.api_is_org_member(org_id));

-- No policies on api_rate_windows: it is service-role-only plumbing. RLS is on
-- with zero policies, which denies every non-service-role read.

-- ---------------------------------------------------------------------------
-- Rate-window garbage collection
-- ---------------------------------------------------------------------------

create or replace function public.api_gc_rate_windows()
    returns void
    language sql
    security definer
    set search_path = public, pg_temp
as
$$
delete from public.api_rate_windows where window_start < now() - interval '10 minutes';
$$;

-- ---------------------------------------------------------------------------
-- api_gate — authenticate + rate limit + reserve quota, atomically.
--
-- Returns jsonb. On success: allowed=true plus org/key identity and the
-- headroom figures the route echoes back as X-RateLimit-* / X-Quota-* headers.
-- On failure: allowed=false and a machine-readable `reason`.
-- ---------------------------------------------------------------------------

create or replace function public.api_gate(p_key_hash text, p_units integer default 1)
    returns jsonb
    language plpgsql
    security definer
    set search_path = public, pg_temp
as
$$
declare
    v_key        record;
    v_org        record;
    v_window     timestamptz := date_trunc('minute', now());
    v_rate_hits  integer;
    v_period     date        := date_trunc('month', now() at time zone 'utc')::date;
    v_used       integer;
begin
    if p_units is null or p_units < 1 then
        p_units := 1;
    end if;

    select k.id, k.org_id, k.revoked_at, k.expires_at, k.environment
      into v_key
      from public.api_keys k
     where k.key_hash = p_key_hash;

    if not found then
        return jsonb_build_object('allowed', false, 'reason', 'invalid_key');
    end if;

    if v_key.revoked_at is not null then
        return jsonb_build_object('allowed', false, 'reason', 'revoked_key');
    end if;

    if v_key.expires_at is not null and v_key.expires_at <= now() then
        return jsonb_build_object('allowed', false, 'reason', 'expired_key');
    end if;

    select o.id, o.plan, o.monthly_quota, o.rate_limit_per_minute, o.suspended_at
      into v_org
      from public.api_organizations o
     where o.id = v_key.org_id;

    if v_org.suspended_at is not null then
        return jsonb_build_object('allowed', false, 'reason', 'org_suspended');
    end if;

    -- Fixed-window rate limit. The upsert is the increment, so concurrent
    -- requests serialise on the row rather than racing a read-then-write.
    insert into public.api_rate_windows (api_key_id, window_start, hits)
    values (v_key.id, v_window, 1)
    on conflict (api_key_id, window_start)
        do update set hits = public.api_rate_windows.hits + 1
    returning hits into v_rate_hits;

    if v_rate_hits > v_org.rate_limit_per_minute then
        return jsonb_build_object(
            'allowed', false,
            'reason', 'rate_limited',
            'rate_limit', v_org.rate_limit_per_minute,
            'retry_after', greatest(1, ceil(extract(epoch from (v_window + interval '1 minute' - now())))::int)
        );
    end if;

    -- Reserve the quota. Over-reservation is rolled back immediately below, so
    -- a rejected request never permanently consumes budget.
    insert into public.api_usage_counters (org_id, period, used)
    values (v_key.org_id, v_period, p_units)
    on conflict (org_id, period)
        do update set used = public.api_usage_counters.used + p_units
    returning used into v_used;

    if v_used > v_org.monthly_quota then
        update public.api_usage_counters
           set used = used - p_units
         where org_id = v_key.org_id
           and period = v_period;

        return jsonb_build_object(
            'allowed', false,
            'reason', 'quota_exceeded',
            'quota_limit', v_org.monthly_quota,
            'quota_used', v_used - p_units
        );
    end if;

    update public.api_keys set last_used_at = now() where id = v_key.id;

    return jsonb_build_object(
        'allowed', true,
        'org_id', v_key.org_id,
        'api_key_id', v_key.id,
        'environment', v_key.environment,
        'plan', v_org.plan,
        'quota_limit', v_org.monthly_quota,
        'quota_used', v_used,
        'rate_limit', v_org.rate_limit_per_minute,
        'rate_used', v_rate_hits,
        'rate_reset', extract(epoch from (v_window + interval '1 minute'))::bigint
    );
end;
$$;

-- Give back reserved units when the request failed for a reason that is ours,
-- not the caller's (upstream model error, timeout, unhandled exception).
create or replace function public.api_refund_units(p_org_id uuid, p_units integer)
    returns void
    language sql
    security definer
    set search_path = public, pg_temp
as
$$
update public.api_usage_counters
   set used = greatest(0, used - greatest(0, p_units))
 where org_id = p_org_id
   and period = date_trunc('month', now() at time zone 'utc')::date;
$$;

-- ---------------------------------------------------------------------------
-- Bootstrap: create an org for a signing-up user and make them its owner.
-- SECURITY DEFINER because the caller is not yet a member of anything, so the
-- RLS policies above would otherwise block both inserts.
-- ---------------------------------------------------------------------------

create or replace function public.api_create_org(p_name text, p_slug text)
    returns uuid
    language plpgsql
    security definer
    set search_path = public, pg_temp
as
$$
declare
    v_org_id uuid;
    v_uid    uuid := auth.uid();
begin
    if v_uid is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;

    insert into public.api_organizations (name, slug)
    values (btrim(p_name), lower(btrim(p_slug)))
    returning id into v_org_id;

    insert into public.api_org_members (org_id, user_id, role)
    values (v_org_id, v_uid, 'owner');

    return v_org_id;
end;
$$;

revoke all on function public.api_gate(text, integer) from public, anon, authenticated;
revoke all on function public.api_refund_units(uuid, integer) from public, anon, authenticated;
revoke all on function public.api_gc_rate_windows() from public, anon, authenticated;
grant execute on function public.api_create_org(text, text) to authenticated;
