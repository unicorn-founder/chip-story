-- Eval harness: a labelled image set, repeatable runs over it, and per-stack
-- scoring of the counting pipeline.
--
-- Design notes
--   * Namespaced `eval_*`, and deliberately SEPARATE from `chip_test_cases`
--     (which the /review tab owns). The review suite is a smoke test — one
--     PASS/FAIL per image, results held in browser state. This is a
--     measurement: ground truth is per STACK, every run is persisted with a
--     git sha, and the same case can be run many times to separate a real
--     regression from model non-determinism.
--   * `expected_stacks` is the source of truth when present, ordered
--     LEFT-TO-RIGHT by stack position in the photo. Aggregates
--     (`expected_denoms`, `expected_total_chips`, `expected_total_value`) are
--     stored alongside rather than derived on read, so denomination-level
--     labelling — where nobody attributed counts to individual stacks — is
--     representable with `expected_stacks` null.
--   * `label_source` records HOW a label was produced. Labels seeded from
--     pipeline output and then corrected inherit the pipeline's blind spots:
--     an error nobody noticed becomes ground truth. That is acceptable for a
--     regression set and NOT acceptable for the set you quote accuracy from,
--     so the distinction has to survive in the data.
--   * `split` keeps those two populations apart. 'regression' is mined from
--     known misses and is failure-biased by construction; 'representative' is
--     a random sample of real photos and is the only split whose pass rate
--     means anything in absolute terms; 'holdout' is not to be tuned against.

-- ---------------------------------------------------------------------------
-- Cases — one labelled image
-- ---------------------------------------------------------------------------

create table if not exists public.eval_cases (
    id                   uuid        primary key default gen_random_uuid(),
    event_id             uuid        not null,
    image_path           text        not null,
    image_url            text        not null,
    label                text,
    notes                text,

    -- Ground truth. Left-to-right: [{ "value": 5000|null, "count": 12 }, ...]
    expected_stacks      jsonb,
    -- Aggregate roll-up: [{ "value": 5000, "count": 12 }, ...]
    expected_denoms      jsonb       not null default '[]'::jsonb,
    expected_total_chips integer,
    expected_total_value bigint,

    label_source         text        not null default 'manual'
                             check (label_source in ('manual', 'ai_confirmed', 'ai_corrected')),
    split                text        not null default 'regression'
                             check (split in ('regression', 'representative', 'holdout')),
    -- Stratification: 'glare', 'short-stack', 'many-stacks', 'angled', ...
    tags                 text[]      not null default '{}',

    archived_at          timestamptz,
    created_at           timestamptz not null default now(),
    updated_at           timestamptz not null default now()
);

create index if not exists eval_cases_split_idx on public.eval_cases (split, created_at desc);
create index if not exists eval_cases_event_idx on public.eval_cases (event_id);
create index if not exists eval_cases_tags_idx  on public.eval_cases using gin (tags);

comment on column public.eval_cases.expected_stacks is
    'Ground truth per stack, ordered left-to-right by position in the photo. Null when the case was labelled at denomination level only — per-stack metrics are then skipped rather than guessed.';
comment on column public.eval_cases.label_source is
    'manual = counted from the photo independently. ai_corrected = seeded from pipeline output and edited. ai_confirmed = seeded and accepted unchanged, the weakest label: it can only ever agree with the model that produced it.';
comment on column public.eval_cases.split is
    'regression = mined from known misses, failure-biased, low pass rate is expected. representative = random sample, the only honest accuracy number. holdout = not tuned against.';

-- ---------------------------------------------------------------------------
-- Runs — one sweep of the suite
-- ---------------------------------------------------------------------------

create table if not exists public.eval_runs (
    id          uuid        primary key default gen_random_uuid(),
    label       text,
    git_sha     text,
    notes       text,
    -- Which cases were in scope, so a run stays interpretable after the case
    -- set changes underneath it.
    splits      text[]      not null default '{}',
    case_count  integer     not null default 0,
    repeats     integer     not null default 1 check (repeats > 0),
    source      text        not null default 'cli' check (source in ('cli', 'ui')),
    metrics     jsonb,
    started_at  timestamptz not null default now(),
    finished_at timestamptz
);

create index if not exists eval_runs_time_idx on public.eval_runs (started_at desc);

comment on column public.eval_runs.metrics is
    'Aggregate scores, computed at finish from the run''s eval_results rows. Denormalised so the trend view reads one table.';

-- ---------------------------------------------------------------------------
-- Results — one case, one repeat
-- ---------------------------------------------------------------------------

create table if not exists public.eval_results (
    id           uuid        primary key default gen_random_uuid(),
    run_id       uuid        not null references public.eval_runs (id) on delete cascade,
    case_id      uuid        not null references public.eval_cases (id) on delete cascade,
    repeat_index integer     not null default 0,
    ok           boolean     not null default true,
    error        text,
    duration_ms  integer,
    -- Full pipeline response including `debug`, so a result can be re-scored
    -- later under changed scoring rules without re-running inference.
    raw          jsonb,
    score        jsonb,
    created_at   timestamptz not null default now(),
    unique (run_id, case_id, repeat_index)
);

create index if not exists eval_results_run_idx  on public.eval_results (run_id);
create index if not exists eval_results_case_idx on public.eval_results (case_id, created_at desc);

comment on column public.eval_results.raw is
    'Verbatim /api/chips/count response. Kept whole because inference is the expensive part: changing how a metric is computed should not cost another sweep.';

-- ---------------------------------------------------------------------------
-- RLS — service-role only. Nothing here is user-facing.
-- ---------------------------------------------------------------------------

alter table public.eval_cases   enable row level security;
alter table public.eval_runs    enable row level security;
alter table public.eval_results enable row level security;
