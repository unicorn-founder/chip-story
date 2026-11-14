-- New accounts no longer get free lifetime Pro.
--
-- 20261104150000_grant_launch_pro_on_signup gave every new account a lifetime
-- RevenueCat promotional entitlement while the App Store subscriptions waited
-- for approval and the paywall had no plans to show. Pro is now sold on the
-- phone ($14.99 a month, $99.99 a year, 7-day trial on both), and the grant
-- also reached accounts App Review signs up with, so they never saw the
-- paywall. New accounts now start on Free and meet it.
--
-- Accounts that already had the grant keep it. The grant-launch-pro edge
-- function stays deployed but nothing calls it any more.

drop trigger if exists grant_launch_pro_on_signup on auth.users;
drop function if exists public.grant_launch_pro_on_signup();
