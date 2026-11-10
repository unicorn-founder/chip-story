# The catastrophic totals

Code paths here (`src/…`, `scripts/…`, `npm run …`) are relative to `apps/backend/`.

Why about one photo in eight comes back with a total that is not slightly wrong
but *wildly* wrong, and what would actually fix it.

Separate from `pipeline.md` because it is a different problem with a different
cause and a different fix. That document tracks how accurate the pipeline is on
average; this one is about the tail, which is what decides whether the product
can be sold to anyone who reconciles against cash.

Numbers are from run `f370d26e`, 2026-08-17 — the first clean-gateway
measurement (0.1% loss), 258 images.

## The distribution is bimodal, and the average hides it

```
exact          49.2%
within 1%      56.6%
within 5%      64.7%
within 10%     72.1%
median error    0.15%
> 50% off      32 images
> 200% off      9 images   (worst: 1,486%)
```

**Half of all images are essentially perfect and about an eighth are broken.**
There is very little in between. That shape is why the two obvious headline
metrics both mislead:

- **"49.2% exact"** understates it badly. It fails an image for one miscounted
  chip in a hundred, which no customer would notice or care about.
- **"MAPE 31.8%"** overstates it. It is a mean, so a single 1,486% image drags
  the figure for all 258.

Quote the median and the tail separately. They are measuring different
populations.

## Every catastrophic total is a denomination error

Classifying all 32 images above 50%:

```
cause                images   avg error   worst   gateway losses
both denom + count       16        278%   1486%        0
DENOMINATION only        16        158%    900%        0
counting only             0           —       —        —
suspect label             0           —       —        —
```

Three things follow, and the third is the important one.

**There are no bad apples to remove.** Zero of the 32 are mislabelled and zero
are gateway casualties. Every one is the pipeline genuinely failing on a
legitimate photograph. Deleting them from the eval set would remove 32 real
defects that customers will still hit — see the ruled-out entry in
`pipeline.md` for the same conclusion reached from a different angle.

**Counting alone never causes a catastrophic total.** Not once. Miscounting a
stack by one or two chips moves a total by a few percent. Getting a denomination
wrong moves it by an order of magnitude.

**So counting work does not touch this problem.** The undercounting thread —
the height-band signature, the `STACK_SEG_OVERLAP` sweep, the training question
— is real and worth doing, and it moves 84.5% stacks-exact toward 90%. It does
not fix a single one of these 32 images. For a product that returns money,
denomination is the axis that can embarrass you and counting mostly adds noise
around the right answer.

## No single tier is responsible

Wrong stacks *within the 32 blowup images*, by the tier that decided them:

| tier | wrong stacks | chips misvalued | value error | over / under | **≥5× off** |
| --- | --- | --- | --- | --- | --- |
| `colorName` | 15 | 134 | 2,896,100 | 11 / 4 | 14 |
| `colorMatch` | 16 | 260 | 2,725,100 | 10 / 5 | 15 |
| `ocr` | 15 | 156 | 597,800 | 6 / 9 | 14 |

Almost perfectly even. **Fixing any one tier removes at best a third of the
tail**, which is why none of the tier-level work already on the roadmap —
closed-vocabulary colour reads, the naming corrections, OCR prompt tuning —
solves this on its own.

Note the tier MIX is not fixed. Under `referenceMatch` the OCR tier absorbs ~190
stacks that previously fell to colour (abstentions 263 → 50), so these
proportions describe the shipped configuration and would need re-measuring under
any change that moves work between tiers.

Two patterns *do* cut across all three:

**43 of the 46 wrong stacks are off by 5× or more.** These are not near misses.
A 500 read as 5,000, a 1,000 read as 100. That single fact is the whole
explanation for a bimodal distribution: a denomination error is either absent or
order-of-magnitude, so a total is either right or ruined.

**The colour tiers overvalue; OCR undervalues.** `colorName` 11 over / 4 under,
`colorMatch` 10 over / 5 under, `ocr` 6 over / 9 under. Overvaluing is the
dangerous direction — reporting more money than is on the table. It is also why
OCR's mistakes are an order of magnitude cheaper in money terms (597,800 against
2.9M and 2.7M): a misread lands on a *nearby* denomination because it is
confusing digits, while a colour mistake can land anywhere in the registry.

## The fix is a plausibility check, not a better tier — built, then reverted, 2026-08-21

**The two candidate signals below (100x neighbours, 80% of photo total) did
NOT hold up when measured. A narrower rule found by testing DID work as a
precision signal (50-51.5%) — but it turned out to be a no-op in the current
pipeline for a structural reason, not a measurement one. See "What actually
got measured" after the methodology section before re-attempting any of
this.**

Every stack is currently valued **in isolation**. The tiers look at one crop,
one colour, one registry lookup. But the pipeline holds information that no
per-stack decision uses:

- the other stacks in the same photograph
- the event's full registered denomination set
- how much of the total one stack is claiming

An order-of-magnitude outlier is detectable from those without knowing which
tier got it wrong. A stack valued 100× its neighbours, or one stack accounting
for 80% of a photo's total, is suspicious regardless of whether OCR misread it,
a colour name collided, or Delta-E guessed. **This is the only intervention on
the list that addresses all three tiers at once**, precisely because it does not
care which one failed.

It need not change the value. Flagging is enough, and arguably better: an
honest "check this stack" beats a silently wrong total, and the response surface
already exists (`needsReview`, `reviewReasons`, `degraded`, `colorMatchGuess`).

**And a flag composes with the one intervention measured to help.**
`referenceMatch` (see `pipeline.md`) fixed 28 of 51 confident misreads by showing
the model the event's registered chips, but costs ~3x the label read if left on
for every stack. A plausibility flag turns it into a targeted second opinion: the
check spots the order-of-magnitude outlier, and only that stack pays for a
reference-photo re-read. The two were measured independently and neither has been
tried in combination — that combination is the cheapest credible route to
shrinking this tail.

The catch is that `needsReview` currently runs **83.0% recall at 35.3%
precision** — it fires on so much that it cannot be acted on. A rule that fires
on roughly 46 stacks and is usually right would make the flag mean something for
the first time.

### How to test it without spending anything

The same way the colour-name plan was tested: **replay it against a stored run.**
A plausibility rule is a pure function of the per-stack values in one image, all
of which are recorded in `score->'stacks'` and `raw->'debug'`. So a candidate
rule can be scored offline — no inference, no `event_chips` write, no eval run —
by counting:

- how many of the 32 blowup images it catches
- how many *correct* stacks it would flag (the false-alarm cost)
- what the resulting `needsReview` precision would be

`scripts/color-name-simulate.mjs` is the working example of this pattern. Build
the same shape for the rule before implementing it in the pipeline.

**Validate against a real anchor.** Two offline analyses during this
investigation produced confident, entirely fictional results, and both were
caught only because a real measured value existed to disagree with them. See the
harness notes in `pipeline.md`.

### What actually got measured

Tested directly against `eval_results.score->'stacks'` for stored run
`36152381` (fullImage, 241 labelled images, 878 stacks in multi-stack photos,
84 of them wrong) — no inference, exactly the offline-replay pattern above.

**Both signals this section originally proposed were wrong, or too weak to
use alone:**

- **"One stack accounting for 80%+ of the photo total"** — real chip photos
  routinely have one dominant high-value stack and it is usually correct.
  `share >= 0.90` caught wrong stacks at only 12.5% precision (2 of 16); `>=
  0.95` was 16.7% (1 of 6). Not usable.
- **"Value has a registered 10x/0.1x sibling"** as a standalone signal — 9.7%
  precision (51 of 528). Most stacks whose value happens to have a confusable
  sibling registered are read correctly, so the sibling alone says almost
  nothing. Combining it with the other signals did not help either — see the
  comment at `PLAUSIBILITY_MIN_RATIO` in `count-pipeline.ts` for the full
  cross-tabulation.
- **"100x its neighbours"** — closer, but the real lever turned out to be
  *which tier* the stack came from, not the ratio alone.

**What worked: ratio to the smallest OTHER stack in the same photo, restricted
to `colorName`/`colorMatch`-sourced stacks — never `ocr`.**

```
                 ratio >= 15   ratio >= 50   ratio >= 100
precision           32.4%         51.5%         65.0%
recall (of non-ocr
  wrong stacks)      51.1%         37.8%         28.9%
n flagged             71            33            20
```

On `ocr`-sourced stacks the identical ratio test is actively harmful: at
`ratio >= 100` it is wrong 0 of 20. A confidently OCR-read stack being an
extreme value outlier next to a small stack is normal — real registries span
100 to 100,000+ — so ratio alone only becomes informative on the two
lower-confidence fallback tiers, where an extreme outlier compounds with an
already-uncertain read.

**Built at `ratio >= 50`, then reverted the same day.** Implemented as
`value_outlier_in_photo` in `reviewReasons`, flag-only. Confirmed live on a
fresh run (`bf669d8c`, same 241 images): 50.0% precision (15 of 30 flagged),
essentially matching the 51.5% predicted from the offline replay — the signal
itself is real and reproduces.

**Why it was reverted: it is a structural no-op, not a bad signal.** This rule
only ever fires on `colorName`/`colorMatch`-sourced stacks — and those two
tiers are **already unconditionally flagged** by the existing
`if (source !== 'ocr') reviewReasons.push(...)` rule, regardless of this
check. `needsReview` was already `true` for 100% of the stacks this rule could
possibly touch, before this rule ever ran. Adding a second `reviewReasons`
entry to an already-flagged stack cannot move `needsReview`'s own precision or
recall — which is the only thing the eval harness measures — no matter how
good the underlying signal is. The run confirmed this: aggregate flag
precision/recall moved only by run-to-run OCR noise, not by this change.

**What the signal is actually good for, and is not yet built:** ranking
*within* the already-flagged population, which the binary flag cannot express.
Flagged colorName stacks are wrong 41.2% of the time against an 11.1% base
rate for colorName overall; flagged colorMatch stacks are wrong 61.5% against
a 35.6% base rate. That is a real, sharp risk signal — it just needs a
consumer that isn't `needsReview`. The concrete shape, still open: use it as
the trigger for **a targeted `referenceMatch` re-read** (the "cheapest
credible route to shrinking this tail" paragraph above) — spend the extra
reference-photo label-read call only on the stacks this flags, rather than
surfacing a reason nothing acts on. Nothing currently consumes it either way;
the rule itself is reverted out of `count-pipeline.ts` as of this entry.

**If this is revisited:** either (a) build the targeted re-read as the actual
consumer, since that is where the measured precision has somewhere to go, or
(b) find a version of the ratio rule that also says something about
`ocr`-sourced stacks — those are NOT already-flagged, so a working signal
there would move `needsReview` for real. Ratio-alone was measured actively
harmful on `ocr` (0 of 20 wrong at the same threshold); a different rule would
be needed, untested.

## What this does not cover

- **Why the individual reads are wrong.** This document says the errors are
  order-of-magnitude and spread across tiers; it does not say why a specific
  chip was misread. Nobody has yet opened the 32 images one at a time and looked
  at the crops. That is still the highest-information hour available.
- **Whether the tail is worse in production.** The eval set is a monoculture of
  centred phone captures, and narrower than what a business customer's fixed
  overhead camera will send. The 1-in-8 rate is a floor for that segment, not a
  forecast.
