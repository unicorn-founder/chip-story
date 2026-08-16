# The counting pipeline

`src/app/lib/count-pipeline.ts`. One module, shared verbatim by the internal
route (`/api/chips/count`) and the public API (`/api/v1/count`) so the two can
never drift.

This document records **what has been measured** and **what has already been
ruled out**, because both are expensive to rediscover. Numbers are from the
labelled eval set as of 2026-08-12: 258 images, 8,703 chips, 967 stacks.

> **SHIPPED 2026-08-15: the default is now `countMode: 'fullImage'` at
> `STACK_SEG_CONFIDENCE = 0.6`** (was `perStack` at 0.75). Counting is measured
> and decisively better. **Denomination and value under this mode are still
> unmeasured** — every full-image run so far was gateway-degraded — so the one
> thing still owed is a clean run, and it now measures production rather than a
> candidate. `hybrid` is implemented, measured and NOT shipped. See
> [TOP PRIORITY](#top-priority--count-on-the-full-image-not-per-stack-crops).

## Shape

```
photo
  └─ normalizeForPipeline()      rotate (EXIF!) + resize to 1600px + jpeg
      └─ framing model            Roboflow, finds STACK boxes
          ├─ [strict only] validateArrangement() → FramingError
          ├─ counting — countMode decides which:
          │   ├─ 'fullImage' (DEFAULT) ONE segmentation over the whole frame,
          │   │                        chips attributed to the box containing them
          │   ├─ 'perStack'            per stack: crop band → scale →
          │   │                        composite on black → segmentation model
          │   └─ 'hybrid'              fullImage, then re-scan tall stacks
          │                            through the perStack crop
          └─ per stack: top-face crop → Claude → denomination + colour name
```

Two Roboflow models and one Claude call per stack. A five-stack photo is seven
inference calls in the default `fullImage` mode, eleven in `perStack`.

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
| `STACK_SEG_CONFIDENCE` | `0.6` | For `fullImage`, the current default mode. In the money-optimal band: 3.3% value error and +0.0% bias (the live run measured +0.01%), against 4.7% / -2.3% at 0.75. Exactness is 85.9% stacks and 68.8% images, within a point of the 0.70 peak — 0.70 wins marginally more perfect images, 0.60 does not under-report money. It was 0.75 under `perStack`, where 0.75 is correct: the two do not transfer, and under `fullImage` 0.75 is the worst of the six. |
| `DEFAULT_COUNT_MODE` | `fullImage` | Moved from `perStack` 2026-08-15, together with the threshold above — one decision, not two. |
| `STACK_TARGET_HEIGHT_FRAC` | `0.18` | Each stack crop is scaled so the box occupies this fraction of the canvas. Fixes short stacks falling under the detection threshold at native scale. |
| `STACK_SCALE_MAX` | `2.5` | Cap on that upscale, so short stacks do not blur into mush. |
| `COUNT_GAP_RATIO_MAX` | `1.6` | Counting-confidence gate. Chips sit at near-constant pitch; a largest-gap/median-gap ratio above this means a chip was skipped. 86% precision; loosening to 1.5 or 1.4 multiplied false alarms for little recall. |
| `FRAMING_MIN_CONF` | `0.75` | In `framing.ts`. Raised from 0.40 alongside the retrained framing detector (`framing-detector-3-yolov8s-t1`, 2026-08-14) — probed live but **not yet measured by a full eval**. Passed to Roboflow as the API confidence param, so sub-threshold boxes are never returned: a missed stack vanishes silently. |

### The threshold sweep — settled FOR `perStack`, do not redo

Swept 0.85 → 0.35 on a 60-image subset, then 0.75 / 0.65 / 0.55 on all 258.
**This sweep is mode-specific.** It says nothing about `fullImage`, which was
swept separately and lands elsewhere — see TOP PRIORITY.

**Keep 0.75 for `perStack`.** Lower thresholds win on chip count and lose on money:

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

## Apparent chip size has an UPPER bound too (2026-08-16)

Two close-up photos from the owner counted far over: 30 against a hand count of
25, and 33 on a second. Framing was perfect on both — 4 stacks at 0.94-0.96. The
geometry says why: detections came back three times taller than their spacing,
so the model emits several proposals per chip and `STACK_SEG_OVERLAP = 0.8` is
too permissive to collapse them.

Two independent levers reach the same place, because they address the same
cause:

```
overlap (photo 1)          padding (photo 2, truth 25)
 0.80 -> 33                 none      -> 30
 0.60 -> 21                 pad 1.38x -> 27
 0.50 -> 17                 pad 1.75x -> 25   exact
 0.40 -> 14                 pad 2.02x -> 24
```

**Padding, not resizing.** Roboflow rescales whatever it is handed to the
model's input size, so what the counter sees is stack size RELATIVE TO THE
FRAME. Resizing the whole image changes nothing. Padding grows the frame and
leaves the chips alone, which lowers the ratio; cropping raises it, which is why
every crop tried has hurt. `autoFit` in `runChipCount` implements this: measure
the median framing-box WIDTH (a chip diameter — unlike stack height it does not
depend on how many chips are stacked), pad until it hits a target, shift the
boxes, count, shift the detections back. No extra inference. OFF BY DEFAULT.

**`STACK_SEG_OVERLAP` has never been swept** and is not in the constants table
above. It has been 0.8 since before any measurement work.

**SHIPPED THEN REVERTED, 2026-08-16.** `autoFit` was defaulted ON behind a
deadband — fire only above a median box width of 220px, then pad down to 150px —
and defaulted back OFF the same day when a second close-up contradicted the
first. It remains available per call.

```
                       overlap 0.8   0.5      padding 1.7-1.75x
photo A (hand count 25)    30         15        25   exact
photo B (no hand count)    33         17        35   worse at every overlap
```

**The two photos want opposite fixes.** Padding rescues A and breaks B; lowering
overlap rescues B and ruins A. So neither lever generalises from what is known
today, and defaulting either one on is a coin flip on close-ups. B has no hand
count, which is precisely why this cannot be resolved yet — see below.

The deadband design itself still stands and is still measured: The deadband is the whole design, and it is measured: padding
everything above the target instead fires on HALF the labelled set and makes it
worse — images-exact 81.8% -> 72.7% on a 12-image like-for-like, value error
tripling. Labelled medians run 115-201px, so at a 220 trigger it fires on 0 of
10 sampled labelled images and is a no-op on the measured distribution. The
close-ups that motivated it are 255px and 262px and still get the full
correction: the 25-chip photo goes 30 -> 25 exact.

The principle worth keeping: **only intervene outside the regime the eval set
covers.** Inside it, measured behaviour already beats anything this step does.

**Neither is settled, and the eval set cannot settle them.** Its stacks sit at
120-150px wide; both close-ups measured 255-262px, a regime it contains nothing
of. The padding response is also not monotonic (27, 29, 25, 24), which looks
like noise rather than a clean lever. Validating either needs a handful of
close-up photos with hand counts — see the monoculture note below, which is the
same gap wearing a different hat. Note the second close-up gets WORSE with
padding (33 -> 35), but it has no hand count, so that comparison is worthless
until it does.

## The eval set is a monoculture — every number here is conditioned on it

Worth knowing before quoting any figure to a customer. Sampled across the
labelled set: every photo is ~1920 on the long edge, ~1:2 aspect, from the one
mobile capture flow — and the stack row is CENTRED in all of them. Of 87 images
measured, none sits more than 10% off centre in either axis.

So the accuracy figures in this document describe centred, phone-shot, one-row
compositions. They say nothing about a business customer's fixed overhead
camera, which will have a different distance, aspect and framing, and will keep
whatever composition it is bolted into for every request it ever makes.

The weak signal that does exist points the way you would expect — 88.3%
stack-exact within 5% of centre against 81.8% at 5-10% vertically, and 86.1% vs
78.3% horizontally — but the second bucket is 23 stacks and there is no data at
all beyond 10%. **This cannot be settled by re-cutting the images we have**:
synthesising an off-centre composition requires cropping, and cropping is a
bigger effect than the thing being measured (see the entry below). It needs a
staged shoot of deliberately off-centre photos, hand-counted.

The public API docs now tell customers to centre the row, on the strength of
"the model has only ever seen centred photos" rather than a measured penalty.

## Ruled out — do not re-investigate

**"Re-framing the input helps."** Four separate attempts, all neutral or
harmful, on the shipped models:

- 9:16 re-crop of five photos that counted perfectly: broke three of five, with
  the blur switched off, so it was the crop and not the blur.
- Blur outside the stack band, geometry untouched: broke one of five.
- Equal-size window translated to move the row off centre: destroyed the
  CONTROL arm too (errors of 1-22 chips with the row still dead centre), which
  is what invalidated that experiment.
- `maxDim` raised to 1920/2400: no gain, 2.5pp worse at the better threshold.

The common thread is apparent size. Roboflow rescales whatever it is handed to
the model's own input size, so any re-framing changes how large the chips appear
to the model, and this model is very sensitive to that — a chip band is around
13px. **Send the image as the caller supplied it**; fit inside `MAX_DIM` and do
nothing else.


Each of these looked plausible and died on measurement.

**"`MAX_DIM = 1600` is throwing away resolution the counter needs."** It really
is discarding pixels — every photo in the eval set is larger, typically 1920 on
the long edge — and counting accuracy really does track apparent chip size
(stacks at 12-14 px per chip run 76% exact against 94% at 22+). The inference
did not follow. Swept with `eval:probe --max-dim` over a fixed 60-image subset,
paired (detections differ on all 60, so the arms really are distinct):

```
maxDim   @0.70 stacks exact   img exact   value err   @0.60 stacks exact   value err
1600         88.9%              76.8%       0.9%          85.2%              1.4%
1920         86.4%              74.1%       0.9%          86.4%              0.9%
2400         86.4%              74.1%       0.9%          86.4%              0.9%
```

No gain at 1920, and a 2.5pp loss at the better threshold. 2400 is identical to
1920 because `withoutEnlargement` caps at native size and only 5 of 60 photos
exceed 1920. The likely reason it cannot help: Roboflow rescales whatever it is
handed to the model's own input size, so a larger upload changes the resampling
path rather than the detail the model sees.

**Keep `MAX_DIM` at 1600.** `maxDim` is now a per-call option so this can be
re-checked cheaply, but low apparent chip size is a property of how far away the
photo was taken, and it is not recoverable downstream. The lever is capture
distance — an app hint, or a rejection gate — not normalisation. Caveat: 60
images, and this same subset misranked the confidence thresholds against the
full 249, so re-run it on everything before treating the 2.5pp as real.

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
- `count_floored_from_zero` — see the zero-count floor below.

### The zero-count floor (2026-08-14)

When segmentation counts ZERO chips in a box whose face OCR just READ a printed
denomination, the count is floored to 1 (`count_floored_from_zero`). A value
cannot be read off a chip that is not there, so the contradiction resolves in
favour of the stronger evidence, with the minimum claim.

Why these exist at all: **24 of 34 zero-detects on the eval set are single
chips lying FLAT, face-up** — almost no rim band for a rim-segmentation model
to find, while the face is a perfect OCR target. (Looked at, not guessed: see
`data/counting-fixes-2026-08-14/with-boxes/`.)

Simulated exactly against stored run `0967de32` (258 images) using each
stack's own assigned denomination:

```
                       MAPE     exact images   images made worse
no floor               26.3%        87               —
floor, OCR-gated       24.8%        94               3     <- shipped
floor, ungated         23.9%        94               6
```

The gate (`ocrStatus === 'read'`) exists because ungated flooring also fires on
phantom boxes over empty felt, where OCR abstains. The ungated variant is worth
revisiting under framing-detector-3, which produced only 2 phantom boxes vs 7.
Floored stacks stay `needsReview`, and the top-level `count` includes floored
chips so it agrees with `summary.totalChips` and `denominations` (the `chips`
array does not — geometry cannot be invented).

Live-verified: a normal image is byte-for-byte unaffected, and an
abstained-OCR zero-count stack correctly stays at 0 with
`zero_chips_in_detected_stack`. The positive path is exercised by the
simulation; it did not reproduce live because framing-v3 boxes already fixed
the probed cases. **Not yet confirmed by a full eval run.**

Each stack carries `reviewReasons: string[]` so triage can tell a weak
denomination from a suspicious count.

**This change has never been measured on a clean run** — it landed mid-sweep, so
the flag figures in every stored run are a blend of old and new logic. A fresh
`npm run eval` settles it.

## TOP PRIORITY — count on the FULL IMAGE, not per-stack crops

**Measured 2026-08-14. This is the largest counting improvement found to date
and it is a simplification, not a patch. Do this before anything else below.**

### Measured on all 258 images (2026-08-15) — full-image WINS on counting

Run `e64c4317` (fullImage) against `8c06d0ec` (perStack). Same v52, same
framing-v3 @0.75, same floor, same 258 images, same 0.75 threshold — only the
mode differs.

| | perStack | fullImage |
| --- | --- | --- |
| stacks exact | 77.4% | **83.7%** |
| images chip-exact | 47.4% | **64.7%** |
| count recall | 95.7% | **96.3%** |
| count precision | 98.8% | **99.66%** |
| chip MAE | 0.429 | **0.297** |

Three per-stack runs sit at 75.8–77.4% stack-exact, so run-to-run noise is
~1.5pp; +6.3pp is far outside it. It also replicates the 79-image A/B, which
predicted 82.2% at this threshold.

**Value is NOT settled.** That run lost 181 of 957 stacks to gateway failures,
pushing 248 stacks onto colour matching (normal volume ~71). Denomination 87.2%
and MAPE 37.6% are gateway damage, not mode damage. Counting survives
degradation; value does not. **A clean run is still owed before the default
moves**, because value is what the product returns.

### The threshold does NOT transfer, and 0.75 is the worst of six

Measured with `npm run eval:probe` over 240 images / 896 stacks, ranked on
money-weighted count error against ground-truth denominations:

```
conf   stacks exact  img exact   recall   under  over   VALUE err    bias
0.75      83.6%        65.8%      96.7%     269    49       4.7%   -2.3%
0.70      86.4%        70.8%      97.5%     198    55       3.7%   -1.1%
0.65      85.6%        68.8%      97.9%     170    74       3.3%   -0.2%
0.60      85.9%        68.8%      98.1%     151    90       3.3%   +0.0%
0.55      85.5%        67.1%      98.3%     138   103       3.0%   +0.6%
0.50      83.8%        65.0%      98.4%     127   131       3.9%   +1.6%
```

The document's own lesson reproduces exactly: recall climbs monotonically as the
threshold falls while money gets worse below 0.70. **Ranked on chips you would
pick 0.50; ranked on money you pick 0.55–0.65.** The ~0.60 figure from the
79-image A/B was a count-ranked result and is not confirmed as an optimum —
money error is flat across 0.55–0.65, and **0.60–0.65 is the recommendation**
(near-zero bias, within 0.3pp of best money, within 0.8pp of best exactness).

A 60-image subset disagreed with this (it picked 0.70) — the stride does not
carry the hard cases in proportion. Sweep the full set.

### By height — one band resists, and it is not the threshold

```
conf      1-2     3-5    6-10   11-20     21+
0.75   94.6%   91.3%   85.7%   72.5%   63.6%
0.70   95.3%   92.8%   88.8%   76.6%   69.7%
0.65   95.9%   92.3%   88.8%   74.3%   66.7%
0.60   95.3%   92.3%   90.0%   75.1%   63.6%
0.50   94.6%   90.8%   88.4%   71.7%   57.6%
```

11–20 peaks at 76.6% and falls off in both directions, against per-stack's
77.6%. So lowering the threshold does not recover that band — the extra recall
arrives as overcount elsewhere. Probed diagnostics on why:

- **No detection ceiling.** Busiest frame returns 106 detections at conf 0.25.
- **Not boundary precision.** Per-stack error histogram at 0.75:
  `-5:1 -3:3 -2:7 -1:13 +1:2 +2:1` — 11 of 24 undercounts are off by 2+.
- **Apparent size is the likely cause.** 11–20 stacks have a median framing-box
  height of 205px in a 1600px frame — about **13px of chip band**.
  `STACK_TARGET_HEIGHT_FRAC` re-presents them at 18% of frame height, ~1.4x
  larger, and 11–20 is exactly where that upscale is active and unclamped.
  Short stacks hit `STACK_SCALE_MAX` and lose more to black-canvas staging than
  they gain, which is the other half of the pattern.

This is a hypothesis fitted to the pattern, not a measured cause. It is what
`countMode: 'hybrid'` was built to test exactly that.

### `hybrid` — measured 2026-08-15, NOT shipped

Full-image at 0.6 (`754a8cb4`) against hybrid at 0.6 (`a2892132`), paired stack
by stack over 249 images / 937 stacks. The trigger fired on **311 stacks (33%)**.

```
what the re-scan did to the stacks it escalated
  both right            200   64.3%   <- pure cost
  FIXED                  44   14.1%
  BROKEN                 31   10.0%
  both wrong, same       18    5.8%
  further (still wrong)  10    3.2%
  closer (still wrong)    8    2.6%
```

212 of 311 came back with an identical count. Fix-to-break is 44:31 — real, but
thin, and bought with a third more inference.

```
                        fullImage@0.6   hybrid@0.6
stacks exact (all)          86.0%         87.4%
value error  (all)          3.24%         3.17%    <- noise
value BIAS   (all)         +0.01%        +1.18%    <- the problem
chip error (escalated)       136           157     <- worse
```

Full-image at 0.6 is essentially unbiased on money; hybrid trades that for a
systematic overcount, for a value-error gain inside noise. **That is why it is
not shipped.**

By height it is not uniform, which is the interesting part:

```
height   stacks   fullImage    hybrid    escalated
11-20      278       75.2%      80.2%         272   <- +5.0pp
21+         36       61.1%      55.6%          36   <- -5.6pp
```

The re-scan genuinely helps 11–20 (and 80.2% beats per-stack's own 77.6% there)
and hurts the tallest stacks, where the staged crop appears to over-segment. A
trigger capped at 11–20, and/or gated on the confidence arm to cut the 64%
no-op rate, is the version worth measuring — it needs a `hybridMaxCount`
option, which does not exist yet.

These money figures use GROUND-TRUTH denominations, so unlike the runs' own
MAPE they are unaffected by the 477/568 OCR failures in those two runs.

### Status (2026-08-15): SHIPPED as the default at 0.7

`runChipCount(..., { countMode })` takes `'perStack' | 'fullImage' | 'hybrid'`,
and `/api/chips/count` accepts `countMode` (plus `hybridMinCount` /
`hybridMaxConfidence`) as body fields — internal route only, the public API
exposes no tuning knobs, exactly like `segConfidence`.

```bash
npm run eval -- --count-mode fullImage --seg-confidence 0.6
npm run eval -- --count-mode hybrid --hybrid-min-count 11
npm run eval:probe -- --images 0          # counting-only sweep, no gateway
```

**`hybrid`** is full-image, then a per-stack re-scan of stacks the full-image
pass counted at ≥ `hybridMinCount` (default 11), whose counts are **replaced,
never merged** — unioning two detection sets invents chips at the seams, and
overcount lands on tall stacks where the money is. `hybridMaxConfidence` adds
an optional second arm (mean detection confidence), off by default so the
first measurement isolates height. Every stack carries
`countSource: 'fullImage' | 'perStack'` and the response reports
`escalatedStacks`, so "did escalation help the stacks it fired on" stays
answerable from stored results. **Unmeasured** — per-stack leading the band on
average does not mean it wins on the stacks the trigger selects, and if it
fixes and breaks roughly equal numbers the routing is worthless.

### `npm run eval:probe` — sweeping without the gateway

`scripts/count-probe-sweep.mjs` + `/api/eval/count-probe`. One framing and one
full-frame segmentation per image at confidence 0.25, every detection returned
with its confidence, and thresholds filtered **offline** — so all six come out
of one pass. 60 images costs 120 inferences instead of 720, spends nothing on
the gateway, and the probe is cached, so re-sweeping new thresholds is free.
Scored on ground-truth denominations, so the money ranking works while OCR is
down.

Validated against live inference: probe boxes are bit-identical to a stored
run's, and offline filtering at 0.75 reproduced that run's counts exactly and
its 11–20 band to within 0.2pp. **Caveat:** filtering offline is not guaranteed
identical to requesting a confidence, since server-side NMS runs over a larger
candidate set at 0.25 — confirm a winning threshold with one real run before
moving the constant. It also cannot answer anything about denomination.

`fullImage` is one segmentation over the normalised frame, with each detection
attributed to the framing box that CONTAINS ITS CENTRE. Detections outside every
box are dropped, not assigned to the nearest stack — that is what the A/B
measured, and it is why precision went UP rather than trading against recall.
(`match.ts`'s `groupByBoxes` does the opposite by design; it grades an already
cropped row. Do not swap one for the other.) The number dropped is reported as
`unassignedChips`, and the mode itself comes back as `countMode` on every
response, so a stored eval run stays attributable months later.

What is NOT done, and why the default has not moved:

- **No clean-gateway run exists yet**, so denomination and value are unmeasured
  under full-image. Counting is settled; money is not. This is now a production
  risk rather than a candidate risk — get the clean run.
- **`STACK_SEG_CONFIDENCE` moved to 0.7 in the same change**, because the two do
  not transfer. 0.7 is the exactness optimum, not the money optimum — see the
  constants table.
- **`hybrid` was evaluated and NOT shipped** — see below.

The per-stack path was moved into `countPerStack()` unchanged — the coordinate
arithmetic is character-for-character the committed original, verified by diff,
so arm A is still the incumbent and not a rewrite of it.

Once an eval confirms it: flip `DEFAULT_COUNT_MODE`, then delete
`stackCropRegion`, `segmentStackCrop` and the apparent-size constants along with
the mode itself. That deletion is the point of the change; leaving both paths
alive forever is the failure mode.

### The finding

The count model is trained on whole table photos, but production feeds it a
synthetic image per stack: a neighbour-clamped band, scaled so the stack is
~18% of frame height, composited on black. Segmenting the **normalised full
image once** and assigning chips to stacks by framing-box containment beats it
on every axis. 79 images, 298 stacks, same model (`inzqf-52`), same framing
boxes, only the input framing differs:

```
approach                   stacks exact   recall  precision  zero-detects
per-stack crops (today)        73.5%      96.2%     98.4%         8
full image @ conf 0.75         82.2%      96.4%     99.6%         0
full image @ conf 0.60         83.6%      97.8%     99.0%         0   <- best
full image @ conf 0.50         81.2%      98.1%     98.4%         0
full image @ conf 0.40         80.9%      98.3%     98.0%         0
```

Recall AND precision improve together — not a threshold trade. Only 2–4 chips
in the whole sample land outside every framing box, so assignment by
containment is near-lossless.

**Zero-detects go to 0 at every threshold.** This reframes a whole cluster of
this session's work: the flat-chip problem, the 0.55–0.75 confidence band seen
in the Roboflow UI, and the `count_floored_from_zero` workaround are artifacts
of the **staging**, not properties of the chips. A flat chip scoring 0.66 in a
staged crop scores comfortably in a full frame, because there it is exactly
what the model trained on. Expect this change to retire the floor.

Secondary win: **one segmentation call per image instead of one per stack.** A
five-stack photo goes 11 inference calls -> 7, and `stackCropRegion`,
`segmentStackCrop`, the coordinate remapping, the black-border drop and the
apparent-size constants all leave the critical path.

### Two caveats — do not skip these

1. **The historical reason for staging may simply be obsolete.** The comment at
   the top of `count-pipeline.ts` says short stacks fell below detection at
   native scale. That was measured on crop-and-paste at native scale with an
   older model; on v52 in a true full frame it does not reproduce. Treat the
   old finding as correct-for-its-configuration, not wrong.
2. **`STACK_SEG_CONFIDENCE = 0.75` does not transfer.** The whole threshold
   sweep in this document was run under staged-crop conditions. SETTLED above:
   0.75 is the worst of six under full-image; money-optimal is 0.55-0.65.

### Step 1 — confirm (Roboflow only, no gateway credits)

Re-run the A/B over **all 258 images** and re-sweep the threshold. This is
~258 Roboflow calls and zero Claude/gateway spend, so it is immune to the
gateway outages that invalidated three of four full runs on 2026-08-14. Method:
normalise, one segmentation call at low confidence (25), assign detections to
the stored framing boxes by centre containment, then sweep thresholds offline
from that single pass.

Still worth doing as its own pass. Note that it is now ALSO reachable through
the flag (`npm run eval -- --count-mode fullImage`), but that route pays for OCR
on every stack and can be poisoned by a gateway outage; the Roboflow-only
version cannot, and sweeps thresholds offline from a single pass instead of one
run per threshold. If only one confirmation happens, make it this one.

### Step 2 — implement behind config, then one `npm run eval` — DONE (flag only)

Landed 2026-08-15; see [Status](#status-2026-08-15-implemented-behind-a-flag-default-still-perstack)
above. The eval run itself is still outstanding, and the default has not moved.

`classifyChips` in `lib/match.ts` already groups chips by framing box ("option
A"), but full-image mode does NOT use it: that path is the colour-match fallback
tier and its `groupByBoxes` assigns every chip to the nearest box, which would
re-import the strays that containment drops. Counting does its own containment
assignment in `count-pipeline.ts` instead.

## Everything must be configurable

The owner's requirement, and this session is the argument for it: four full
evals were spent, three were wasted, and several comparisons were unattributable
because behaviour was baked into constants rather than switchable per call.

**Already configurable** via `runChipCount(original, eventChips, opts)` — follow
this exact pattern, and thread each new option through `/api/chips/count` the
way `segConfidence` is (internal route only; the public API must not expose
tuning knobs):

| option | values | notes |
| --- | --- | --- |
| `segConfidence` | number | swept by `eval:sweep --thresholds` |
| `countMode` | `perStack` \| `fullImage` | added 2026-08-15; `eval` and `eval:sweep` both take `--count-mode` |
| `framingCheck` | `none` \| `strict` | public API uses strict |

**`labelModel`, `faceCropSource` and `rereadOnConflict` were listed here and DO
NOT EXIST.** No such option is in `runChipCount`, there is no `LABEL_MODEL`
constant, and nothing in `src/` has ever mentioned them (checked with
`git log -S`). The label model is hardcoded to `anthropic/claude-sonnet-4.6` in
`readLabelOnce`. **`scripts/model-ab.mjs` posts `labelModel` to
`/api/chips/count`, which ignores it — so every "A/B" it has produced compared
the same model against itself, and any conclusion drawn from one is void.**
Adding the option is the fix; until then, do not trust that script.

**Still to add** (the ask):

| option | values | why |
| --- | --- | --- |
| `labelModel` | gateway id | `scripts/model-ab.mjs` already sends it and is silently a no-op without it — see above |
| `countModel` / `countVersion` | Roboflow ids | currently the `STACK_COUNT_*` constants; a version bump should be an eval flag, not an edit |
| `framingModel` / `framingVersion` / `framingMinConf` | ids + number | same reason; `FRAMING_MIN_CONF` went 0.40 -> 0.75 mid-session and its effect could not be isolated from the detector change |
| `maxDim` | number | `MAX_DIM` caps every upload at 1600 before anything else; it is the ceiling on all resolution work and is currently unmeasurable |

**Eval-harness selection already exists** — `scripts/eval-run.mjs` supports
`--split regression|representative|holdout`, `--case <id>` (repeatable),
`--labelled-only`, `--tag`, `--repeats`, `--concurrency`. Do not rebuild it;
`--repeats 3` is the honest default for anything touching the label model.

### Rules that were learned the hard way this session

- **One variable per run.** A four-change bundle cost a full run to untangle;
  only per-stack instrumentation (`matchedColorName`, `reread`,
  `count_floored_from_zero`) made attribution possible at all. Add a marker for
  every new mechanism.
- **Check `ocr.failed` before reading any number.** Three of four full runs on
  2026-08-14 were gateway-poisoned; one reported 88.9% MAPE purely because
  failed reads fell through to `colorMatch`, which assigned 100,000 to 22-chip
  stacks. Counting metrics stay valid in degraded runs — denomination and value
  do not.
- **Prefer Roboflow-only experiments.** They cost no gateway credits and cannot
  be poisoned by it. The full-image A/B above is one.
- **Simulate against stored runs before changing code.** The zero-count floor
  and the hex re-derivation were both settled for free this way — one shipped,
  one was killed before wasting ~500 model calls.

## Open work

1. **Look at the 24 stacks off by 4–14 chips.** A third of chip error from 2.6%
   of stacks, and only 4 are zero-detects. An afternoon of looking, and it may
   be systematic in a way annotation would not fix. Crops are already rendered:
   `data/counting-fixes-2026-08-14/tail/` (and `with-boxes/` with the predicted
   box drawn on). **These are eval images — for looking at, never for training.**
2. **Annotate large stacks.** 3–20 chip stacks are 73% of value error; `21+` has
   headroom at 92.7% recall. The dominant failure is off-by-one boundary
   precision, which is exactly what more annotated stacks teach. **Keep the
   labelled eval images out of the training set** — use the `holdout` split.
3. **Reduce OCR abstentions** (273 vs 25 misreads) without trading them for
   misreads. A crop/prompt problem, iterable in isolation, no retraining.
   Note the direction is a genuine trade, not a free win: the native-resolution
   crop experiment cut abstentions 260 -> 190 and doubled misreads 26 -> 54,
   which lost on value because an abstention falls to a ~90% tier and a misread
   is simply wrong.
4. **Measure the new `needsReview` logic** on a clean run.
5. **Gateway resilience is half-done.** `readLabel` now retries (3 attempts,
   25s cap, 1s/2s backoff) — sized from the measured failure mix: 63 of 70 were
   fast "Gateway request failed", 7 were 300s HTTP/2 hangs. Still open: when
   OCR ends `failed` even after retries, `colorMatch` is still allowed to
   guess, which is what turned an outage into a 63x overestimate. A failed-OCR
   stack should surface as degraded/unvalued — `ocr.failed`, the `DEGRADED`
   log and the public API's degraded block already exist; only the tier logic
   ignores them.
6. **Per-stack confidence relaxation** — designed, simulated, not implemented,
   and **probably obsolete if the full-image change lands** (it exists to
   rescue exactly the zero-detects that change eliminates). Idea: request
   Roboflow at low confidence, filter at 0.75 client-side as today, and only
   when a stack filters to zero accept its best detection above ~0.55. Probed
   on the 34 zero-detect stacks under real staging: 28 had an in-crop
   detection at conf 25, none reached 0.75. Evaluate only if full-image mode
   is rejected.

Short stacks (1–2 chips) are the worst slice by rate but only 2.7% of chips and
14.5% of value error, and real photos rarely contain them. If that slice matters,
stage a controlled shoot rather than waiting on real play.
