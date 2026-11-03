# Eval harness

Code paths here (`src/…`, `scripts/…`, `npm run …`) are relative to `apps/backend/`.

Measurement tooling for the counting pipeline. Lives at `/eval`, with its own
tables (`eval_*`), its own API namespace (`/api/eval/*`) and a CLI runner.

## Why this is not the /review test tab

`/review` → Tests is a smoke test. One PASS/FAIL per image against an aggregate
expectation, results held in React state until the tab closes. It answers "did
this image work". Useful, and unchanged.

This answers a different question: **how accurate is the pipeline, and which of
its three stages is losing the accuracy.** That needs four things the smoke test
does not have.

**Per-stack ground truth.** `chip_test_cases.expected` stores denomination
tallies for the whole image, so two stacks swapping values leaves the tally
identical and the case passes. Worse, total value is `count × value` summed over
stacks, so a count two chips high on a 1,000 stack cancels exactly against a
denomination read as 500 instead of 1,000. Both errors are invisible. Labelling
per stack also multiplies the sample size by however many stacks are in a photo —
usually 3–5.

**Stage attribution.** The pipeline fails in three independent ways: framing
(wrong number of stacks detected), counting (per-stack segmentation off), and
denomination (OCR or a colour fallback put the wrong value on a stack). They are
fixed in three different places. Every metric here is reported per stage, and
denomination accuracy is broken down by which tier resolved it — `ocr`,
`colorName`, `colorMatch` — because a tier-1 failure and a tier-3 failure are
not the same defect.

**Silent-error accounting.** The pipeline flags uncertain stacks `needsReview`.
A wrong-but-flagged result costs an operator a few seconds; a wrong-but-unflagged
one goes out as fact. The run reports `needsReview` as a detector of the
pipeline's own errors — recall (of the wrong stacks, how many were flagged) and
precision (of the flagged stacks, how many were wrong) — plus a count of cases
that were wrong with nothing flagged at all.

**Persistence and repeats.** Runs are stored with a git sha, so accuracy has a
trend line rather than a number that vanishes on reload. And because the OCR step
is non-deterministic, a case can be run N times in one sweep; the run reports how
many cases disagreed with themselves, which is the floor on how small a change
the suite can actually resolve.

## Setup

One migration: `supabase/app/migrations/20260812000000_eval_harness.sql`, applied to
the **Chip Story App** project (the one `SUPABASE_URL` points at — the eval
tables sit beside `events` / `event_chips`, not in the portal project).

Auth is a shared secret in the `x-eval-key` header, read from `EVAL_SECRET` and
falling back to `REVIEW_SECRET`, so it works before you set anything new.

Images go to the existing `chip-photos` bucket under an `eval/` prefix. They have
to live in Supabase Storage because `/api/chips/count` rejects any other host.

## The loop: run everything, then label

The three tabs are the three steps, in order.

### 1 · Run

**Images** → **Import from snapshots** pulls photos out of `stack_snapshots` as
cases with no ground truth. They arrive unlabelled on purpose — hand-counting
photos before knowing which ones are even hard is the expensive way round.

**Run** sweeps *every* case by default, labelled or not. Unlabelled results are
stored with their full pipeline output and **no score**. Use the CLI for
anything past ~40 images; the button holds the tab open for the whole sweep and
dies with it.

```bash
npm run eval          # every case, once
```

### 2 · Label

Two modes, and the choice between them is a real trade.

**From run** walks a run's results, unjudged first, then failures, then the rest.
Each image arrives with the pipeline's own answer already filled in — one row per
stack, left to right, with the chip face it read — so the work is correcting a
few numbers rather than counting from nothing. Saving rescores the run in place
against output already in storage, no inference, so the score at the top climbs
into focus as you work.

**Blind** shows the photo and nothing else. No run required, so freshly imported
images can be labelled before any inference is spent on them. Click the image to
enlarge it for counting. Slower — and the only way to produce a label that can
genuinely disagree with the pipeline.

| | From run | Blind |
| --- | --- | --- |
| Needs a run first | yes | no |
| Speed | fast | slow |
| Saves as | `ai_corrected`, or `ai_confirmed` if untouched | `manual` |
| Counts as independent | only if you edited it | always |

Both: `←` `→` to move, `Enter` to save and advance, and an **Ignore…** control
with the same reason list. Blind adds `+` to append a stack.

Use blind for the set you intend to quote accuracy from. Use from-run to triage
a sweep quickly, or to top up a regression set where a self-agreeing label is
acceptable.

### 3 · Score

The queue header carries the live figure; **Run** → click a run gives the full
breakdown. Both render the same component from the same metrics, so they cannot
disagree.

Why an unlabelled result is stored unscored rather than skipped: every check in
`scoreCase` is written to skip what it was not given, so an empty expectation
satisfies all of them and returns `pass: true`. Scoring an unjudged image would
report the pipeline as perfect on exactly the photos nobody has looked at. They
are excluded from every rate instead, and `labelCoverage` says how much of the
run the headline number actually covers.

### Ignoring an image

**Ignore…** in the label queue takes an image out of the eval. It is not the
same as skipping: `←` `→` move on without labelling and the image stays in the
queue, while ignoring removes it from every run and every figure.

A reason is mandatory, and comes from a fixed list:

| Reason | |
| --- | --- |
| `not_chip_photo` | Wrong subject entirely — nothing to count. |
| `unreadable` | You cannot count it either: occluded, too dark, cut off. No ground truth is possible. |
| `illegal_layout` | Not a single row of side-by-side stacks. Out of the counting eval, but it becomes an **expected rejection** for the framing gate — see below. |
| `duplicate` | The same photo is already in the set. |
| `other` | Requires a note. |

Note what is absent: there is no "too hard" and no "the model did badly". A
blurry, angled, glare-covered photo of real chips is exactly the signal this set
exists to capture. Excluding those is how an accuracy number quietly stops
meaning anything — not usually on purpose, but because "this one's unfair" is a
tempting call to make while staring at a failure. Every permitted reason is a
form of *this is not a valid input*, which is genuinely outside what the
pipeline is being measured on.

Ignoring is reversible and auditable. Ignored images stay at the end of the
label queue rather than vanishing, **Images → Ignored** lists them with their
reasons, and the ignored count plus its breakdown is printed next to every
score — in the UI and in the CLI. A denominator that shrinks silently is the
failure mode this guards against, so the exclusion always travels with the
number it flatters.

Ignoring after a run works too: the case's results are dropped from the
aggregate on the next rescore, no re-running needed.

## The framing gate

Separate from counting, and measured separately: before the public API counts
anything it applies `framingCheck: 'strict'`, which throws `FramingError` when
the photo is not a single row of side-by-side stacks. That is a product
behaviour, and it has its own eval.

```bash
npm run eval:framing
```

Two populations, both drawn from the same image set:

| | |
| --- | --- |
| **Expect reject** | cases ignored with reason `illegal_layout` — an operator looked and said this is not a single row |
| **Expect accept** | cases that are labelled and not ignored — somebody counted them, so refusing one turns away a usable photo |

`unreadable`, `not_chip_photo` and unlabelled cases are excluded: they carry no
expectation either way.

The two errors are not equally bad and are never summed into one accuracy:

- a **missed rejection** is the API counting a photo it should have refused, and
  presenting the number as fact;
- a **false rejection** is a usable photo turned away — friction, not fiction.

Cost is one framing inference per image. No segmentation, no Claude, so sweeping
the whole set is cheap next to a counting run.

`/api/eval/framing` reproduces steps 1–3 of `runChipCount` exactly, sharing
`normalizeForPipeline` with it rather than re-implementing. That sharing is the
point: `/api/chips/frame-validity` (the app's pre-capture check) feeds the
detector **raw** bytes with no `.rotate()`, so on a photo carrying EXIF
orientation it can reach a different verdict than the gate the API applies.
Measured on 40 real images the two agree exactly, so the divergence is latent
rather than active — but an eval that re-implemented the preprocessing would be
measuring a lookalike, which is the whole failure mode this harness exists to
catch.

### Labelling one image directly

**Images** → **New case** still does label-first for a specific photo: pick an
event, upload, **Run pipeline**, correct, save. **Per denomination** mode sets
the final count for each value with no stack attribution — framing and totals
still score, per-stack counting and denomination metrics are skipped rather than
guessed.

### Label provenance

Seeding from pipeline output and correcting it is much faster than counting from
scratch, and it is also how a label inherits the pipeline's blind spots: an error
nobody noticed becomes ground truth. So each case records how its label was made:

| `label_source` | Meaning | Trust |
| --- | --- | --- |
| `manual` | Counted from the photo, pipeline never ran | Highest |
| `ai_corrected` | Seeded from a run, then edited | Good |
| `ai_confirmed` | Seeded from a run, saved unchanged | Weakest — it can only ever agree with the model that produced it |

This is set automatically by comparing what you saved against what was seeded.
The Images view warns when `ai_confirmed` labels are present.

The importer takes `seedFromSnapshot: true` to pre-fill ground truth from a
snapshot's `chip_counts`, which looks like free labels. It is off by default,
because those counts came out of this same pipeline and were only spot-checked
by an operator confirming a total — nobody recounted 47 chips — so silent
counting errors ride along as truth. Reasonable for topping up a regression set;
not for anything whose accuracy you intend to quote.

### Splits

| Split | What it is | What its pass rate means |
| --- | --- | --- |
| `regression` | Mined from known misses | Nothing in absolute terms — failure-biased by construction. Tracks "did I fix it, did it come back". |
| `representative` | Random sample of real photos, labelled regardless of outcome | The only number worth quoting as accuracy. |
| `holdout` | Not tuned against | Run before releases. Guards against fitting the suite. |

Tag for whatever plausibly drives error — `glare`, `short-stack`, `5-stacks`,
`angled`. Short stacks in particular have a documented history: the
`STACK_TARGET_HEIGHT_FRAC` normalisation in `count-pipeline.ts` exists because
they were falling under the detection threshold.

## Running a sweep

From the terminal:

```bash
npm run eval -- --split representative --repeats 3
```

Options: `--base` (default `http://localhost:3000`), `--key`, `--split`
(repeatable), `--tag`, `--case <id>` (repeatable), `--repeats`, `--concurrency`
(default 2), `--label`, `--notes`, `--out <path>`. Exits non-zero if anything
failed or errored, so it drops into CI unchanged.

### Pipeline overrides

`--count-mode perStack|fullImage|hybrid` and `--seg-confidence <n>` override the
pipeline per run; omit them and the run measures whatever the code defaults to.
Both are stamped into the run's label and notes and echoed in the header, and
the response carries `countMode` back, so a stored run stays attributable
without reading the sha.

With `--count-mode hybrid`, `--hybrid-min-count <n>` sets the stack size that
triggers a per-stack re-scan (default 11) and `--hybrid-max-conf <n>` adds a
mean-confidence arm (off by default). Both are stamped into the run label, and
each stack's `countSource` records which pass produced its count.

`npm run eval:probe` is the counting-only alternative: one segmentation per
image at confidence 0.25, thresholds swept offline from the cached detections,
ranked on ground-truth denominations. It spends no gateway credits and cannot
be poisoned by an outage, so it is the right tool for any threshold or
count-mode question. It cannot answer a denomination question at all.

They are independent on purpose. `STACK_SEG_CONFIDENCE = 0.75` was swept under
per-stack crops and does not transfer to `fullImage` (optimum measured ~0.60),
so a mode comparison at a fixed confidence and a confidence sweep within a mode
are two different runs — see `docs/pipeline.md`. Changing both at once is how a
result stops being attributable to either.

`--reference-match` sends each denomination's enrolled reference photo with every
label read, so the model can match on appearance rather than digits. It roughly
triples the label-read cost and is never a default — measured, not shipped, see
`docs/pipeline.md`. Like the others it is stamped into the run's overrides.

**Unrecognised flags are a hard error.** They used to be dropped in silence,
which produced run `aae72120`: 32 minutes and ~$3 stored under the note "autoFit
off" having run with autoFit fully ON for all 258 images. A mislabelled baseline
is worse than no baseline, because it gets quoted.

Or `/eval` → Runs → **Run suite**. Same three endpoints, same stored run.

The CLI is the one to reach for while tuning: it stamps the run with the git sha
(and flags a dirty working tree, which means the sha alone will not reproduce
it), survives a closed laptop, and runs from the terminal you are already editing
in.

### Watching a run against a baseline

`node scripts/eval-watch.mjs --log <run.log> --baseline <finished.log>` tails a
run in flight and keeps running totals, redrawing every few seconds.

It scores the baseline **over the same prefix** — the first N cases of both runs,
never N against a finished 258. That distinction is the whole point: the early
cases in this suite are harder than its average, so a partial run compared to a
complete one reads as a catastrophe every time. The baseline itself sits at 23%
pass over its first 43 cases and finishes at 50%.

Deltas inside the measured noise band print grey rather than as wins. Movement in
counting is worth attention on any run that only changes the label read — there
should be none, so any is a leak.

### Concurrency

Default 2. Each case is already one framing inference, then N segmentations and
N Claude calls in parallel — a five-stack photo is eleven inference calls. Raise
it only if the providers keep up.

## Seeing the photo

Every row in a run's per-case list carries a thumbnail and opens on click. The
viewer draws the framing boxes over the photo, tagged `count× value` and turned
red where they disagree with ground truth, alongside a per-stack table of what
each tier decided and what the model actually read.

`raw` is ~25KB a row, so the list never fetches it; the viewer pulls it plus the
case and that event's denominations in one request when a case is opened
(`/api/eval/results/<resultId>` — the same one the Label queue uses).

Expected values are **hidden** when framing found a different number of stacks
than the label has, rather than pairing them by index. Ground truth is
left-to-right and `debug` is in the detector's order, so that pairing is only
safe at equal counts — an index-zip here is the mistake that once invented a
"tall stacks are occluded" finding that did not exist.

**The viewer can also correct what it is showing**, added 2026-08-20 so a
labelling fix does not require switching to the Label tab and walking the
queue to find the same image again:

- **Correct ground truth…** swaps the read-only stack table for the same
  `StackEditor` the Label queue uses, seeded from existing ground truth (or the
  pipeline's own answer if there is none yet). Saving PATCHes `eval_cases` and
  rescores only this result (`?rescore=1&caseId=`), and the list behind the
  lightbox updates its PASS/FAIL and score in place — no refetch of the run.
- **Ignore…** is the same `ignored_at`/`ignore_reason` mechanism as everywhere
  else, `illegal_layout` included — see
  [The loop: run everything, then label](#the-loop-run-everything-then-label)
  above for why there is no "too hard" option on the list.
- **Run framing** calls `/api/eval/framing` for just this photo — one
  inference, no segmentation, no Claude — and shows valid/rejected, the reason,
  and stack count inline. Useful for checking the framing gate on a photo
  without waiting on a full sweep.

## Reading a run

```
  Label coverage        94.7%   161 of 170 scored
  Excluded                 73   41 unreadable, 31 other, 3 not chip photo

  ─ chip level ─ over 119 independently labelled images
  End-to-end            85.2%   3,573 of 4,193 chips counted AND valued right
  Count recall          94.4%   236 chips missed
  Count precision       98.5%   59 chips invented
  Denomination          90.3%   of counted chips, right value
  Value accounted       79.9%   of 13,886,350 on the table
  (all 161 labels would read 88.2% — 42 were saved unchanged from pipeline output)

  what broke, per image
    nothing               40   24.8%
    counting only         83   51.6%
    counting + denom      22   13.7%
    denomination only     11    6.8%
    framing                5    3.1%

  Pass rate             24.8%   images perfect in every stack
```

### Chip level vs pass rate

These measure different things and the gap between them is large. An image
passes only if **every** stack is exactly right, so per-stack errors compound:
four stacks at 90% each pass together 66% of the time. A pass rate of 25%
alongside 85% end-to-end does not mean three quarters of images are badly wrong
— it means the pipeline is usually off by one chip on one stack.

Use the pass rate to answer "how often can an operator accept the number
untouched". Use end-to-end to answer "how wrong is it, and which stage is
responsible". Only the second tells you where to spend effort.

The decomposition is exact:

```
end-to-end = count recall × denomination
```

so a drop always attributes to one of the two factors rather than leaving you to
guess. **Value accounted** is the same idea weighted by money — when it sits
below end-to-end, errors are landing on the expensive chips, which is invisible
in any chip-equal metric.

### Independently labelled only

The headline covers cases whose ground truth was *not* simply the pipeline's own
output. An `ai_confirmed` label was saved unchanged from a run, so its counting
expectation **is** that run's count and cannot record a counting error — those
cases post a free 100% recall. On the reference data above that inflates the
headline by 3 percentage points. Both figures are shown; trust the independent
one.

### What to look at, in order

- **Label coverage and the excluded count.** Every rate below them is over the
  labelled, non-ignored subset. 85% across 119 images is a claim; 85% across the
  6 you labelled first with 40 hard ones excluded is not.
- **Silent errors.** The ones that reach a user as fact. Converting a silent
  error into a flagged one is a real improvement even when no rate moves.
- **The `what broke` breakdown.** Mutually exclusive and it sums to the image
  count, so it points at the stage to work on more directly than any rate.
- **Value accounted vs end-to-end.** A gap means denomination errors are
  concentrated on tall or high-value stacks — the failure mode that destroys a
  total while barely denting chip accuracy.
- **Tier breakdown.** OCR is tier 1 and carries most of the volume, so a point of
  OCR accuracy is worth far more than a point of `colorMatch`. `ocrWrong` vs
  `ocrAbstained` is the OCR prompt's own trade-off — the prompt tells Claude to
  omit when unsure precisely to move errors into the abstained column, where a
  flagged fallback picks them up.
- **Unstable cases.** If this is not near zero, a one- or two-case movement
  between runs is noise. Raise `--repeats` until you know the size of it.

## What is not covered here

Two evals worth building separately, both cheaper per iteration than a full
sweep:

**OCR in isolation.** Dump the `cropTopFaceB64` outputs once with an expected
value per crop and iterate on the prompt against those alone — seconds per loop,
no Roboflow spend, and it is the tier that carries the volume.

**The detectors on their own.** The framing detector and the stack-count
segmenter have their own held-out sets in Roboflow. mAP and recall there are a
more direct read on detector quality than inferring it through the pipeline.

## Layout

| Path | |
| --- | --- |
| `src/app/eval/page.tsx` | Run, label queue, images, metrics |
| `src/app/lib/eval-scoring.ts` | Scoring and aggregation. Pure — no I/O, no env |
| `src/app/lib/eval-cases.ts` | Case row shape, serialisation, ground-truth normalisation, `isLabeled` |
| `src/app/lib/eval-auth.ts` | `x-eval-key` gate |
| `src/app/api/eval/cases` | CRUD over the image set |
| `src/app/api/eval/cases/import` | Bulk import from `stack_snapshots`, idempotent |
| `src/app/api/eval/runs` | Create a run (returns its cases), list, detail, finish, rescore |
| `src/app/api/eval/results` | Post one result — scored server-side if labelled, then stored |
| `src/app/api/eval/results/[id]` | One result with its raw output, case and denominations |
| `src/app/api/eval/crops` | Regenerate chip-face crops for a stored result |
| `src/app/api/eval/score` | Ad-hoc scoring, nothing persisted |
| `src/app/api/eval/upload` | Image intake |
| `scripts/eval-run.mjs` | CLI runner |

`eval_results.raw` keeps the stack boxes but not the base64 face crops — four
JPEGs per image across hundreds of runs would dwarf the rest of the table. The
label queue asks `/api/eval/crops` to regenerate them from the photo on demand:
one `sharp` pass, no inference. It reuses `cropTopFaceB64` from the pipeline, so
what you judge is the crop OCR actually saw.

Scoring lives server-side in one module so the browser and the CLI cannot drift
into disagreeing about what a pass is.

`eval_results.raw` keeps the whole pipeline response (minus the base64 crops),
which makes re-scoring free. `PATCH /api/eval/runs/:id` recomputes a run's
aggregate from its stored per-result scores; `PATCH /api/eval/runs/:id?rescore=1`
first re-derives each of those scores from the stored raw output. Reach for the
second after changing a scoring rule, or after correcting a case's ground truth,
instead of re-running inference:

```bash
curl -X PATCH -H "x-eval-key: $EVAL_KEY" \
  "http://localhost:3000/api/eval/runs/<id>?rescore=1"
```

Old runs re-scored this way become comparable with new ones, which is the point
of keeping a trend at all.

## Framing is not a failure verdict (changed 2026-08-15)

An image whose detected stack count disagrees with its label used to fail three
times over — `framing.ok` false, the missed stack's chips failing `totalChips`,
its denominations failing the denomination tally. One detector defect sank the
pass rate and hid whether counting and denomination did their jobs on the stacks
that *were* found.

Such a case is now judged on its **matched** stacks. Measured on the 258-image
run: of 7 framing-broken images, 3 now pass (their matched stacks were entirely
correct) and 4 still fail, attributed to `countOnly`/`denomOnly` instead of being
lumped under a `framing` bucket that said nothing about what broke.

`framing` survives as a bucket but no longer means FAILED: it means framing
dropped or invented a stack and everything the pipeline was handed it got right.
Those images must NOT be bucketed `clean` — a dropped stack took 10 of 45 chips
with it on one real case while every surviving stack counted perfectly, and
`clean` next to a 22% loss is a falsehood. The per-case CLI line also prints the
stack delta, e.g. `88.9% of 36 chips · −4 +0 · framing (-1 stack)`.

**Read the pass rate accordingly.** A missed stack means chips genuinely went
uncounted and the product returned a wrong total, so a framing-broken image
passing does NOT mean the user got the right answer. Every chip and value figure
still charges those chips as `under` — only `pass` ignores them, and the framing
block still reports the rate and direction.

**Stored scores are frozen.** Each result is scored when it is POSTed, and a run
PATCH only re-aggregates; it does not re-run the scorer. So runs recorded before
this change keep their old pass rates, and pass rate is not comparable across
that boundary. Counting, denomination and value metrics are unaffected and stay
comparable.
