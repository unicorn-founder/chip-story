-- Let a case exist before its ground truth does.
--
-- The original flow was label-then-run, which front-loads the expensive human
-- step onto photos whose difficulty nobody has measured yet. Run-then-label is
-- the better order: one sweep over every image, then walk the results and
-- correct what the pipeline got wrong, with its own answer on screen as the
-- starting point. Scoring is deferred until a case has a label, and because
-- eval_results.raw keeps the whole pipeline response, labelling afterwards
-- costs a re-score rather than another sweep.
--
-- `labeled_at` is the flag that matters: NULL means "ran, not yet judged", and
-- such a result is deliberately left unscored rather than counted as a pass —
-- an empty expectation would otherwise match everything and report 100%.

alter table public.eval_cases
    add column if not exists labeled_at         timestamptz,
    add column if not exists source_snapshot_id uuid;

-- Everything that exists today was created through the label-first flow, so it
-- is by definition already labelled.
update public.eval_cases
   set labeled_at = coalesce(labeled_at, created_at)
 where expected_stacks is not null
    or jsonb_array_length(coalesce(expected_denoms, '[]'::jsonb)) > 0;

create index if not exists eval_cases_labeled_idx on public.eval_cases (labeled_at);

-- One case per imported snapshot, so re-running an import tops up rather than
-- duplicating. Deliberately NOT a partial index: Postgres already treats NULLs
-- as distinct here, so hand-created cases (which have no snapshot) coexist
-- freely — and a partial index cannot be inferred by ON CONFLICT, which is what
-- the importer's upsert relies on.
create unique index if not exists eval_cases_snapshot_uniq
    on public.eval_cases (source_snapshot_id);

comment on column public.eval_cases.labeled_at is
    'When ground truth was recorded. NULL = imported and possibly run, but not yet judged; its results are stored unscored and excluded from every rate.';
comment on column public.eval_cases.source_snapshot_id is
    'The stack_snapshots row this case was imported from. Unique, so imports are idempotent.';
