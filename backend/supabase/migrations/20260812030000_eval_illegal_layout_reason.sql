-- Promote "illegal stack layout" from a free-text note to a first-class reason.
--
-- It was the single largest exclusion category — 31 of 73 — hiding under
-- `other` with the note "Illegal stack layout". That matters beyond tidiness:
-- those photos are not junk. The public API is SUPPOSED to reject them
-- (runChipCount with framingCheck:'strict' throws FramingError when the shot
-- is not a single row of side-by-side stacks), so they are the natural test set
-- for a product behaviour that currently has no coverage at all.
--
-- Naming them lets the framing check be evaluated against them as expected
-- rejections, rather than treating them as images that simply left the eval.

alter table public.eval_cases
    drop constraint if exists eval_cases_ignore_reason_check;

alter table public.eval_cases
    add constraint eval_cases_ignore_reason_check check (
        ignore_reason is null
        or ignore_reason in ('not_chip_photo', 'unreadable', 'duplicate', 'illegal_layout', 'other')
    );

-- Carry over the rows that already said exactly this in prose.
update public.eval_cases
   set ignore_reason = 'illegal_layout',
       ignore_note   = nullif(ignore_note, 'Illegal stack layout')
 where ignored_at is not null
   and ignore_reason = 'other'
   and lower(btrim(coalesce(ignore_note, ''))) in (
       'illegal stack layout',
       'illegal layout',
       'illegal stack layouts'
   );

comment on column public.eval_cases.ignore_reason is
    'Why, from a fixed list. Deliberately offers no "too hard" option: a difficult but valid photo is signal, not noise, and must stay in the set. illegal_layout is excluded from the COUNTING eval but is the expected-rejection set for the framing eval.';
