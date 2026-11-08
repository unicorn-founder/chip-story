-- Lifetime Chips Story Pro for every new account, while the App Store
-- subscriptions are in review.
--
-- Until Apple approves the products the paywall cannot load any plans, so a new
-- user is stuck on "Could not load subscription plans". This trigger hands each
-- new auth.users row to the grant-launch-pro edge function, which creates the
-- RevenueCat customer and grants the entitlement. Existing users were granted by
-- hand on 2026-11-04.
--
-- pg_net is asynchronous: the request is queued and sent after the insert
-- commits, so signup never waits on RevenueCat. A failure to even queue it is
-- swallowed, because a missing grant must never block an account from being
-- created. Responses land in net._http_response for a day if one needs checking.
--
-- Remove once the products are approved:
--   drop trigger grant_launch_pro_on_signup on auth.users;
--   drop function public.grant_launch_pro_on_signup();

create extension if not exists pg_net;

create or replace function public.grant_launch_pro_on_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://tjadjjtogvjmjmaltyqd.supabase.co/functions/v1/grant-launch-pro',
    body := jsonb_build_object('user_id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
exception when others then
  raise warning 'grant_launch_pro_on_signup: could not queue grant for %: %', new.id, sqlerrm;
  return new;
end;
$$;

revoke execute on function public.grant_launch_pro_on_signup() from public, anon, authenticated;

drop trigger if exists grant_launch_pro_on_signup on auth.users;
create trigger grant_launch_pro_on_signup
  after insert on auth.users
  for each row execute function public.grant_launch_pro_on_signup();
