# The counting pipeline

Code paths here (`src/…`, `scripts/…`, `npm run …`) are relative to `apps/backend/`.

`src/app/lib/count-pipeline.ts`. One module, shared verbatim by the internal
route (`/api/chips/count`) and the public API (`/api/v1/count`) so the two can
never drift.

This document records **what has been measured** and **what has already been
ruled out**, because both are expensive to rediscover. Numbers are from the
labelled eval set as of 2026-08-12: 258 images, 8,703 chips, 967 stacks.

> **State as of 2026-08-17.** Shipped: `countMode: 'fullImage'` at
> `STACK_SEG_CONFIDENCE = 0.6`, `STACK_SEG_OVERLAP = 0.8`, and `autoFit`, which
> now pads to 9:16 **before framing** rather than only before counting. All
> measured, all on by default.
>
> **The clean-gateway run finally happened, and the headline numbers moved
> without the pipeline changing:**
>
> ```
> counting          84.5%   stacks exact · 95.9% within ±1 · MAE 0.23
> denomination      89.4%   ex-gateway (the figure to compare across runs)
> value accounted   86.0%
> totals exact      49.2%   median error 0.15%, but ~30 images badly wrong
> ```
>
> Denomination was previously quoted at 84.7%. That was never the pipeline: it
> was 302 of 962 stacks lost to gateway timeouts, dragged onto the colour-match
> floor. **Always read `gatewayLossRate` before any denomination or value
> figure** — the harness now prints it and refuses to let it hide.
>
> **`referenceMatch` is shipped on the public API, 2026-08-20, as an inline
> per-call attachment — not enrolment.** Sending each denomination's reference
> photo alongside the face crop took **abstentions from 263 to 50** and moved
> value accounted 86.0% -> 88.7%. A caller who attaches
> `denominations[i].image_base64` (or a `reference_image_<i>` multipart part)
> pays the ~3x label-read cost for that request; callers who don't are
> unaffected. See the entry below.
>
> **`needsReview` precision fixed, 2026-08-20** — see
> [needsReview precision](#needsreview-precision--fixed-2026-08-20) below.
> Removing the `colour_conflicts_with_ocr` reason moved it 38.3% -> 50.9%
> precision (60.7% -> 41.7% recall) on run `818254dc`.
>
> **Two open items closed, both as negative results.** `STACK_SEG_OVERLAP` was
> swept and is already optimal. Abstentions cannot be recovered by asking the
> model to READ harder — though `referenceMatch` recovers them by not asking it
> to read at all.
>
> **Cross-stack plausibility check — measured, built, reverted, 2026-08-21.**
> A `colorName`/`colorMatch`-sourced stack whose subtotal is >= 50x the
> smallest OTHER stack's subtotal in the same photo is wrong 50-51.5% of the
> time (real numbers on two separate runs) — a genuinely good signal. But
> those two tiers are ALREADY unconditionally flagged by the existing
> `denomination_from_*` rule, so adding it as a second `reviewReasons` entry on
> an already-100%-flagged population changed nothing measurable. Reverted
> rather than left in as dead code. Full account, including what else was
> ruled out (80% value share, confusable 10x registry sibling), in
> [value-errors.md](./value-errors.md#what-actually-got-measured). The signal
> is real; it needs a consumer that isn't the binary `needsReview` flag — see
> the open item there.
>
> **The single most valuable thing left is still a dozen close-up photos with
> real HAND COUNTS**, and the biggest measured defect is **~32 images whose
> total is wrong by more than 50%** ([`value-errors.md`](./value-errors.md)) —
> nobody has yet looked at them one by one.
>
> Start at [Open work](#open-work). It is ordered by value and says what would
> settle each item.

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

Measured on the first clean-gateway run (2026-08-17, 0.1% loss):

| Tier | How | Measured accuracy | Volume |
| --- | --- | --- | --- |
| `ocr` | Claude reads the printed value | **92.7%** | 673 stacks |
| `colorName` | Claude's colour name, only when it uniquely identifies one registered chip | 87.2–91.1% | ~205 stacks |
| `colorMatch` | Delta-E edge sampling against reference colours | **61.9–64.6%** | 63–82 stacks |
| `unresolved` | nothing worked | — | 0 stacks |

**On a clean gateway, OCR misreads are the largest single source of denomination
error — not colour matching.** 49 wrong reads across 673 stacks cost 425 chips,
against colorMatch's 29 wrong stacks and 302 chips. The earlier picture, where
colorMatch dominated with 358 stacks, was an outage: OCR failure and colour
matching are the same event seen twice.

`colorName` is the noisiest tier — 87.2%, 90.6% and 91.1% across three runs on a
near-identical population. Do not attribute a naming-work gain smaller than about
3pp.

**Gateway failure destroys the colour name too, not just the value.** The OCR
call returns the denomination *and* the colour name together, so a timeout takes
both: all 302 failed stacks in run `bb687256` had `colorName: null` and fell
straight to pixel matching with no name to snap against. "Counting survives
degradation, denomination does not" undersells it — denomination degrades twice.

OCR abstains far more than it errs: **264 abstentions to 49 misreads** on the
clean run. That is the prompt working as designed — a confident wrong number is
worse than none.

**Those abstentions are recoverable, but not by better reading.** With the
event's reference photos in the same call (`referenceMatch`) they drop to 50 and
the OCR tier grows to 863 stacks while holding 92.5% accuracy. See the section
below.

## Current accuracy

Run `f370d26e`, 2026-08-17, the first clean-gateway measurement (0.1% loss).
Headline over the 200 independently-labelled images (excludes `ai_confirmed`
labels, which cannot disagree with the pipeline that produced them):

```
End-to-end        85.6%    chips both counted and valued right
Count recall      97.5%    of real chips, how many were counted
Count precision   99.0%    of counted chips, how many were real
Denomination      89.4%    ex-gateway — COMPARE THIS ACROSS RUNS
Value accounted   86.0%    money-weighted
```

Per stack: **84.5% exact**, 95.9% within ±1, MAE 0.23.

### How the total lands, which is what the product returns

```
exact          49.2%
within 1%      56.6%
within 5%      64.7%
within 10%     72.1%
median error    0.15%
> 50% off      30 images
> 200% off      9 images   (worst: 1,486%)
```

**Do not lead with "49% exact" and do not optimise it.** It fails an image for
one miscounted chip in a hundred. And do not lead with MAPE (31.8%) either — it
is mean-based, so a single 1,486% image drags it for everyone. The honest
summary is the median (0.15%) plus the tail: **half of all images are
essentially perfect, 72% are within 10%, and about 30 are catastrophically
wrong.** Those 30 are the product problem.

**Run-to-run noise, measured across three runs of identical code:** ~0.6pp on
denomination, ~0.4pp on total-value-exact, and 0.0pp on counting (counting is
deterministic given identical input — 241 of 258 images produced byte-identical
counts across two runs). Do not read a counting delta under ~0.5pp, or a
denomination delta under ~1pp, as real.

### How wrong is a wrong count

Per stack under `fullImage` @0.6, 957 stacks:

```
exact      809  84.5%     —
off by 1   109  11.4%   50.5% of all chip error
off by 2    26   2.7%   24.1%
off by 3     7   0.7%    9.7%
off by 4+    6   0.6%   15.7%
```

Direction is still lopsided — **206 undercounts to 77 overcounts**, a 2.7:1
ratio unchanged from the per-stack era even though the absolute numbers fell.

**The catastrophic tail has largely closed on its own.** It was 24 stacks off by
4–14 chips carrying a third of all chip error; under full-image it is **6 stacks
and 15.7%**. The off-by-one band is now the dominant share at 50.5%, which is a
boundary-precision problem — and the overlap sweep proves it is not recoverable
by tuning NMS.

### Where the error is, by stack height

Run `f370d26e`, per-chip miss rate rather than recall — the shape that
distinguishes causes:

```
band      chips   under-rate   off by -1   off by -2 or worse
1–2         228      0.88%          2          0
3–5         825      0.97%          8          0
6–10      2,101      1.43%         16          7
11–20     4,547      1.94%         37         19
21+         944      2.12%          4          5
```

**The per-chip miss rate climbs monotonically with stack height, 0.88% →
2.12%.** That is the signature of apparent size, not of a training gap: a
missing chip *type* gives a roughly constant per-chip failure probability
wherever it appears, while a rate that rises with height means chips getting
physically closer together in the frame. 11–20 stacks carry ~13px of chip band
in a 1600px frame.

**Off-by-2-or-worse appears only above 6 chips** — zero cases in the two short
bands, 31 above. An annotation-convention problem (a missed bottom chip, an
inconsistently labelled top rim) produces off-by-one everywhere and nothing
worse. Losing a *run* of consecutive chips is a resolution failure.

Value error remains concentrated in 3–20 chip stacks. Short stacks have the
worst rate but a small share of volume, and real photos rarely contain them.

## Tuned constants, and why

All in `count-pipeline.ts`. These were calibrated against real photos; changing
one without an eval run is guesswork.

| Constant | Value | Why |
| --- | --- | --- |
| `STACK_SEG_CONFIDENCE` | `0.6` | For `fullImage`, the current default mode. In the money-optimal band: 3.3% value error and +0.0% bias (the live run measured +0.01%), against 4.7% / -2.3% at 0.75. Exactness is 85.9% stacks and 68.8% images, within a point of the 0.70 peak — 0.70 wins marginally more perfect images, 0.60 does not under-report money. It was 0.75 under `perStack`, where 0.75 is correct: the two do not transfer, and under `fullImage` 0.75 is the worst of the six. |
| `DEFAULT_COUNT_MODE` | `fullImage` | Moved from `perStack` 2026-08-15, together with the threshold above — one decision, not two. |
| `STACK_TARGET_HEIGHT_FRAC` | `0.18` | Each stack crop is scaled so the box occupies this fraction of the canvas. Fixes short stacks falling under the detection threshold at native scale. |
| `STACK_SCALE_MAX` | `2.5` | Cap on that upscale, so short stacks do not blur into mush. |
| `STACK_SEG_OVERLAP` | `0.8` | **Swept 2026-08-17 — was the last unmeasured constant, and it is already optimal.** Higher = less suppression = more boxes. Plateau across 0.76–0.80, falling away both sides; 0.78 leads by 0.4pp which is inside noise. See the sweep below. |
| `LABEL_ATTEMPT_TIMEOUT_MS` | `30_000` | Per OCR attempt. Healthy latency is p50 6.9s / max 16.3s measured over 40 calls, so this is ~2x headroom. Was 25s. |
| `LABEL_TOTAL_BUDGET_MS` | `48_000` | Whole-stack retry budget, deadline-based. Exists because 3 × 25s + backoff = 78s exceeded the routes' own `maxDuration = 60`, so the third attempt could never return in production. |
| `COLOR_MATCH_SETS_VALUE` | `true` | Whether colour matching may set a denomination or only advise. Withholding was tried and measured worse — see Ruled out. |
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

**`STACK_SEG_OVERLAP` is now swept and stays at 0.8** — see the sweep below. It
is not the second route to this problem after all: loosening NMS does recover
suppressed chips, but it invents more than it recovers at every step.

**MOVED BEFORE FRAMING, 2026-08-17.** Until then `autoFit` ran *after* the
framing inference and affected counting only — which meant it could never help
the case it was built for. A close-up the framing detector returns no boxes for
never reaches the padding step at all; there is no box to pad around.

Measured on `20231125_135755.jpg`, a 1024×506 landscape close-up the detector
fails completely on (one 0.125-confidence box, on a green glass ornament, and
nothing on the three Triton stacks):

```
variant                  canvas       stack w   kept @0.75   top confidences
original               1024x 506         29%        0         0.13
height x2 (the cap)    1024x1012         29%        2         0.92 0.91
width x2               2048x 506         14%        0         —
both x2                2048x1012         14%        0         0.04
both x3                3072x1518        9.6%        3         0.90 0.89 0.80
both x4                4096x2024        7.2%        2         0.90 0.88 0.62
```

Three stacks found at 3× is the correct count. **The framing detector has the
same apparent-size sensitivity as the counter**, and the padding autoFit already
computes would have rescued 2 of 3 stacks had it run first. Both Roboflow models
are trained on 9:16 frames, so the canonicalisation belongs before any inference.

Note the curve is erratic rather than a clean threshold — 14% relative stack
width finds nothing while both 29% and 9.6% work — so do not tune a constant on
it. One photo.

**Effect on the labelled set: none.** `npm run eval:framing` over all 334 images,
padded and unpadded arms, returned identical verdicts, identical box counts and
an identical rule breakdown. 241 of 258 labelled images are already ≥9:16, so the
pad is a true no-op on them. The change is safe and inert here; its value is
entirely on photos the eval set does not contain.

**One coupling this exposed.** `MIN_BOX_AREA_FRAC` is a fraction of *image* area
and padding grows the area without changing any box, so judging it on the padded
frame tightens the filter by exactly the pad factor. It cost a real stack on two
labelled photos (5 boxes → 4) at padFactor 2. Both `detectStackBoxes` and
`/api/eval/framing` now divide the pad back out and measure boxes against the
content.

**SHIPPED 2026-08-16 as `autoFit`, ON by default: pad HEIGHT to 9:16.**

It took two wrong turns to get here, both worth recording. The first version
padded symmetrically against a median box-WIDTH target; it fixed one close-up
and made a second worse, and was reverted. Isolating aspect from scale showed
why — measured on the photo with a hand count of 25:

```
original 3:4          30       pad BOTH, same area   28
pad HEIGHT -> 9:16    25 exact pad WIDTH only        26
```

Growing the frame symmetrically by the same area barely moves anything. Only
HEIGHT does the work, because Roboflow fits to a square model input, so the LONG
EDGE sets the downscale and therefore chip THICKNESS in model pixels — and
thickness is the vertical quantity the counter segments. Box width is chip
diameter, the wrong axis. The second close-up went 33 -> 20 under height padding
while symmetric padding left it at 33.

Safe on what already works: 17 of 18 sampled labelled photos are already taller
than 9:16 (0.489-0.502 — the app's own capture shape), so it is a no-op on them.
The single exception at 0.750 was unchanged, error 0 before and after.

Landscape input is capped, not trusted: 16:9 would need its height tripled and
nothing in the eval set is landscape, so AUTOFIT_MAX_PAD_FACTOR bounds it at 2x
and such photos get part of the correction.

**`STACK_SEG_OVERLAP` was swept on 2026-08-17 and is NOT the second route to
this.** On one close-up, dropping it to 0.5 took 33 -> 17, which looked like a
lever. Measured across the whole labelled set it is not one: 0.8 is already the
optimum and every step away from it trades undercount for more overcount. It can
still rescue an individual over-counting close-up, but only by wrecking
everything else, so it is not a global fix. Note the second close-up gets WORSE
with padding (33 -> 35), but it has no hand count, so that comparison is
worthless until it does.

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

## The overlap sweep — settled 2026-08-17, 0.80 is right

`STACK_SEG_OVERLAP` had never been swept and was the last unmeasured constant.
It is now measured and it is already at its optimum. Full labelled set, 249
usable images, confidence held at 0.6:

```
thr    stacks exact   images exact   under   over    net    MAE
0.70          78.1%         56.2%     393     52   -341   0.475
0.76          83.2%         64.3%     257     67   -190   0.346
0.78          83.8%         65.5%     243     75   -168   0.339
0.80          83.4%         63.5%     224     97   -127   0.343   <- shipped
0.82          81.5%         61.0%     200    127    -73   0.349
0.84          77.1%         51.0%     179    206    +27   0.411
0.88          62.9%         31.3%     124    612   +488   0.785
```

A live run at 0.9 confirmed the top of the curve on real inference: **51.3%
stacks exact, undercount 206 → 73 but overcount 77 → 1,260.** Higher overlap
means LESS suppression; moving it up to fix undercounting is the wrong
direction.

**The valuable part is the shape, not the winner.** Undercount genuinely falls
as suppression loosens — 224 → 179 → 124 — so the missing chips *are* in the
candidate set, being suppressed. But overcount rises faster at every step: 97 →
206 → 612. There is no threshold that recovers a missed chip without inventing
more than it gains. Duplicate proposals and genuinely adjacent chips are not
separable by IoU at ~13px of chip band, so **the undercount cannot be tuned away
and is a resolution/training problem.**

### How the sweep works, and the trap in it

NMS runs server-side at Roboflow, so unlike confidence it cannot be filtered back
out of a response. `scripts/overlap-sweep.mjs` fetches the candidate set once per
image with suppression nearly off (`overlap: 0.99`) and replays NMS locally at
every threshold — one inference per image for the whole curve, Roboflow-only, and
it can step in 0.01 increments. The replay was validated against real fetches at
0.80: **5 of 5 images reproduced exactly.**

**The trap:** the probe returns boxes in the framing detector's order, not
left-to-right, while `expectedStacks` is left-to-right. The first version of the
sweep zipped them by index and produced a confident, entirely fictional curve —
0.80 at 40.5% stacks-exact against the real run's 84.5%. It was caught only
because a real anchor existed to disagree with it. This is the same index-zip
mistake that invented the "tall stacks are occluded" finding below. **Sort by
`box.x` before pairing, and always sweep against a value you have measured for
real.**

## `referenceMatch` — measured 2026-08-17, shipped 2026-08-20

Send each denomination's enrolled reference photo alongside the face crop, so the
label read can match on appearance instead of digits alone. `runChipCount({
referenceMatch: true })`, `--reference-match` on the eval. OFF by default.

**Why it was tried.** Of the 51 stacks OCR read confidently and got WRONG, 45 are
exact multiples of another denomination registered in the *same event* —
100→1000, 500→5000, 1000→500. The prompt already lists the allowed values, so the
model is not hallucinating numbers into noise; it is picking the wrong member of
a set it already knows. Knowing the set is evidently not enough.

**Full labelled set, against the `f370d26e` baseline:**

```
                         baseline    referenceMatch
denomination ex-gwy         89.4%          90.8%
end-to-end                  85.6%          87.3%
value accounted             86.0%          88.7%
totals exact                49.2%          50.8%
MAPE                        31.8%          29.8%
stack count exact           84.5%          84.6%    <- untouched, as expected

  ocr                 92.7%  n=673   92.5%  n=863
  colorName           87.2%  n=211   72.7%  n=33
  colorMatch          61.9%  n=63    72.1%  n=61
  abstentions           263             50
```

**The gain is not where the probe predicted.** A pre-flight probe
(`scripts/chip-identity-probe.mjs`) measured it on the stacks production already
got wrong and found 28 of 51 misreads fixed. The full run shows something larger:
**abstentions collapsed 263 → 50**, moving ~190 stacks up from the colour tiers
(85-88%) to the OCR tier, which held 92.5% on a base a third larger. Misread RATE
was flat — 65/863 against 49/673, both ~7.4% — so it converted abstentions into
answers without trading accuracy for them.

That is the opposite of what asking the model to *guess* did (46.9% correct, see
Ruled out). Given reference photos it does not have to read the digits at all.

**Counting is untouched**, 84.5% → 84.6% and identical count recall, which is the
correct signature: the option only changes the label read. Movement there would
mean something leaked.

**How it shipped, and why not the other way:** `/api/v1/count` took
`[{value, color_name}]` and no images, so before this there was nothing to
match against. The open question was enrolment (a reference photo registered
once per API key, reused across calls) vs. attaching it inline on every call.
Enrolment fits a casino's fixed chip set better and avoids re-paying the
upload on every request, but it means a new table, a new endpoint, and turning
a stateless call into a stateful one. **Inline per-call won**: each entry in
`denominations` can now carry an `image_base64` (or, in multipart, a sibling
`reference_image_<index>` file part) — see `PipelineChip.photo_b64` in
`count-pipeline.ts` and `/api/v1/count/route.ts`. `referenceMatch` on
`runChipCount` is set automatically when any denomination has one, so a caller
who never attaches a reference photo is byte-for-byte unaffected and pays
nothing extra. The internal route is untouched: `event_chips.photo_url` was
already enrolment, and still is — `loadReferenceBytes` reads whichever of
`photo_url` / `photo_b64` is present.

**Cost.** 4-5 extra images per stack roughly triples the label read: ~$0.0115
→ ~$0.030 per request. Real per-request when a caller opts in — there is no
global flag, so a caller who never sends reference images never pays it.

**Caveats that still apply:**
- **+1.4pp denomination is ~2x the measured noise band**, so probably real but
  not settled. Value accounted at +2.7pp is the stronger signal. One repeat run
  would confirm it.
- **The run took 3.6% gateway loss**, so read 90.8% ex-gateway rather than the
  raw 90.5%.
- Enrolment (register once, reuse across calls) is still worth revisiting if
  per-call re-upload turns out to be the friction point for fixed-chip-set
  customers — nothing here forecloses adding it later alongside the inline
  path.

**Do not read this as an argument for training an embedding model.** On
abstentions, in-context identity tied the colour tiers exactly (88.8% each in the
probe), so a trained embedding would largely reproduce a tier that already
exists. Its unique contribution is the misreads. Measured ceiling ~+3pp for weeks
of work plus a schema/enrolment change this shape avoided.

## `needsReview` precision — fixed 2026-08-20

`needsReview` (and `reviewReasons`) exists so a caller — or the `/eval` label
queue — knows which stacks to double-check instead of trusting every number.
Measured against stored run `818254dc` (258 images, post-`referenceMatch`,
query run directly over `eval_results.score` and `.raw` in Postgres, no
inference spent): **38.3% precision at 60.7% recall.** Firing on more than
60% of *correct* stacks is not a flag anyone can act on — value-errors.md
called this out as the reason its own suggested plausibility check "would make
the flag mean something for the first time."

**The fix: removed the `colour_conflicts_with_ocr` reason.** It fired when
OCR read a value but the model's colour name for that stack didn't match the
event's registered `color_name` for that value — flag-only, never touched
`value` or `count`. Measured in isolation: 170 stacks flagged, only 50
actually wrong — **29.4% precision**, worse than the 41.9% base wrong-rate of
the stacks it was drawn from. 157 of those 170 were flagged for *this reason
alone*, so removing it is the whole lever.

**Ruled out in the same pass: tightening it instead of removing it.**
Restricting the check to fire only when the seen colour name *uniquely*
resolves to a *different* specific registered denomination — ruling out
registry-vocabulary noise (a name that matches nothing, or that collides
across denominations) — barely moved precision, 29.4% -> 30.0%, while cutting
what it caught from 170 to 50. The miscalibration is not ambiguous naming; on
this data the model's colour perception is just less trustworthy than its own
digit read when the two disagree, full stop. Don't re-try a smarter version of
this check without new evidence.

**Result, whole-pipeline, same run:** removing it alone moved needsReview from
38.3%/60.7% to **50.9% precision / 41.7% recall** — real recall given up (81
newly-missed wrong stacks) for a flag that is now right about as often as it
is wrong, instead of wrong twice as often as it is right. `denomination_from_*`
(the tier-provenance reasons — colorName and colorMatch are always flagged)
and `uneven_chip_spacing`/`zero_chips_in_detected_stack`/
`count_floored_from_zero` (the counting-confidence gate, see
`COUNT_GAP_RATIO_MAX` above) were left untouched: the tier flags are an honest
"this wasn't read directly" rather than a claim of error, and the
counting-confidence signals were already measured at 86-96% precision when
they shipped.

**This is a different intervention from the value-errors.md plausibility
check.** That is a cross-stack, order-of-magnitude-outlier rule aimed at the
32-image catastrophic tail specifically, still unbuilt. This is a same-stack
precision fix to the flag that already exists. They compose — a future
plausibility rule would add reasons, not replace these.

## Ruled out — do not re-investigate

**"A lower confidence threshold just inside tall boxes would recover the
11-20/21+ undercount without the global threshold's overcounting cost."**
Measured offline against the `hybrid-probe-sweep.mjs` cache (227 images, no
inference): every height cutoff (160-220px) crossed with every tall-band
confidence (0.55-0.4) tried, all scored worse than uniform 0.6, and 21+ was
hit hardest — from 64.3% stacks-exact down to as low as 46.4%. Recall climbed
monotonically as the tall-band threshold dropped (98.1% -> 98.4%) while
accuracy fell, confirming the extra accepted detections in already-dense tall
stacks are disproportionately spurious over-segmentation, not recovered
chips — the same over-segmentation mechanism as the close-up upper-bound
problem above, just triggered by threshold instead of apparent size. The tall
bands are precision-starved, not recall-starved; this lever cannot help them.
`scripts/height-band-threshold-sweep.mjs` (`npm run eval:probe:heightband`)
is kept for testing other conditioning variables, but re-sweeping confidence
alone is not worth repeating.

**"Multi-scale ensembling — segment the same photo at two different `maxDim`
values and reconcile" would give two independent opinions to combine.**
It would not: probed the same image at maxDim 1600 vs. 2400 and vs. 3200,
identical per-stack counts every time (`/api/eval/count-probe`, two calls, no
eval run needed). Confirms the existing "resizing the whole image changes
nothing" finding above applies here too — Roboflow normalises to its own
input size regardless of what is sent, so two passes at different `maxDim`
are the same inference paid for twice, not two independent votes. The two
things that DO change what the model sees — padding (works only in the
close-up over-counting direction) and re-cropping (already ruled out below,
harmful every time it was tried) — do not have an untested variant left for
the undercounting direction either.

**"Chips sit at near-constant pitch, so a tall stack's count can be
cross-checked or corrected from `box height / pitch`, calibrated from other
stacks in the same photo."** Sound reasoning, measured badly wrong. Pitch
calibrated from moderately-sized stacks (segmentation count 5-10) has a real
but usable 13-15% coefficient of variation across stacks in the same photo —
short-stack calibration is much noisier (~30% CV) from box-height
quantisation, so this part holds. But applying it: on 186 stacks the
segmentation itself already called 11+ (labelled run `36152381`), a simple
ratio estimate (`round(height / mean_donor_pitch)`) scored 3.2% exact against
segmentation's own 73.1%, MAE 4.19 against 0.51 — segmentation was closer on
176 of 186 stacks, the geometric estimate on 7. A bias-corrected version
(`regr_slope`/`regr_intercept` fit across donors, to remove a suspected fixed
framing-box margin) did better in isolation — 18.2% exact — but still nowhere
close, and got noisier on MAE (6.66) because most photos have only 1-3 donor
stacks, too few to fit a 2-parameter line without the fit itself becoming the
dominant source of error. **The segmentation model's own count is already far
better evidence than anything recoverable from box geometry alone at this
photo count.** Do not revisit without a source of much lower-variance pitch
(e.g. a fixed physical calibration per chip type, not per-photo).

**"Reducing OCR abstentions is a real opportunity."** It is not, and this was
the second attempt. Probed 145 abstained stacks by re-asking the model for a
`bestGuess` alongside the usual abstention:

```
                              n     bestGuess   colour tier
colour tier baseline        145         —          85.5%
bestGuess                   145       46.9%          —
  at high confidence          0         —             —
  at medium                  47       63.8%        85.1%
  at low                     98       38.8%        85.7%
where the two disagree       79        5.1%        75.9%
```

The model returned **high confidence zero times** out of 145, and where its
guess disagrees with the colour tier the colour tier is right fifteen times more
often. Every policy loses: preferring the guess at medium-or-better costs 10
stacks, always taking it costs 56. The control held — 100% still omitted `value`,
so adding the ask did not relax the abstention rule.

**Abstentions cannot be recovered by asking the model to READ harder.** The
digits are not in the pixels. This also explains the earlier
native-resolution-crop result (70 fewer abstentions, 28 more misreads): asking
harder makes the model invent.

**They CAN be recovered by not asking it to read at all** — see `referenceMatch`
below, which took abstentions from 263 to 50 by showing the model the event's
registered chips and letting it match on appearance. Both results stand: the
conclusion above is about reading, and was over-generalised at the time to
"abstentions are dead". They were not; the question was wrong.

**"Colour matching should stop guessing and return the stack unvalued."** Sound
reasoning, measured worse, reverted. colorMatch is 8.7% of stacks at 64.6%, and
of the 30 images off by >50%, fourteen held a wrong colorMatch stack while zero
of the 128 exact images did. Withholding its guess:

```
images exact       49.6% -> 45.7%
within 10%         72.1% -> 65.5%
median error       0.15% -> 1.17%
blowups >50%          30 -> 38      <- rose
blowups >200%          9 -> 4       <- the one real gain
worst case          1486% -> 900%
MAPE               33.6% -> 24.4%   <- mean only, outlier-driven
```

The flaw was treating an unvalued stack as neutral. It is not: it makes the
total too LOW by that stack's entire value, which is as large a percentage error
as a wrong value. Moderate errors swap one-for-one and only the extreme tail
improves. Worth revisiting only as a **targeted** rule — withhold on tall stacks,
or on low Delta-E margin — never as a blanket policy. `colorMatchGuess` is on
every stack in the response either way, so a stored run can always show what it
would have said.

**"The eval set contains images that are too hard and should be pruned."** The
"hard" cases are gateway casualties, not hard photographs. Banding run
`bb687256` by end-to-end score:

```
band          cases   avg px/chip   avg chips   framing broken   % stacks lost to gateway
>= 90%          157          28.2          33         2                24%
70-90%           52          24.0          33         3                33%
50-70%           28          29.2          37         2                34%
< 50%            21          26.6          37         2                61%
```

Every marker of a genuinely difficult photo is **flat** — apparent chip size,
stack size, framing failures. The only column that moves is gateway loss. Also
note the set *is* real production data (mobile-app snapshots) and is already
narrower and easier than what a business customer's fixed overhead camera will
send. If a slice needs separating, use `tags` and report per stratum; the
`ignored_at` / `ignore_reason` mechanism already exists for genuinely
out-of-scope cases and holds 76 `illegal_layout` images.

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

### Status: SHIPPED as the default (now at 0.6, see the constants table)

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
| `segConfidence` | number | swept by `eval:sweep --thresholds` and `eval:probe` |
| `countMode` | `perStack` \| `fullImage` \| `hybrid` | `eval` and `eval:sweep` take `--count-mode` |
| `hybridMinCount` / `hybridMaxCount` / `hybridMaxConfidence` | number | the `hybrid` escalation trigger; `eval` takes `--hybrid-min-count` / `--hybrid-max-count` / `--hybrid-max-conf`. `hybridMaxCount` added 2026-08-20, defaults to uncapped (`HYBRID_MAX_STACK_COUNT = Infinity`) — see Open work #6 |
| `maxDim` | number | added 2026-08-16; `eval:probe --max-dim`. Swept and settled — see Ruled out |
| `autoFit` / `autoFitTarget` | boolean / ratio | pad height to a minimum aspect BEFORE framing and counting; ON by default. `eval` takes `--auto-fit` / `--autoFit` |
| `overlap` | number | added 2026-08-17 on `countFullImage` and `/api/eval/count-probe`; swept by `scripts/overlap-sweep.mjs`. Settled at 0.8 |
| `referenceMatch` | boolean | send reference photos (`photo_url` or `photo_b64`) with each label read; `eval` takes `--reference-match`. Shipped on `/api/v1/count`, triggered by an attached `image_base64` rather than exposed as a raw flag — see the section above |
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
| `hybridMaxCount` | number | to cap the `hybrid` band at 20, which is the untested narrower trigger |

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

Ordered by value. Each says what is known, what is missing, and what would
settle it.

### 1. Get hand counts for close-up photos — this unblocks four other items

The two photos that exposed the close-up failure live in the owner's Downloads
as `Untitled-1.jpg` and `Untitled-2.jpg`. Only the second has a real count (25).
**Do not estimate counts from a photo.** An eyeball count of the second said 18
when it was 25, and every conclusion drawn from it was wrong until the owner
corrected it — including a shipped default that had to be reverted the same day.

A dozen deliberately close-up photos, hand-counted, would settle items 6, 7 and
8 at once. It is also the start of fixing the monoculture, since the labelled set
contains no close-ups at all — and it is now the ONLY way to judge the
pad-before-framing change, which is measurably inert on everything currently
labelled.

### 2. The ~32 catastrophically wrong images — see `value-errors.md`

The biggest measured defect, and it has its own document now:
**[`value-errors.md`](./value-errors.md)**.

The short version: 32 images are off by more than 50% on the total against a
median error of 0.15%, **every one of them is a denomination error**, counting
alone never causes one, and no single tier is responsible — `colorName`,
`colorMatch` and `ocr` contribute ~15 wrong stacks each. 43 of the 46 wrong
stacks are off by 5× or more.

Two consequences for the roadmap below. **Counting work does not touch this** —
it moves 84.5% toward 90% without fixing one of these images. And the candidate
fix is not a better tier but a **cross-stack plausibility check**, since it is
the only intervention that catches all three at once.

### ~~3. One clean-gateway eval~~ — DONE 2026-08-17

Run `f370d26e`, 0.1% gateway loss. Denomination 89.4% ex-gateway, value
accounted 86.0%, counting 84.5%. The figures are in Current accuracy above.

The lasting change is that this can no longer silently go wrong: the harness
prints stacks lost to the gateway, shows a `⚠ DEGRADED RUN` banner above the
accuracy figures when loss exceeds 2%, and reports **denomination ex-gateway**,
computed only over stacks OCR actually answered. That figure holds still while
the gateway moves and is the one to compare across runs.

### 4. Gateway resilience — measured, partly fixed, one piece left

**What the failures actually are.** All 302 in run `bb687256` carried the same
error: `Gateway request failed: The operation was aborted due to timeout`. Not a
402, not credit. They were spread evenly across all 32 minutes of the run at
eval concurrency 2 — a steady ~30% of stacks, which at 3 attempts each means
~67% of individual attempts exceeded the 25s cap.

**But 25s was not too tight.** Measured over 40 real calls at the same
concurrency: p50 6.9s, p90 14.7s, **max 16.3s, and zero exceeded 25s**. The
gateway simply had a bad 32-minute stretch. Raising the cap would not have saved
those calls unless bad-period latency happened to land between 25s and the new
value.

**What was genuinely broken:** 3 attempts × 25s + backoff = 78s against the count
routes' own `maxDuration = 60`, so in production the third attempt could never
return — Vercel killed the function first. Now a deadline-based
`LABEL_TOTAL_BUDGET_MS = 48_000` with a 30s per-attempt cap, which fits.

**Still open:** when OCR ends `failed` even after retries, `colorMatch` is still
allowed to guess. Withholding unconditionally measured worse (see Ruled out), so
the shape to try is narrower — all stacks failed → `502 upstream_error`, not
billed; *some* failed → return the count with those stacks flagged, and consider
withholding only where the guess is most expensive (tall stacks, low Delta-E
margin).

### 5. Colour names — tooling built, ceiling measured at ~2pp

`snapByColorName` accepts a read name only when it identifies exactly ONE
denomination in the event, so a name shared by two is worth nothing to either.
Measured on `event_chips`: **18 of 135 events hold such a name, trapping 39
denominations.** The 58 eval stacks sitting on a trapped denomination scored
**63.8% on denomination against 86.1% for the rest — and `colorName` fired on
exactly ZERO of them.** That is the mechanism, not a correlation. Almost every
collision is a factor-of-ten pair (blue = 100/1000, white = 100/10000), so a
wrong pick costs an order of magnitude.

**The ceiling is low, and it is worth knowing before spending days here.** Taking
the name the model most often actually calls each denomination in stored runs —
a perfect oracle, unavailable to a human labeller — and requiring uniqueness:

```
stacks with a model-read colour name                       633
  read their denomination's most common name               556   87.8%
  would resolve CORRECTLY under a perfect registry         487   76.9%   <- ceiling
denominations whose most common name collides with another  39 of 255  (15%)
```

**76.9% is the best any registry can achieve**, hand-written or not, and 15% of
denominations are irreducible — the model calls two *different* denominations
the same thing. Rolled through the abstained population that is roughly +2pp
overall, and the estimate is optimistic because the modal name was derived from
the run it was scored against.

**Do not hand-label to human accuracy.** The target is not "what would a person
call this chip" but "what will the model say at count time" — a human writing
"burgundy" for a chip the model calls "Red" scores zero.

Built today, all reusable:

- `scripts/color-name-from-photo.mjs` names one **event** per call with every
  reference photo in the message, so names can be made mutually distinguishing —
  distinguishability is a property of the SET, and naming chips one at a time
  cannot guarantee it. Resolved 18 colliding events down to 3, preferring two
  different base names over a qualifier because a qualified name ("Navy") is one
  the count-time prompt will not produce.
- `scripts/color-name-fix.mjs --collisions-only` writes only the provably-safe
  class — a duplicated name is worth zero, so any non-colliding replacement is a
  strict improvement — leaving blanks and out-of-vocabulary names for a separate
  pass.
- `scripts/color-name-simulate.mjs` scores a proposed name set against a **stored
  run** with no `event_chips` write and no inference: `snapByColorName` is a pure
  function of (read name, registry), so it can be replayed exactly. This is how
  the collisions-only plan was found to be worth **+1 stack net, fix:break 3:2** —
  before writing anything.
- `/eval/colors` and `/api/eval/chip-colors` for reviewing and correcting by
  hand, with a guard that **rejects a rename that would create a collision** and
  warns on a name outside the model's vocabulary.

**The real unlock is not naming at all** — it is passing the event's registered
names into the OCR prompt as a *closed vocabulary*, so the read lands inside the
registry by construction. That also kills the separate finding that 157 of 657
read names (24%) matched nothing registered. It is a pipeline change and needs
its own eval.

### 6. `hybrid` is implemented, `hybridMaxCount` added 2026-08-20, still NOT shipped

Full-image, then a per-stack re-scan of stacks counting >= `hybridMinCount`.
Paired against full-image over 249 images / 937 stacks, it escalated 311 stacks
and fixed 44 while breaking 31, left 212 counts unchanged, and moved
money-weighted bias from +0.01% to +1.18% for a value-error change inside
noise. By height it wins +5.0pp on 11-20 and loses 5.6pp on 21+.

**`hybridMaxCount` now exists** (`runChipCount`, `/api/chips/count`, `eval`'s
`--hybrid-max-count`) — defaults to `HYBRID_MAX_STACK_COUNT = Infinity`, so
today's behaviour is unchanged until someone passes it. A Roboflow-only probe
sweep (`scripts/hybrid-probe-sweep.mjs` — see the header comment for why this
tool exists: it tries any trigger window offline against one cached per-image
probe, no OCR, no gateway) on 227 images / 844 stacks, capping at 20:

```
window                        stacks exact   value err   bias      11-20    21+
fullImage (current default)       86.1%         3.5%     +0.2%     75.4%   64.3%
hybrid  min=11 max=inf            87.9%         3.0%     +1.0%     81.3%   60.7%
hybrid  min=11 max=20             88.0%         2.9%     +1.0%     81.3%   64.3%   <- best on money
```

Capping at 20 keeps the full 11-20 gain AND fully recovers 21+ back to the
fullImage baseline — exactly the hypothesis above. **It does not fix the bias**
though: +1.0%, same as uncapped, both worse than fullImage's +0.2%. Whatever is
driving the overcount lives inside 11-20 itself, escalated identically by both
variants, not in 21+ as the original write-up implied.

This is Roboflow-only counting — no OCR, no gateway, so it says nothing about
value/denomination interaction or gateway health. **Still needs one real
`npm run eval -- --count-mode hybrid --hybrid-min-count 11 --hybrid-max-count 20`**
against the labelled set before this moves from "implemented" to "measured
end-to-end," per the pattern every other constant in this doc follows. Not run
yet as of this entry.

### 7. An input-quality gate, if you want to refuse rather than guess

Apparent chip size predicts count error strongly — stacks under 12px per chip
run 57% exact against 94% at 22+ — and it is computable at response time as box
height over the count produced. Refusing below 12px/chip would drop 7.8% of
stacks and lift the rest from 86.6% to 88.7%; below 14px, 20.1% refused for
90.6%. **But two thirds of refused stacks were actually correct**, and those are
STACK-level rates: an image fails if any of its ~3.7 stacks fails, so the
image-level rejection rate is materially higher and has never been computed.
Compute that before choosing a threshold.

Note OCR abstention is NOT a usable trigger for this: it predicts denomination
trouble, not counting trouble. One photo abstained on 4 of 5 stacks and counted
perfectly.

### 8. `autoFit` is unmeasured outside portrait phone photos

It pads height to 9:16 and is a no-op on 17 of 18 sampled labelled images
(0.489-0.502, the app's own shape); the one 0.750 exception was unchanged.
Landscape input is capped at `AUTOFIT_MAX_PAD_FACTOR` (2x) rather than trusted,
because a 16:9 frame would need its height tripled and nothing in the eval set
is landscape. A business customer's fixed overhead camera is exactly that case.

### 9. `labelModel` does not exist, and one script assumes it does

`scripts/model-ab.mjs` posts `labelModel` to `/api/chips/count`, which ignores
it. **Every A/B it has produced compared the same model against itself.** The
label model is hardcoded to `anthropic/claude-sonnet-4.6` in `readLabelOnce`.
Adding the option is the fix; until then do not trust that script.

### 10. Older counting work, still valid

- **Look at the 24 stacks off by 4-14 chips.** A third of chip error from 2.6%
  of stacks, only 4 of them zero-detects. Crops are rendered in
  `data/counting-fixes-2026-08-14/tail/` and `with-boxes/`. **Eval images — for
  looking at, never for training.**
- **Annotate large stacks.** 3-20 chip stacks carry 73% of value error. The
  dominant failure is off-by-one boundary precision, which is what more
  annotated stacks teach. Keep labelled eval images out via the `holdout` split.
- **Reduce OCR abstentions** (273 vs 25 misreads) without trading them for
  misreads. A crop/prompt problem, no retraining. The direction is a genuine
  trade: a native-resolution crop cut abstentions 260 -> 190 and doubled
  misreads 26 -> 54, losing on value because an abstention falls to a ~90% tier
  while a misread is simply wrong.
- **Measure the `needsReview` logic** on a clean run.
- **Per-stack confidence relaxation** — designed, simulated, never implemented,
  and probably obsolete: it existed to rescue the zero-detects that full-image
  already eliminated. Evaluate only if full-image is ever rejected.

Short stacks (1-2 chips) are the worst slice by rate but only 2.7% of chips and
14.5% of value error, and real photos rarely contain them. If that slice
matters, stage a shoot rather than waiting on real play.

## Outside the pipeline, but owed

Recorded here because there is no other handover document, not because it
belongs to the CV work.

**Eval harness.** Framing errors stopped failing a case on 2026-08-15 — an image
is judged on the stacks the detector matched, and the chip and value tallies
still charge the missed chips. Stored per-result scores are frozen at ingest and
a run PATCH only re-aggregates, so **pass rate is not comparable across that
date**; counting, denomination and value are. Because scores are frozen, a new
per-case metric only appears on runs made after it was added.

**Harness bugs fixed 2026-08-17 — all three had corrupted stored results.**

- **`ocrFailed` was never printed.** The summary showed `ocrWrong` and
  `ocrAbstained` only, so a run that lost a third of its stacks to the gateway
  read as a run with mediocre denomination accuracy. Five consecutive runs were
  interpreted that way. Now: stacks lost, a `⚠ DEGRADED RUN` banner above the
  accuracy figures when loss exceeds 2%, and `denomination.exGateway`.
- **Unknown flags were silently dropped.** `--autoFit false` was not a flag the
  harness had, so run `aae72120` is stored with the note "autoFit off" having run
  with autoFit fully ON for all 258 images — 32 minutes and ~$3 producing a
  record that contradicts itself. Unknown flags now abort.
- **`--notes` discarded the machine record.** It was
  `notes: flag('notes') ?? autoNotes`, so passing notes threw away the override
  list *and* the working-tree-dirty marker. **This is why every run from
  2026-08-14 to 08-16 stores `git_sha = e7d60c68`, a commit that predates
  `fullImage` mode by two days.** Those runs' code state is unrecoverable from
  the database. Now both are kept.

**Two measurement traps worth remembering**, both of which produced confident
false findings today before being caught:

- **Index-zip alignment.** `expectedStacks` is left-to-right; the probe returns
  boxes in detector order. Pairing them by index gave a fully plausible overlap
  curve showing 0.80 at 40.5% stacks-exact against the real run's 84.5%. Sort by
  `box.x`. The same mistake previously invented the "tall stacks are occluded"
  finding.
- **Sweep against a real anchor.** Both fictional results above were caught only
  because a real measured value existed to disagree with them. An offline sweep
  with no anchor is a hypothesis, not a measurement.

**Portal.** Three things:

- `/api/playground` accepts uploads and **has no rate limiter** — it was removed
  deliberately on 2026-08-16, so the endpoint is a free unauthenticated counting
  API for anyone who finds it. The only ceiling is the demo org's monthly quota
  in Postgres, which is real but shared: one visitor can drain the month.
  `src/lib/rate-limit.ts` is intact and unused. Keep that org's quota at a
  number you are willing to lose, and put the limiter back before the page gets
  traffic worth abusing.
- The redesigned console's **Overview, API keys and Usage pages have never been
  rendered with the sidebar against real data** — they need a session, and the
  work was done without one. Usage is the one to check first: its charts and
  meters were re-tuned for the new light theme unseen.
- The docs sidebar's **active-section highlight is unverified**. The browser
  pane used for checking runs no animation frames and fires no scroll events for
  programmatic scrolls, so neither the observer nor the scroll handler could be
  observed there. The initial measure is confirmed correct. Scroll the docs page
  once in a real browser.

**Repo hygiene.** `backend/data/` is ~11MB of eval images and probe caches and is
NOT gitignored, and `.DS_Store` files sit at the repo root and in `backend/`. One
`git add -A` commits all of it.
