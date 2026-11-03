-- Let an image be taken out of the eval, on the record.
--
-- Replaces the bare `archived_at` flag, which could hide an image without
-- saying why. Excluding images is the easiest way to quietly rig a benchmark —
-- not usually on purpose, but because "this one's unfair" is a tempting call to
-- make while staring at a failure. A reason is therefore mandatory, comes from
-- a fixed list, and the ignored count is reported next to the accuracy number
-- rather than silently shrinking the denominator.
--
-- Note what the list does NOT contain: any variant of "too hard" or "the model
-- did badly". Blurry, angled, glare-covered photos of real chips are the images
-- that carry the signal, and they stay. The permitted reasons are all forms of
-- "this is not a valid input" or "no human can establish ground truth here",
-- which are genuinely outside what the pipeline is being measured on.
--
-- `ignored_at` (not `archived_at`) to match stack_snapshots, which already uses
-- that name for the same idea.

alter table public.eval_cases
    add column if not exists ignored_at    timestamptz,
    add column if not exists ignore_reason text,
    add column if not exists ignore_note   text;

-- Carry over anything the old flag had hidden, marked as needing a real reason.
update public.eval_cases
   set ignored_at    = coalesce(ignored_at, archived_at),
       ignore_reason = coalesce(ignore_reason, case when archived_at is not null then 'other' end)
 where archived_at is not null;

alter table public.eval_cases
    drop column if exists archived_at;

alter table public.eval_cases
    drop constraint if exists eval_cases_ignore_reason_check;

alter table public.eval_cases
    add constraint eval_cases_ignore_reason_check check (
        ignore_reason is null
        or ignore_reason in ('not_chip_photo', 'unreadable', 'duplicate', 'other')
    );

-- An ignored row must say why; a reason without the flag is meaningless.
alter table public.eval_cases
    drop constraint if exists eval_cases_ignore_pairing_check;

alter table public.eval_cases
    add constraint eval_cases_ignore_pairing_check check (
        (ignored_at is null and ignore_reason is null)
        or (ignored_at is not null and ignore_reason is not null)
    );

create index if not exists eval_cases_ignored_idx on public.eval_cases (ignored_at);

comment on column public.eval_cases.ignored_at is
    'Set when an image is taken out of the eval. Ignored cases are excluded from new runs and from every metric, and their count is reported alongside those metrics so the exclusion stays visible.';
comment on column public.eval_cases.ignore_reason is
    'Why, from a fixed list. Deliberately offers no "too hard" option: a difficult but valid photo is signal, not noise, and must stay in the set.';
