-- Push tokens: where to tell a user their hand reel is read.
--
-- A read keeps running on the server after iOS suspends the app (see
-- 20261104170000_runout_reads.sql), but a suspended app can't post its own
-- notification. So the app registers its Expo push token here once the user
-- allows notifications, and /api/runout/read sends "Your hand reel is ready"
-- through Expo's push service to every token of the user who asked for the read.
--
-- One row per device token. A device that signs in as someone else moves to
-- that user: register_push_token() takes the token over, which a plain upsert
-- couldn't do under row-level security. Read by the backend with the service
-- role; users can only see and delete their own rows.

create table if not exists public.push_tokens (
    token text primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    platform text not null,
    updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

drop policy if exists "Users see their own push tokens" on public.push_tokens;
create policy "Users see their own push tokens"
    on public.push_tokens for select
    using (auth.uid() = user_id);

drop policy if exists "Users delete their own push tokens" on public.push_tokens;
create policy "Users delete their own push tokens"
    on public.push_tokens for delete
    using (auth.uid() = user_id);

-- Registers this device's token for the signed-in user, taking it over from
-- whoever had it before on this device.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        raise exception 'not signed in';
    end if;
    if p_token is null or length(p_token) < 10 or length(p_token) > 200 then
        raise exception 'invalid token';
    end if;
    insert into public.push_tokens (token, user_id, platform, updated_at)
    values (p_token, auth.uid(), coalesce(p_platform, 'unknown'), now())
    on conflict (token) do update
        set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end;
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
