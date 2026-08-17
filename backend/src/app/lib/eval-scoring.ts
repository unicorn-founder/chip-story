// app/lib/eval-scoring.ts
//
// Scoring for the eval harness. Pure — no I/O, no env, no Supabase — so the
// same code scores a run whether it was driven from the browser or the CLI,
// and so a stored `eval_results.raw` can be re-scored later without re-running
// inference.
//
// WHY PER-STACK. The pipeline has three independent failure modes that a
// single PASS/FAIL on the image total silently merges:
//
//   1. FRAMING       — the stack detector found the wrong number of stacks.
//   2. COUNTING      — per-stack segmentation returned the wrong chip count.
//   3. DENOMINATION  — OCR (or a colour fallback) put the wrong value on a stack.
//
// Total value is count × value summed over stacks, so a count that reads two
// chips high on a 1,000 stack and a denomination read as 500 instead of 1,000
// can cancel out exactly. Aggregate denomination tallies have the same defect:
// two stacks that swap values leave the tally identical. Scoring per stack —
// and reporting each stage separately — is what makes an error attributable to
// the thing that has to change to fix it.
//
// The other number that matters is at the bottom: SILENT errors. The pipeline
// flags uncertain stacks `needsReview`, and a wrong-but-flagged result costs an
// operator a few seconds while a wrong-but-unflagged one goes out as fact. Those
// are not the same defect and are not fixed the same way, so they are counted
// separately rather than folded into one accuracy figure.

/** Per-stack pipeline output. Shape of one `debug` entry from the count route,
 *  which is why the eval always requests `debug: true`. */
export interface PipelineDebugStack {
    stackId: number;
    box: { x: number; y: number; width: number; height: number };
    count: number;
    /** What Claude actually read, before snapping to a registered denomination.
     *  Null means it declined to read a value — an abstention, not an error. */
    rawValue: number | null;
    colorName: string | null;
    value: number | null;
    source: 'ocr' | 'colorName' | 'colorMatch' | null;
    /** 'read' | 'abstained' | 'failed'. Absent on results stored before the
     *  distinction existed, where a failure was indistinguishable from an
     *  abstention — treat missing as unknown, never as 'abstained'. */
    ocrStatus?: 'read' | 'abstained' | 'failed';
    needsReview: boolean;
    cropDataUrl?: string;
}

export interface PipelineResult {
    total: number;
    count: number;
    stackCount: number;
    denominations: { value: number; count: number }[];
    debug?: PipelineDebugStack[];
}

export interface ExpectedStack {
    /** Null = the stack's denomination is genuinely unreadable in the photo, so
     *  the pipeline is not expected to resolve one either. */
    value: number | null;
    count: number;
}

export interface ExpectedCase {
    stacks: ExpectedStack[] | null;
    denoms: { value: number; count: number }[];
    totalChips: number | null;
    totalValue: number | null;
}

export type DenomSource = 'ocr' | 'colorName' | 'colorMatch' | 'unresolved';

export interface StackComparison {
    index: number;
    expected: ExpectedStack | null;
    actual: {
        count: number;
        value: number | null;
        source: 'ocr' | 'colorName' | 'colorMatch' | null;
        needsReview: boolean;
        rawValue: number | null;
    } | null;
    countOk: boolean | null;
    valueOk: boolean | null;
    ok: boolean;
}

/**
 * Chip-level accuracy for one image.
 *
 * The reason this exists alongside the per-stack figures: an image passes only
 * if EVERY stack is exactly right, so with four stacks a per-stack accuracy of
 * 70% compounds to a pass rate near 25% — which reads as catastrophic when the
 * pipeline is in fact usually off by one chip on one stack. Counting chips
 * instead of images separates "how often is it perfect" from "how wrong is it
 * when it isn't", and only the second tells you where to spend effort.
 *
 * Per stack: matched = min(expected, actual), over = actual − matched,
 * under = expected − matched. A stack the detector missed entirely contributes
 * ALL its chips to `under`, and a hallucinated stack contributes all of its to
 * `over` — a framing failure genuinely means those chips were not counted, and
 * excluding them would let a dropped stack read as perfect counting.
 */
export interface ChipTally {
    /** Chips in ground truth. The denominator that matters. */
    expected: number;
    /** Chips the pipeline reported. */
    detected: number;
    /** Chips present in both, per stack. */
    matched: number;
    /** Counted but not there. */
    over: number;
    /** There but not counted. */
    under: number;
    /** Matched chips sitting in a stack whose denomination was also right. */
    denomCorrect: number;
    /** Expected value on the table, and how much of it was correctly accounted
     *  for. Money-weighted because a miscounted 5,000 chip costs ten times a
     *  miscounted 500 — chip-equal metrics hide that entirely. */
    valueExpected: number;
    valueCorrect: number;
}

export interface ChipRates {
    /** matched / expected — of the chips really there, how many were counted. */
    countRecall: number | null;
    /** matched / detected — of the chips counted, how many were real. */
    countPrecision: number | null;
    /** denomCorrect / matched — given we counted it, was the value right. */
    denomGivenCounted: number | null;
    /** denomCorrect / expected — counted AND valued right. The honest headline.
     *  Note the identity: endToEnd = countRecall × denomGivenCounted, so a drop
     *  here always decomposes into exactly one of the two factors. */
    endToEnd: number | null;
    /** valueCorrect / valueExpected — the same idea weighted by money. */
    valueAccuracy: number | null;
    underRate: number | null;
    overRate: number | null;
}

export function chipRates(t: ChipTally): ChipRates {
    const r = (num: number, den: number) => (den > 0 ? num / den : null);
    return {
        countRecall: r(t.matched, t.expected),
        countPrecision: r(t.matched, t.detected),
        denomGivenCounted: r(t.denomCorrect, t.matched),
        endToEnd: r(t.denomCorrect, t.expected),
        valueAccuracy: r(t.valueCorrect, t.valueExpected),
        underRate: r(t.under, t.expected),
        overRate: r(t.over, t.expected),
    };
}

export function emptyTally(): ChipTally {
    return {
        expected: 0, detected: 0, matched: 0, over: 0, under: 0,
        denomCorrect: 0, valueExpected: 0, valueCorrect: 0,
    };
}

export function addTally(a: ChipTally, b: ChipTally): ChipTally {
    return {
        expected: a.expected + b.expected,
        detected: a.detected + b.detected,
        matched: a.matched + b.matched,
        over: a.over + b.over,
        under: a.under + b.under,
        denomCorrect: a.denomCorrect + b.denomCorrect,
        valueExpected: a.valueExpected + b.valueExpected,
        valueCorrect: a.valueCorrect + b.valueCorrect,
    };
}

/** Which stage broke, per image. Mutually exclusive, so the buckets sum to the
 *  image count and can be read as a breakdown of where the losses come from.
 *
 *  `framing` no longer means FAILED — since 2026-08-15 those cases pass (see
 *  `pass` in scoreCase). It now means "framing dropped or invented a stack, and
 *  everything the pipeline was given it got right". Such an image can still be
 *  missing a fifth of its chips, so it must not be labelled `clean`. */
export type FailureBucket = 'clean' | 'countOnly' | 'denomOnly' | 'both' | 'framing';

export interface CaseScore {
    pass: boolean;
    /** Set when expected and actual stack counts disagree: stacks are then
     *  zipped by index, which is only meaningful if the missing stack is at the
     *  end. Per-stack numbers from such a case are indicative, not exact. */
    alignmentDegraded: boolean;

    /** Chip-level accuracy. Null when the case was labelled at denomination
     *  level only — there is no per-stack attribution to count chips against. */
    chips: (ChipTally & ChipRates) | null;
    /** Which stage broke. Null for denomination-level labels. */
    bucket: FailureBucket | null;

    framing: {
        expectedStacks: number | null;
        actualStacks: number;
        delta: number | null;
        ok: boolean | null;
    };

    counting: {
        stacksScored: number;
        stacksExact: number;
        /** Summed |expected − actual| chips over aligned stacks. */
        chipAbsError: number;
        stacksWithin1: number;
        totalChips: { expected: number; actual: number; ok: boolean; absError: number } | null;
    };

    denomination: {
        stacksScored: number;
        stacksExact: number;
        /** n and correct per resolution tier — which tier is failing is the
         *  whole point, since they are fixed in different places. */
        bySource: Record<DenomSource, { n: number; correct: number }>;
        /** OCR read a number and it was wrong. The costly OCR failure: the
         *  prompt's instruction to omit when unsure exists to convert these
         *  into abstentions. */
        ocrWrong: number;
        /** OCR declined to read. Cheap — a lower tier picks it up flagged. */
        ocrAbstained: number;
        /** OCR never ran: gateway or provider error. NOT the model being
         *  careful — the denomination fell to colour matching because the
         *  primary path was down. Folding these into `ocrAbstained` is what let
         *  a billing outage read as a well-behaved pipeline. */
        ocrFailed: number;
        /** Denomination over the stacks whose OCR call returned. The figure to
         *  compare across runs: unlike `stacksExact` it does not move when the
         *  gateway does. Absent on pre-2026-08-17 stored scores. */
        exGateway?: {
            stacksScored: number;
            stacksExact: number;
            chipsScored: number;
            chipsExact: number;
        };
    };

    value: {
        expected: number | null;
        actual: number;
        ok: boolean | null;
        absError: number | null;
        /** Absolute percentage error against the expected total. */
        absPctError: number | null;
    };

    /** needsReview as a detector for its own pipeline's errors. */
    flags: {
        wrongFlagged: number;
        wrongUnflagged: number;
        rightFlagged: number;
        rightUnflagged: number;
        /** The case total is wrong and NOTHING was flagged — the operator gets
         *  a confident wrong number with no prompt to check it. */
        silentCaseError: boolean;
    };

    stacks: StackComparison[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Roll per-stack ground truth up into denomination tallies and totals.
 *  Stacks whose value is null contribute chips but no value, mirroring how the
 *  pipeline treats an unresolved stack. */
export function rollUpStacks(stacks: ExpectedStack[]): {
    denoms: { value: number; count: number }[];
    totalChips: number;
    totalValue: number;
} {
    const byValue = new Map<number, number>();
    let totalChips = 0;
    let totalValue = 0;
    for (const s of stacks) {
        const count = Number(s.count) || 0;
        totalChips += count;
        if (s.value == null) continue;
        totalValue += s.value * count;
        byValue.set(s.value, (byValue.get(s.value) ?? 0) + count);
    }
    const denoms = [...byValue.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.value - a.value);
    return { denoms, totalChips, totalValue };
}

/** Build a complete expectation from however a case was labelled. Per-stack
 *  labels win: aggregates are recomputed from them so the two can never drift
 *  apart in storage. */
export function normalizeExpected(row: {
    expected_stacks?: ExpectedStack[] | null;
    expected_denoms?: { value: number; count: number }[] | null;
    expected_total_chips?: number | null;
    expected_total_value?: number | null;
}): ExpectedCase {
    const stacks = row.expected_stacks ?? null;
    if (stacks && stacks.length) {
        const up = rollUpStacks(stacks);
        return { stacks, denoms: up.denoms, totalChips: up.totalChips, totalValue: up.totalValue };
    }
    const denoms = row.expected_denoms ?? [];
    return {
        stacks: null,
        denoms,
        totalChips: row.expected_total_chips ?? (denoms.length ? sum(denoms.map((d) => d.count)) : null),
        totalValue:
            row.expected_total_value ??
            (denoms.length ? sum(denoms.map((d) => d.value * d.count)) : null),
    };
}

function emptyBySource(): Record<DenomSource, { n: number; correct: number }> {
    return {
        ocr: { n: 0, correct: 0 },
        colorName: { n: 0, correct: 0 },
        colorMatch: { n: 0, correct: 0 },
        unresolved: { n: 0, correct: 0 },
    };
}

/**
 * Pair expected stacks with detected ones, allowing gaps on either side.
 *
 * Both sequences run left-to-right over the same physical row, so a valid
 * pairing is ORDER-PRESERVING — this is sequence alignment, not assignment.
 *
 * Zipping by index was wrong in a specific and expensive way: insert one
 * phantom stack at the front and every subsequent pair is shifted, so a real
 * stack of 12 gets compared against its neighbour and the last real stack falls
 * off the end entirely. One spurious box then manufactures both a large
 * over-count and a large under-count out of nothing. Measured on the eval set,
 * that artefact accounted for 91 of 213 "invented" chips — 43% of a headline
 * number, produced by the scorer rather than the pipeline.
 *
 * Cost is dominated by chip difference, with a small penalty for a denomination
 * mismatch to break ties sensibly; a gap costs the gapped stack's chips plus one,
 * so matching is preferred whenever it is defensible.
 *
 * NOTE ON BIAS: for length-mismatched images this returns the MINIMUM-error
 * pairing, which is the most favourable reading available. It replaces an
 * arbitrary pairing that could be arbitrarily unfavourable. Those cases are
 * flagged `alignmentDegraded` and bucketed as `framing` so they can be excluded
 * rather than silently believed.
 */
export function alignStacks(
    exp: readonly ExpectedStack[],
    act: readonly { count: number; value: number | null }[]
): { e: number | null; a: number | null }[] {
    const nE = exp.length;
    const nA = act.length;
    if (!nE && !nA) return [];

    const dp: number[][] = Array.from({ length: nE + 1 }, () => new Array(nA + 1).fill(Infinity));
    const back: number[][] = Array.from({ length: nE + 1 }, () => new Array(nA + 1).fill(1));
    dp[nE][nA] = 0;

    for (let i = nE; i >= 0; i--) {
        for (let j = nA; j >= 0; j--) {
            if (i === nE && j === nA) continue;
            let best = Infinity;
            let move = 1;
            if (i < nE && j < nA) {
                const c =
                    Math.abs(exp[i].count - act[j].count) +
                    (exp[i].value === act[j].value ? 0 : 0.5) +
                    dp[i + 1][j + 1];
                if (c < best) { best = c; move = 0; }
            }
            if (i < nE) {
                const c = exp[i].count + 1 + dp[i + 1][j];
                if (c < best) { best = c; move = 1; }
            }
            if (j < nA) {
                const c = act[j].count + 1 + dp[i][j + 1];
                if (c < best) { best = c; move = 2; }
            }
            dp[i][j] = best;
            back[i][j] = move;
        }
    }

    const pairs: { e: number | null; a: number | null }[] = [];
    let i = 0;
    let j = 0;
    while (i < nE || j < nA) {
        const move = i < nE && j < nA ? back[i][j] : i < nE ? 1 : 2;
        if (move === 0) { pairs.push({ e: i, a: j }); i++; j++; }
        else if (move === 1) { pairs.push({ e: i, a: null }); i++; }
        else { pairs.push({ e: null, a: j }); j++; }
    }
    return pairs;
}

export function scoreCase(expected: ExpectedCase, actual: PipelineResult): CaseScore {
    // Left-to-right by box centre. The labelling UI presents stacks in this
    // order, so index i of the expectation is index i here.
    const actualStacks = [...(actual.debug ?? [])].sort((a, b) => a.box.x - b.box.x);

    const expStacks = expected.stacks;
    const nExp = expStacks?.length ?? null;
    const nAct = actual.stackCount;

    const framing = {
        expectedStacks: nExp,
        actualStacks: nAct,
        delta: nExp == null ? null : nAct - nExp,
        ok: nExp == null ? null : nAct === nExp,
    };

    const comparisons: StackComparison[] = [];
    const bySource = emptyBySource();
    let stacksCountExact = 0;
    let stacksWithin1 = 0;
    let chipAbsError = 0;
    let stacksValueExact = 0;
    let stacksScoredCount = 0;
    let stacksScoredValue = 0;
    let ocrWrong = 0;
    let ocrAbstained = 0;
    let ocrFailed = 0;
    // Denomination restricted to stacks whose OCR call returned at all — see the
    // note where these are incremented.
    let denomScoredExGateway = 0;
    let denomExactExGateway = 0;
    let chipsScoredExGateway = 0;
    let chipsExactExGateway = 0;
    let wrongFlagged = 0;
    let wrongUnflagged = 0;
    let rightFlagged = 0;
    let rightUnflagged = 0;

    const tally = emptyTally();
    let framingBroke = false;

    if (expStacks) {
        // Order-preserving alignment with gaps, not an index zip — see
        // alignStacks. When the counts match this reduces to the index zip.
        const pairs = alignStacks(expStacks, actualStacks);
        for (let i = 0; i < pairs.length; i++) {
            const e = pairs[i].e == null ? null : expStacks[pairs[i].e!];
            const a = pairs[i].a == null ? null : actualStacks[pairs[i].a!];

            const actualView = a
                ? {
                      count: a.count,
                      value: a.value,
                      source: a.source,
                      needsReview: a.needsReview,
                      rawValue: a.rawValue,
                  }
                : null;

            if (!e || !a) {
                // An unmatched stack is a framing failure, and the per-STACK
                // metrics deliberately skip it — charging one defect to three
                // stages would triple-count it in the attribution view.
                //
                // The per-CHIP tally must not skip it. A stack the detector
                // never saw means its chips genuinely went uncounted, and
                // omitting them would let a dropped stack read as flawless
                // counting accuracy.
                framingBroke = true;
                if (e) {
                    tally.expected += e.count;
                    tally.under += e.count;
                    if (e.value != null) tally.valueExpected += e.value * e.count;
                }
                if (a) {
                    tally.detected += a.count;
                    tally.over += a.count;
                }
                comparisons.push({
                    index: i,
                    expected: e,
                    actual: actualView,
                    countOk: null,
                    valueOk: null,
                    ok: false,
                });
                continue;
            }

            const countOk = a.count === e.count;
            const valueOk = a.value === e.value;
            const err = Math.abs(a.count - e.count);

            const matched = Math.min(e.count, a.count);
            tally.expected += e.count;
            tally.detected += a.count;
            tally.matched += matched;
            tally.over += Math.max(0, a.count - e.count);
            tally.under += Math.max(0, e.count - a.count);
            if (valueOk) tally.denomCorrect += matched;
            if (e.value != null) {
                tally.valueExpected += e.value * e.count;
                // Only chips that were both counted and correctly valued can
                // count as money correctly accounted for.
                if (valueOk) tally.valueCorrect += e.value * matched;
            }

            stacksScoredCount++;
            stacksScoredValue++;
            chipAbsError += err;
            if (countOk) stacksCountExact++;
            if (err <= 1) stacksWithin1++;
            if (valueOk) stacksValueExact++;

            const tier: DenomSource = a.source ?? 'unresolved';
            bySource[tier].n++;
            if (valueOk) bySource[tier].correct++;

            if (a.source === 'ocr' && !valueOk) ocrWrong++;
            // Only count a genuine abstention as one. A missing ocrStatus is
            // pre-distinction data, where the two were already conflated.
            if (a.ocrStatus === 'failed') ocrFailed++;
            else if (a.ocrStatus === 'abstained') ocrAbstained++;
            else if (a.ocrStatus == null && a.rawValue == null) ocrAbstained++;

            /**
             * Denomination among the stacks the GATEWAY DID NOT EAT.
             *
             * A stack whose OCR call failed never reached the primary path: it
             * fell to colour matching, which measures the fallback tier rather
             * than the pipeline. Folding those into one headline is what made
             * five consecutive runs unreadable — run bb687256 reported 84.7%
             * denomination, but 90.3% across the 639 stacks that actually got a
             * reply, the difference being 298 timeouts and nothing else.
             *
             * This figure is comparable across runs regardless of gateway mood,
             * which is the point: an outage should cost latency and money, not
             * the ability to measure.
             */
            if (a.ocrStatus !== 'failed') {
                denomScoredExGateway++;
                chipsScoredExGateway += e.count;
                if (valueOk) {
                    denomExactExGateway++;
                    chipsExactExGateway += e.count;
                }
            }

            const stackOk = countOk && valueOk;
            if (stackOk) {
                if (a.needsReview) rightFlagged++;
                else rightUnflagged++;
            } else {
                if (a.needsReview) wrongFlagged++;
                else wrongUnflagged++;
            }

            comparisons.push({ index: i, expected: e, actual: actualView, countOk, valueOk, ok: stackOk });
        }
    }
    // No else. A denomination-level case has no per-stack attribution, so it
    // contributes nothing to `bySource` or the OCR counters. Recording tier
    // USAGE from such a case would land in the same denominator as tier
    // ACCURACY and drag every rate toward zero — n would grow while `correct`
    // could not, so a tier that never missed would still report 50%.

    const totalChips =
        expected.totalChips == null
            ? null
            : {
                  expected: expected.totalChips,
                  actual: actual.count,
                  ok: actual.count === expected.totalChips,
                  absError: Math.abs(actual.count - expected.totalChips),
              };

    const valueOkOverall = expected.totalValue == null ? null : actual.total === expected.totalValue;
    const valueAbsErr = expected.totalValue == null ? null : Math.abs(actual.total - expected.totalValue);

    // Denomination tallies must match too, so that two stacks swapping values
    // — which leaves the total identical — still fails the case.
    const actDenoms = new Map<number, number>();
    for (const d of actual.denominations ?? []) actDenoms.set(d.value, d.count);
    let denomsMatch = true;
    for (const d of expected.denoms) {
        if ((actDenoms.get(d.value) ?? 0) !== d.count) denomsMatch = false;
    }
    for (const [v, c] of actDenoms) {
        if (!expected.denoms.some((d) => d.value === v) && c !== 0) denomsMatch = false;
    }

    // Stacks framing actually matched to a label. Unmatched ones were pushed
    // with countOk/valueOk null, so this is the subset the counting and
    // denomination stages were genuinely given a chance at.
    const matched = comparisons.filter((c) => c.countOk !== null);

    /**
     * FRAMING IS NOT A FAILURE HERE (changed 2026-08-15).
     *
     * A framing miss used to fail the case three times over: `framing.ok` was
     * false, the missed stack's chips made `totalChips.ok` false, and its
     * denominations made `denomsMatch` false. So one detector defect sank the
     * pass rate and hid whether counting and denomination did their jobs on the
     * stacks that WERE found — which is what a counting-mode comparison needs
     * to see, since framing is identical across the arms.
     *
     * When framing breaks, the case is now judged on the matched stacks alone.
     * The defect is still fully reported: `framing` carries expected vs actual
     * stack counts and the direction, `alignmentDegraded` is set, and the
     * aggregate's framing block gives the rate. Nothing is hidden — it is
     * simply no longer charged to counting.
     *
     * READ THE PASS RATE ACCORDINGLY. A missed stack means chips genuinely went
     * uncounted and the product returned a wrong total, so a framing-broken
     * image passing here does NOT mean the user got the right answer. The chip
     * and value tallies deliberately keep charging those chips as `under` (see
     * the unmatched branch above), so every metric except `pass` still counts
     * the damage.
     */
    const pass = framingBroke
        ? matched.every((c) => c.ok)
        : (totalChips ? totalChips.ok : true) &&
          (valueOkOverall ?? true) &&
          denomsMatch &&
          (expStacks ? comparisons.every((c) => c.ok) : true);

    const caseWrong = !pass;
    const anyFlagged = actualStacks.some((s) => s.needsReview);

    // Which stage broke, over the matched stacks. Computed from the comparisons
    // rather than `tally` because the tally deliberately charges an unmatched
    // stack's chips as under/over — correct for chip accounting, but it would
    // relabel every framing miss as a counting failure here.
    //
    // `framing` still wins the label when framing broke and the matched stacks
    // came back clean, because 'clean' on such an image is a falsehood: a
    // dropped stack can take 22% of the image's chips with it while every stack
    // that survived is counted perfectly. The bucket is an attribution of what
    // broke, not a verdict — these cases still PASS (see `pass` above). When
    // matched stacks ALSO broke, the counting/denomination attribution wins,
    // because that defect is real and independently fixable.
    const countWrong = matched.some((c) => c.countOk === false);
    const denomWrong = matched.some((c) => c.valueOk === false);
    const bucket: FailureBucket | null = !expStacks
        ? null
        : countWrong && denomWrong ? 'both'
        : countWrong ? 'countOnly'
        : denomWrong ? 'denomOnly'
        : framingBroke ? 'framing'
        : 'clean';

    return {
        pass,
        alignmentDegraded: nExp != null && nExp !== actualStacks.length,
        chips: expStacks ? { ...tally, ...chipRates(tally) } : null,
        bucket,
        framing,
        counting: {
            stacksScored: stacksScoredCount,
            stacksExact: stacksCountExact,
            chipAbsError,
            stacksWithin1,
            totalChips,
        },
        denomination: {
            stacksScored: stacksScoredValue,
            stacksExact: stacksValueExact,
            bySource,
            ocrWrong,
            ocrAbstained,
            ocrFailed,
            /** Gateway-independent denomination. Compare THIS across runs. */
            exGateway: {
                stacksScored: denomScoredExGateway,
                stacksExact: denomExactExGateway,
                chipsScored: chipsScoredExGateway,
                chipsExact: chipsExactExGateway,
            },
        },
        value: {
            expected: expected.totalValue,
            actual: actual.total,
            ok: valueOkOverall,
            absError: valueAbsErr,
            absPctError:
                expected.totalValue == null || expected.totalValue === 0
                    ? null
                    : (Math.abs(actual.total - expected.totalValue) / expected.totalValue) * 100,
        },
        flags: {
            wrongFlagged,
            wrongUnflagged,
            rightFlagged,
            rightUnflagged,
            silentCaseError: caseWrong && !anyFlagged,
        },
        stacks: comparisons,
    };
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

export interface ScoredResult {
    caseId: string;
    repeatIndex: number;
    ok: boolean;
    score?: CaseScore | null;
    durationMs?: number | null;
    /** Its case was taken out of the eval — see eval_cases.ignored_at. Dropped
     *  from every figure, but counted and broken down by reason so the
     *  exclusion travels with the numbers instead of disappearing. */
    ignored?: boolean;
    ignoreReason?: string | null;
    /** How the case's ground truth was produced. `ai_confirmed` means the label
     *  was saved unchanged from pipeline output, so its counting expectation IS
     *  the pipeline's count and can only agree with it — see `independent`
     *  in RunMetrics. */
    labelSource?: string | null;
}

export interface RunMetrics {
    cases: {
        total: number;
        /** Ran AND scored — the denominator under every rate below. */
        ran: number;
        errored: number;
        /** Ran fine but the case has no ground truth yet. Deliberately excluded
         *  from every rate: counting an unjudged image as a pass would report
         *  accuracy the suite has not measured. */
        unscored: number;
        /** Taken out of the eval, with a reason. Excluded from `total` as well
         *  as from every rate — but never from view. */
        ignored: number;
    };
    /** Ignored results by reason. Reported wherever the metrics are, so a
     *  shrinking denominator is always visible next to the score it flatters. */
    ignoredByReason: Record<string, number>;
    /** Fraction of scored runs (case × repeat) that passed outright. A strict
     *  measure — every stack must be right — so it compounds: four stacks at
     *  90% each pass together only 66% of the time. Read `chips` for how wrong
     *  the failures actually are. */
    passRate: number | null;
    /** Share of this run's results that have ground truth. A pass rate over 4%
     *  of the images is a very different claim from one over all of them. */
    labelCoverage: number | null;

    /** Chip-level accuracy, pooled over every chip in every scored image. The
     *  product-facing number: of all the chips on all the tables, how many did
     *  we get right. */
    chips: (ChipTally & ChipRates) | null;
    /** The same rates averaged per image instead of pooled, so a 50-chip photo
     *  does not outweigh a 6-chip one. Over ALL labelled images — compare it
     *  against `chips`, never against `independent.chips`, or the difference
     *  conflates pooling with population.
     *
     *  `images` is the number of images that contributed chips at all, which is
     *  usually FEWER than `cases.ran`: denomination-level labels carry no
     *  per-stack attribution and so contribute nothing here. */
    chipsMacro: {
        images: number;
        endToEnd: number | null;
        countRecall: number | null;
        denomGivenCounted: number | null;
        valueAccuracy: number | null;
    };
    /**
     * The same pooled figures over INDEPENDENTLY labelled cases only —
     * everything except `ai_confirmed`, where the label was saved unchanged from
     * pipeline output and its counting expectation is therefore the pipeline's
     * own count. Those cases cannot register a counting error by construction,
     * so they pull the headline up for free. When this diverges from `chips`,
     * trust this one.
     *
     * `chips` is null when NO case was independently labelled. Consumers must
     * branch on `excluded` rather than on `chips` being non-null: a run where
     * every label is self-graded is the case this field exists to warn about,
     * and testing `chips && excluded > 0` silences the warning precisely then.
     */
    independent: {
        images: number;
        excluded: number;
        chips: (ChipTally & ChipRates) | null;
        /** Per-image mean over the SAME population as `chips`, so a pooled-vs-
         *  macro comparison isn't secretly also a population comparison. */
        macroEndToEnd: number | null;
    };
    /** Mutually exclusive failure attribution per image; sums to the image
     *  count. Says where to spend effort far more directly than any rate. */
    breakdown: Record<FailureBucket, number>;
    framing: { scored: number; exact: number; rate: number | null; over: number; under: number };
    counting: {
        stacksScored: number;
        stackExactRate: number | null;
        stackWithin1Rate: number | null;
        chipMae: number | null;
        totalChipsExactRate: number | null;
    };
    denomination: {
        stacksScored: number;
        stackExactRate: number | null;
        bySource: Record<DenomSource, { n: number; correct: number; rate: number | null }>;
        ocrWrong: number;
        ocrAbstained: number;
        ocrFailed: number;
        /** Share of attempted stacks the gateway lost. Above ~0.05 and
         *  `stackExactRate` is measuring the outage, not the pipeline. */
        gatewayLossRate: number | null;
        /** THE denomination figure to compare across runs — computed only over
         *  stacks whose OCR call returned, so it holds still while the gateway
         *  moves. */
        exGateway: {
            stacksScored: number;
            stackExactRate: number | null;
            chipsScored: number;
            chipExactRate: number | null;
        };
    };
    value: { scored: number; exactRate: number | null; mape: number | null };
    flags: {
        wrongFlagged: number;
        wrongUnflagged: number;
        rightFlagged: number;
        rightUnflagged: number;
        /** Of the stacks that were wrong, how many did needsReview catch. */
        recall: number | null;
        /** Of the stacks flagged, how many were actually wrong. */
        precision: number | null;
        silentCaseErrors: number;
        silentCaseErrorRate: number | null;
    };
    stability: {
        /** Cases run more than once whose repeats did not all agree. With a
         *  non-deterministic OCR step this is the floor on how small a real
         *  change the suite can resolve — if it is not ~0, a one-or-two-case
         *  movement between runs is noise, not signal. */
        repeatedCases: number;
        unstableCases: number;
        unstableCaseIds: string[];
    };
    durationMsTotal: number;
}

const rate = (num: number, den: number): number | null => (den > 0 ? num / den : null);
const mean = (xs: number[]): number | null => (xs.length ? sum(xs) / xs.length : null);

export function aggregate(all: ScoredResult[]): RunMetrics {
    // Ignored results come out first and are counted separately. Everything
    // below is over what remains.
    const ignoredResults = all.filter((r) => r.ignored);
    const results = all.filter((r) => !r.ignored);
    const ignoredByReason: Record<string, number> = {};
    for (const r of ignoredResults) {
        const k = r.ignoreReason ?? 'unspecified';
        ignoredByReason[k] = (ignoredByReason[k] ?? 0) + 1;
    }

    const scored = results.filter((r) => r.ok && r.score);
    const errored = results.filter((r) => !r.ok);
    const unscored = results.filter((r) => r.ok && !r.score);

    let framingScored = 0, framingExact = 0, framingOver = 0, framingUnder = 0;
    let stacksCount = 0, stacksCountExact = 0, stacksWithin1 = 0, chipAbsError = 0;
    let totalChipsScored = 0, totalChipsExact = 0;
    let stacksValue = 0, stacksValueExact = 0;
    const bySource = emptyBySource();
    let ocrWrong = 0, ocrAbstained = 0, ocrFailed = 0;
    let exGatewayStacks = 0, exGatewayExact = 0, exGatewayChips = 0, exGatewayChipsExact = 0;
    let valueScored = 0, valueExact = 0;
    const pctErrors: number[] = [];
    let wrongFlagged = 0, wrongUnflagged = 0, rightFlagged = 0, rightUnflagged = 0;
    let silentCaseErrors = 0;
    let passes = 0;

    let pooled = emptyTally();
    let independentPooled = emptyTally();
    let independentImages = 0, dependentImages = 0;
    const macro = { e2e: [] as number[], recall: [] as number[], denom: [] as number[], value: [] as number[] };
    const independentMacro: number[] = [];
    const breakdown: Record<FailureBucket, number> = {
        clean: 0, countOnly: 0, denomOnly: 0, both: 0, framing: 0,
    };

    for (const r of scored) {
        const s = r.score!;
        if (s.pass) passes++;
        if (s.flags.silentCaseError) silentCaseErrors++;
        if (s.bucket) breakdown[s.bucket]++;

        if (s.chips) {
            pooled = addTally(pooled, s.chips);
            if (s.chips.endToEnd != null) macro.e2e.push(s.chips.endToEnd);
            if (s.chips.countRecall != null) macro.recall.push(s.chips.countRecall);
            if (s.chips.denomGivenCounted != null) macro.denom.push(s.chips.denomGivenCounted);
            if (s.chips.valueAccuracy != null) macro.value.push(s.chips.valueAccuracy);

            if (r.labelSource === 'ai_confirmed') {
                dependentImages++;
            } else {
                independentImages++;
                independentPooled = addTally(independentPooled, s.chips);
                // Same population as independentPooled, so pooled-vs-macro
                // stays a pooling comparison and nothing else.
                if (s.chips.endToEnd != null) independentMacro.push(s.chips.endToEnd);
            }
        }

        if (s.framing.ok != null) {
            framingScored++;
            if (s.framing.ok) framingExact++;
            else if ((s.framing.delta ?? 0) > 0) framingOver++;
            else framingUnder++;
        }

        stacksCount += s.counting.stacksScored;
        stacksCountExact += s.counting.stacksExact;
        stacksWithin1 += s.counting.stacksWithin1;
        chipAbsError += s.counting.chipAbsError;
        if (s.counting.totalChips) {
            totalChipsScored++;
            if (s.counting.totalChips.ok) totalChipsExact++;
        }

        stacksValue += s.denomination.stacksScored;
        stacksValueExact += s.denomination.stacksExact;
        for (const k of Object.keys(bySource) as DenomSource[]) {
            bySource[k].n += s.denomination.bySource[k].n;
            bySource[k].correct += s.denomination.bySource[k].correct;
        }
        ocrWrong += s.denomination.ocrWrong;
        ocrAbstained += s.denomination.ocrAbstained;
        ocrFailed += s.denomination.ocrFailed ?? 0;
        // Optional so a stored score written before 2026-08-17 still aggregates;
        // those runs simply contribute nothing to the gateway-independent figure.
        exGatewayStacks += s.denomination.exGateway?.stacksScored ?? 0;
        exGatewayExact += s.denomination.exGateway?.stacksExact ?? 0;
        exGatewayChips += s.denomination.exGateway?.chipsScored ?? 0;
        exGatewayChipsExact += s.denomination.exGateway?.chipsExact ?? 0;

        if (s.value.ok != null) {
            valueScored++;
            if (s.value.ok) valueExact++;
            if (s.value.absPctError != null) pctErrors.push(s.value.absPctError);
        }

        wrongFlagged += s.flags.wrongFlagged;
        wrongUnflagged += s.flags.wrongUnflagged;
        rightFlagged += s.flags.rightFlagged;
        rightUnflagged += s.flags.rightUnflagged;
    }

    // Stability: a case whose repeats disagree with each other.
    const byCase = new Map<string, boolean[]>();
    for (const r of scored) {
        const arr = byCase.get(r.caseId) ?? [];
        arr.push(!!r.score?.pass);
        byCase.set(r.caseId, arr);
    }
    const repeated = [...byCase.entries()].filter(([, v]) => v.length > 1);
    const unstable = repeated.filter(([, v]) => v.some(Boolean) && v.some((x) => !x));

    return {
        cases: {
            total: results.length,
            ran: scored.length,
            errored: errored.length,
            unscored: unscored.length,
            ignored: ignoredResults.length,
        },
        ignoredByReason,
        passRate: rate(passes, scored.length),
        labelCoverage: rate(scored.length, scored.length + unscored.length),
        chips: pooled.expected > 0 ? { ...pooled, ...chipRates(pooled) } : null,
        chipsMacro: {
            images: macro.e2e.length,
            endToEnd: mean(macro.e2e),
            countRecall: mean(macro.recall),
            denomGivenCounted: mean(macro.denom),
            valueAccuracy: mean(macro.value),
        },
        independent: {
            images: independentImages,
            excluded: dependentImages,
            chips: independentPooled.expected > 0
                ? { ...independentPooled, ...chipRates(independentPooled) }
                : null,
            macroEndToEnd: mean(independentMacro),
        },
        breakdown,
        framing: {
            scored: framingScored,
            exact: framingExact,
            rate: rate(framingExact, framingScored),
            over: framingOver,
            under: framingUnder,
        },
        counting: {
            stacksScored: stacksCount,
            stackExactRate: rate(stacksCountExact, stacksCount),
            stackWithin1Rate: rate(stacksWithin1, stacksCount),
            chipMae: stacksCount > 0 ? chipAbsError / stacksCount : null,
            totalChipsExactRate: rate(totalChipsExact, totalChipsScored),
        },
        denomination: {
            stacksScored: stacksValue,
            stackExactRate: rate(stacksValueExact, stacksValue),
            bySource: {
                ocr: { ...bySource.ocr, rate: rate(bySource.ocr.correct, bySource.ocr.n) },
                colorName: { ...bySource.colorName, rate: rate(bySource.colorName.correct, bySource.colorName.n) },
                colorMatch: { ...bySource.colorMatch, rate: rate(bySource.colorMatch.correct, bySource.colorMatch.n) },
                unresolved: { ...bySource.unresolved, rate: rate(bySource.unresolved.correct, bySource.unresolved.n) },
            },
            ocrWrong,
            ocrAbstained,
            ocrFailed,
            gatewayLossRate: rate(ocrFailed, ocrFailed + exGatewayStacks),
            exGateway: {
                stacksScored: exGatewayStacks,
                stackExactRate: rate(exGatewayExact, exGatewayStacks),
                chipsScored: exGatewayChips,
                chipExactRate: rate(exGatewayChipsExact, exGatewayChips),
            },
        },
        value: {
            scored: valueScored,
            exactRate: rate(valueExact, valueScored),
            mape: pctErrors.length ? sum(pctErrors) / pctErrors.length : null,
        },
        flags: {
            wrongFlagged,
            wrongUnflagged,
            rightFlagged,
            rightUnflagged,
            recall: rate(wrongFlagged, wrongFlagged + wrongUnflagged),
            precision: rate(wrongFlagged, wrongFlagged + rightFlagged),
            silentCaseErrors,
            silentCaseErrorRate: rate(silentCaseErrors, scored.length),
        },
        stability: {
            repeatedCases: repeated.length,
            unstableCases: unstable.length,
            unstableCaseIds: unstable.map(([id]) => id),
        },
        durationMsTotal: sum(results.map((r) => r.durationMs ?? 0)),
    };
}
