@AGENTS.md

# backend

The pipeline, the public API, and the internal tooling. See the repo root
`CLAUDE.md` for how the five projects fit together and which of the two Supabase
projects you are talking to.

Before touching counting or denominations, read **`docs/pipeline.md`** — it
records the current measured accuracy, why each tuned constant holds its value,
and which hypotheses have already been tested and killed. Several plausible
theories about the failure modes are wrong, and re-deriving that is expensive.

- `docs/pipeline.md` — the CV pipeline: architecture, constants, measured state
- `docs/eval.md` — the eval harness: labelling, sweeps, reading the numbers
- `docs/api-portal.md` — public API, key auth, metering, quotas

Never change a tuned constant without an eval run. `npm run eval` scores the
labelled set; `npm run eval:sweep` sweeps the segmentation threshold.
