-- Deleted reels and styles go for good after 30 days.
--
-- Since 20261117120000_sync.sql a deleted reel_drafts or reel_styles row stays
-- as a tombstone (deleted_at set), so a phone that was offline learns of the
-- delete on its next sync (apps/mobile lib/sync/reels.ts, lib/sync/brand.ts)
-- and drops its own copy. Thirty days is long enough for that; a phone that
-- hasn't synced for longer compares its drafts with the live rows instead.
--
-- A nightly pg_cron job deletes the rows. Files aren't touched: whoever deletes
-- a reel removes its export from reel-exports then (the web's deleteReels, the
-- phone's push of the delete), and clips stay in hand-clips until the account
-- goes, as agreed.

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid) from cron.job where jobname = 'purge-sync-tombstones';

select cron.schedule(
    'purge-sync-tombstones',
    '17 3 * * *',
    $$
        delete from public.reel_drafts where deleted_at < now() - interval '30 days';
        delete from public.reel_styles where deleted_at < now() - interval '30 days';
    $$
);
