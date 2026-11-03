-- Follow-up to 20260807000000_api_portal: shrink the PostgREST attack surface.
--
-- Supabase's security linter flagged that the RLS helper functions were exposed
-- as REST endpoints (`/rest/v1/rpc/api_is_org_member`) simply by living in the
-- `public` schema. Neither leaks anything — each only reports the CALLER's own
-- membership — but they were never meant to be callable over HTTP.
--
-- They cannot simply have EXECUTE revoked: RLS policy expressions are evaluated
-- with the querying user's privileges, so revoking EXECUTE from `authenticated`
-- would break every policy that calls them. The fix is to move them to a schema
-- PostgREST does not expose, and grant EXECUTE there instead.
--
-- Note what is deliberately NOT moved: api_gate, api_refund_units and
-- api_gc_rate_windows stay in `public`. The Node gate reaches them through
-- PostgREST with the service-role key, and PostgREST cannot see a schema that
-- isn't in its exposed list — moving them would break the public API outright.
-- They are already restricted to `service_role` alone, which is the real
-- protection; the schema is not a security boundary here, the grants are.

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create or replace function private.api_is_org_member(p_org_id uuid)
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

create or replace function private.api_org_role(p_org_id uuid)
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

grant execute on function private.api_is_org_member(uuid) to authenticated, service_role;
grant execute on function private.api_org_role(uuid) to authenticated, service_role;

-- Repoint every policy at the private versions before dropping the public ones.

drop policy if exists api_orgs_select on public.api_organizations;
create policy api_orgs_select on public.api_organizations
    for select using (private.api_is_org_member(id));

drop policy if exists api_orgs_update on public.api_organizations;
create policy api_orgs_update on public.api_organizations
    for update using (private.api_org_role(id) in ('owner', 'admin'))
    with check (private.api_org_role(id) in ('owner', 'admin'));

drop policy if exists api_members_select on public.api_org_members;
create policy api_members_select on public.api_org_members
    for select using (private.api_is_org_member(org_id));

drop policy if exists api_keys_select on public.api_keys;
create policy api_keys_select on public.api_keys
    for select using (private.api_is_org_member(org_id));

drop policy if exists api_keys_insert on public.api_keys;
create policy api_keys_insert on public.api_keys
    for insert with check (private.api_org_role(org_id) in ('owner', 'admin'));

drop policy if exists api_keys_update on public.api_keys;
create policy api_keys_update on public.api_keys
    for update using (private.api_org_role(org_id) in ('owner', 'admin'))
    with check (private.api_org_role(org_id) in ('owner', 'admin'));

drop policy if exists api_usage_select on public.api_usage;
create policy api_usage_select on public.api_usage
    for select using (private.api_is_org_member(org_id));

drop policy if exists api_usage_counters_select on public.api_usage_counters;
create policy api_usage_counters_select on public.api_usage_counters
    for select using (private.api_is_org_member(org_id));

drop function if exists public.api_is_org_member(uuid);
drop function if exists public.api_org_role(uuid);

-- api_create_org stays in `public` — the portal calls it over REST as a
-- signed-in user — but it has no business being reachable by an anonymous
-- caller. It already raises when auth.uid() is null; this makes that a
-- permission error at the door instead.
--
-- It must be revoked from PUBLIC, not from `anon`. Postgres grants EXECUTE to
-- PUBLIC on every new function, and `anon` was inheriting it from there — it
-- held no grant of its own, so `revoke ... from anon` was a silent no-op.
revoke execute on function public.api_create_org(text, text) from public;
grant execute on function public.api_create_org(text, text) to authenticated;
