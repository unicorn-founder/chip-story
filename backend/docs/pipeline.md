# The counting pipeline

`src/app/lib/count-pipeline.ts`. One module, shared verbatim by the internal
route (`/api/chips/count`) and the public API (`/api/v1/count`) so the two can
never drift.

This document records **what has been measured** and **what has already been
ruled out**, because both are expensive to rediscover. Numbers are from the
labelled eval set as of 2026-08-12: 258 images, 8,703 chips, 967 stacks.

## Shape

```
photo
  └─ normalizeForPipeline()      rotate (EXIF!) + resize to 1600px + jpeg
      └─ framing model            Roboflow, finds STACK boxes
          ├─ [strict only] validateArrangement() → FramingError
          └─ per stack, in parallel:
              ├─ crop band → scale → composite on black canvas
              │   └─ segmentation model → chips in THIS stack
              └─ top-face crop → Claude → denomination + colour name
```

Two Roboflow models and one Claude call per stack. A five-stack photo is eleven
inference calls.

### Denomination is tiered

| Tier | How | Measured accuracy | Volume |
| --- | --- | --- | --- |
| `ocr` | Claude reads the printed value | **96.3%** | 676 stacks |
| `colorName` | Claude's colour name, only when it uniquely identifies one registered chip | 94.2% | 208 stacks |
| `colorMatch` | Delta-E edge sampling against reference colours | **67.6%** | 71 stacks |
| `unresolved` | nothing worked | — | 9 stacks |

OCR is the primary path and it is good. `colorMatch` is a last resort and it is
close to a coin flip on the hard cases that reach it — that is expected and
acceptable **at its normal volume**. If `colorMatch` volume ever spikes, OCR is
broken; see the 402 note in the root `CLAUDE.md`.

OCR abstains far more than it errs: **273 abstentions to 25 misreads**. That is
the prompt working as designed — it is told to omit rather than guess, because a
confident wrong number is worse than no number. Reducing abstentions is a real
opportunity but must not come at the cost of misreads.

## Current accuracy

Headline, over the 200 independently-labelled images (excludes `ai_confirmed`
labels, which cannot disagree with the pipeline that produced them):

```
End-to-end        86.1%    chips both counted and valued right
Count recall      94.7%    of real chips, how many were counted
Count precision   98.2%    of counted chips, how many were real
Denomination      90.9%    of counted chips, right value
Value accounted   82.7%    money-weighted
```

Per image: **39.7% exact**, 69.6% within ±1 chip, 85.4% within ±2.

### How wrong is a wrong count

Per stack, at production threshold, 933 stacks:

- **72.5% exact**
- of the 27.5% wrong: **70% off by exactly one chip**, 16% by two, 4% by three,
  9% by four or more
- direction is lopsided — 187 undercounts to 70 overcounts
- median error 1 chip, mean 1.74

Two distinct failure modes hide in that: the common off-by-one (40% of chip
error, spread thin — a boundary-precision problem) and a rare catastrophic tail
of **24 stacks off by 4–14 chips** which is a third of all chip error from 2.6%
of stacks. Only 4 of those are zero-detects; the rest found some chips and
missed a consecutive run.

### Where the error is, by stack height

```
height   %chips   recall   %of all error   %of VALUE error
1–2        2.7%    59.6%       20.3%           14.5%
3–5        9.8%    91.7%       21.0%            9.4%
6–10      24.4%    97.6%       18.8%           18.4%
11–20     51.8%    98.7%       20.1%           44.4%   ← the money
21+       11.3%    92.7%       19.9%           13.4%
```

Chip error is spread almost evenly. **Value error is not** — 3–20 chip stacks
carry 73% of it. Short stacks have the worst *rate* but a small share of
*volume*, and real-world photos rarely contain them, so they are hard to collect
more of.

## Tuned constants, and why

All in `count-pipeline.ts`. These were calibrated against real photos; changing
one without an eval run is guesswork.

| Constant | Value | Why |
| --- | --- | --- |
| `STACK_SEG_CONFIDENCE` | `0.75` | See below — swept, and 0.75 is correct. |
| `STACK_TARGET_HEIGHT_FRAC` | `0.18` | Each stack crop is scaled so the box occupies this fraction of the canvas. Fixes short stacks falling under the detection threshold at native scale. |
| `STACK_SCALE_MAX` | `2.5` | Cap on that upscale, so short stacks do not blur into mush. |
| `COUNT_GAP_RATIO_MAX` | `1.6` | Counting-confidence gate. Chips sit at near-constant pitch; a largest-gap/median-gap ratio above this means a chip was skipped. 86% precision; loosening to 1.5 or 1.4 multiplied false alarms for little recall. |
| `FRAMING_MIN_CONF` | `0.40` | In `framing.ts`, with the arrangement thresholds. |

### The threshold sweep — settled, do not redo

Swept 0.85 → 0.35 on a 60-image subset, then 0.75 / 0.65 / 0.55 on all 258.

**Keep 0.75.** Lower thresholds win on chip count and lose on money:

```
threshold   chip err   MAPE    median abs%   signed bias
0.75          448      29.6%      2.6%        +0.5%   ← unbiased
0.65          430      29.7%      3.5%        +7.7%
0.55          550      30.8%      7.2%        +9.2%
```

The lesson worth keeping: **rank threshold decisions on value error, not chip
error.** Chip error counts a missed 100 chip the same as an invented 25,000 one,
and the two land in different places — undercounting concentrates on tiny
stacks, overcounting on large ones where the value is. Ranking on chip error
recommends 0.65; ranking on what the product actually returns recommends 0.75.

Note also that `endToEnd` and `valueAccuracy` are both **recall-flavoured** —
`matched = min(expected, actual)`, so an invented chip is invisible to them.
Neither can be used to choose a threshold; both fall monotonically toward zero
threshold.

## Ruled out — do not re-investigate

Each of these looked plausible and died on measurement.

**"Tall stacks are occluded and undercounted."** Reported as a 10.4% miss rate on
21+ stacks. That was an artifact of index-zip alignment in the *scorer*, on a run
where OCR was also dead. With DP alignment and 22 properly-measured tall stacks
they run 89.6–99.0%. Tall stacks have modest headroom at production threshold,
nothing more.

**"Zero-detect stacks are chips lying flat, not vertical stacks."** Rendered the
crops. They are flat and face-on — and so are the short stacks the model counts
*correctly*. Not the discriminator.

**"Zero-detect stacks are low-contrast (green chips on green felt)."** Measured
chip-vs-felt colour distance across all 55 failures and 77 controls: median 157
vs 177, distributions overlapping heavily, essentially nothing in the
low-contrast band. Not the discriminator.

**"The framing gate is untested and probably leaks."** Built the eval
(`npm run eval:framing`). It rejects 97.0% of the layouts an operator marked
illegal, with one miss and a 5.9% false-rejection rate that scales with stack
count. The one miss is structural: the gate judges whatever the detector found,
so a messy pile that yields two clean side-by-side boxes passes.

**"`/api/chips/frame-validity` disagrees with the API's gate because it skips
normalisation."** True in principle — it feeds raw bytes, no `.rotate()`, and
the arrangement check is orientation-sensitive. Measured on 40 images: zero
disagreements. Latent, not active.

## needsReview

The rule was `source !== 'ocr' || colorConflict` — pure denomination provenance,
never looking at the count. That made the counting half of every stack
unauditable by construction: **165 of 411 wrong stacks (40%) were wrong only in
their count**, and every single unflagged error was of that shape.

Now also fires on:

- `zero_chips_in_detected_stack` — a box was drawn and nothing counted inside it.
  Self-contradictory. 96.5% precision.
- `uneven_chip_spacing` — the gap-ratio signal above. 86% precision.

Each stack carries `reviewReasons: string[]` so triage can tell a weak
denomination from a suspicious count.

**This change has never been measured on a clean run** — it landed mid-sweep, so
the flag figures in every stored run are a blend of old and new logic. A fresh
`npm run eval` settles it.

## Open work

1. **Look at the 24 stacks off by 4–14 chips.** A third of chip error from 2.6%
   of stacks, and only 4 are zero-detects. An afternoon of looking, and it may
   be systematic in a way annotation would not fix.
2. **Annotate large stacks.** 3–20 chip stacks are 73% of value error; `21+` has
   headroom at 92.7% recall. The dominant failure is off-by-one boundary
   precision, which is exactly what more annotated stacks teach. **Keep the
   labelled eval images out of the training set** — use the `holdout` split.
3. **Reduce OCR abstentions** (273 vs 25 misreads) without trading them for
   misreads. A crop/prompt problem, iterable in isolation, no retraining.
4. **Measure the new `needsReview` logic** on a clean run.

Short stacks (1–2 chips) are the worst slice by rate but only 2.7% of chips and
14.5% of value error, and real photos rarely contain them. If that slice matters,
stage a controlled shoot rather than waiting on real play.
