-- ai_usage gains the kind 'export': one row per MP4 render of a hand reel
-- (/api/reel/render), so the web studio's Free plan can allow one export per
-- account (apps/backend/src/app/lib/usage.ts). A failed render deletes its row.
-- Apply before deploying the backend that records exports: until then the
-- insert fails, and the render goes ahead uncounted (watermarked when free).

alter table public.ai_usage drop constraint if exists ai_usage_kind_check;
alter table public.ai_usage
    add constraint ai_usage_kind_check check (kind in ('style', 'drawing', 'ask', 'reel', 'export'));
