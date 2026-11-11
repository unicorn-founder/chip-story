-- A deleted account's RevenueCat customer goes too.
--
-- RevenueCat keeps a customer (and the free launch grant) after the Supabase
-- account is gone, however it was deleted: the app's Delete account, the web's
-- Danger zone or the dashboard all end in removing the auth.users row. This
-- trigger hands that row's id to the forget-revenuecat-customer edge function,
-- which deletes the customer once it confirms the account no longer exists.
--
-- pg_net is asynchronous: the request is queued and sent after the delete
-- commits, so deleting an account never waits on RevenueCat. A failure to queue
-- it is swallowed, because it must never stop an account from being deleted.
-- Responses land in net._http_response for a day if one needs checking.

create extension if not exists pg_net;

create or replace function public.forget_revenuecat_customer_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://tjadjjtogvjmjmaltyqd.supabase.co/functions/v1/forget-revenuecat-customer',
    body := jsonb_build_object('user_id', old.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return old;
exception when others then
  raise warning 'forget_revenuecat_customer_on_delete: could not queue for %: %', old.id, sqlerrm;
  return old;
end;
$$;

revoke execute on function public.forget_revenuecat_customer_on_delete() from public, anon, authenticated;

drop trigger if exists forget_revenuecat_customer_on_delete on auth.users;
create trigger forget_revenuecat_customer_on_delete
  after delete on auth.users
  for each row execute function public.forget_revenuecat_customer_on_delete();
