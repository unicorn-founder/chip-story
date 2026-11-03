// app/lib/eval-cases.ts
//
// Row shape, serialisation and ground-truth normalisation for eval_cases.
// Lives here rather than in the route because the runs endpoint and the CLI
// both need to read cases in the same shape, and a route module may only
// export HTTP handlers and route config.
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { rollUpStacks, ExpectedStack } from '@/app/lib/eval-scoring';

export const SPLITS = ['regression', 'representative', 'holdout'] as const;
export const LABEL_SOURCES = ['manual', 'ai_confirmed', 'ai_corrected'] as const;

/**
 * Why an image may be taken out of the eval.
 *
 * Every entry is a form of "this is not a valid input" or "no human can
 * establish ground truth here". There is deliberately no option meaning "too
 * hard" or "the model did badly" — a blurry, angled, glare-covered photo of
 * real chips is precisely the signal the suite exists to capture, and letting
 * it be excluded would turn accuracy into whatever number you wanted.
 */
export const IGNORE_REASONS = [
    { id: 'not_chip_photo', label: 'Not a chip photo', hint: 'Wrong subject entirely — nothing to count.' },
    { id: 'unreadable', label: 'No ground truth possible', hint: 'A human cannot count it either: occluded, too dark, cut off.' },
    {
        id: 'illegal_layout',
        label: 'Illegal stack layout',
        hint: 'Not a single row of side-by-side stacks — the public API should REJECT this, and the framing eval checks that it does.',
    },
    { id: 'duplicate', label: 'Duplicate', hint: 'The same photo is already in the set.' },
    { id: 'other', label: 'Other', hint: 'Requires a note explaining why.' },
] as const;

export type IgnoreReason = (typeof IGNORE_REASONS)[number]['id'];

export const CASE_COLUMNS =
    'id, event_id, image_path, image_url, label, notes, expected_stacks, expected_denoms, ' +
    'expected_total_chips, expected_total_value, label_source, split, tags, labeled_at, ' +
    'source_snapshot_id, ignored_at, ignore_reason, ignore_note, created_at, updated_at';

export interface CaseRow {
    id: string;
    event_id: string;
    image_path: string;
    image_url: string;
    label: string | null;
    notes: string | null;
    expected_stacks: ExpectedStack[] | null;
    expected_denoms: { value: number; count: number }[] | null;
    expected_total_chips: number | null;
    expected_total_value: number | null;
    label_source: string;
    split: string;
    tags: string[] | null;
    labeled_at: string | null;
    source_snapshot_id: string | null;
    ignored_at: string | null;
    ignore_reason: IgnoreReason | null;
    ignore_note: string | null;
    created_at: string;
    updated_at: string;
}

/**
 * Does this case carry ground truth?
 *
 * Load-bearing, not cosmetic. An unlabelled case normalises to an expectation
 * of all nulls, and every check in scoreCase is written to skip what it was not
 * given — so scoring one would return `pass: true` and quietly report the
 * pipeline as perfect on images nobody has judged. Unlabelled results are
 * stored unscored instead, and excluded from every rate.
 */
export function isLabeled(r: {
    labeled_at?: string | null;
    expected_stacks?: ExpectedStack[] | null;
    expected_denoms?: { value: number; count: number }[] | null;
}): boolean {
    if (r.labeled_at) return true;
    if (r.expected_stacks && r.expected_stacks.length) return true;
    return !!(r.expected_denoms && r.expected_denoms.length);
}

export interface EvalCase {
    id: string;
    eventId: string;
    eventName: string | null;
    imagePath: string;
    imageUrl: string;
    label: string | null;
    notes: string | null;
    expectedStacks: ExpectedStack[] | null;
    expectedDenoms: { value: number; count: number }[];
    expectedTotalChips: number | null;
    expectedTotalValue: number | null;
    labelSource: string;
    split: string;
    tags: string[];
    labeled: boolean;
    labeledAt: string | null;
    sourceSnapshotId: string | null;
    ignored: boolean;
    ignoredAt: string | null;
    ignoreReason: IgnoreReason | null;
    ignoreNote: string | null;
    createdAt: string;
    updatedAt: string;
}

export function serializeCase(r: CaseRow, eventName: string | null): EvalCase {
    return {
        id: r.id,
        eventId: r.event_id,
        eventName,
        imagePath: r.image_path,
        imageUrl: r.image_url,
        label: r.label,
        notes: r.notes,
        expectedStacks: r.expected_stacks,
        expectedDenoms: r.expected_denoms ?? [],
        expectedTotalChips: r.expected_total_chips,
        expectedTotalValue: r.expected_total_value,
        labelSource: r.label_source,
        split: r.split,
        tags: r.tags ?? [],
        labeled: isLabeled(r),
        labeledAt: r.labeled_at,
        sourceSnapshotId: r.source_snapshot_id,
        ignored: !!r.ignored_at,
        ignoredAt: r.ignored_at,
        ignoreReason: r.ignore_reason,
        ignoreNote: r.ignore_note,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
    };
}

export async function withEventNames(rows: CaseRow[]): Promise<EvalCase[]> {
    const supabase = getSupabaseAdmin();
    const ids = [...new Set(rows.map((r) => r.event_id).filter(Boolean))];
    const names: Record<string, string> = {};
    if (ids.length) {
        const { data } = await supabase.from('events').select('id, name').in('id', ids);
        for (const e of data ?? []) names[e.id] = e.name;
    }
    return rows.map((r) => serializeCase(r, names[r.event_id] ?? null));
}

/**
 * Normalise whatever the caller sent into the stored ground-truth columns.
 *
 * Per-stack labels win outright: the aggregates are recomputed from them rather
 * than trusted from the request, so `expected_denoms` can never disagree with
 * `expected_stacks` in storage.
 *
 * Sending neither produces an UNLABELLED case — `labeled_at` null and every
 * expectation column empty. That is the normal state of a freshly imported
 * image: it can be run, and its raw output stored, before anyone has judged it.
 */
export function buildExpected(body: {
    stacks?: { value: number | null; count: number }[] | null;
    denoms?: { value: number; count: number }[] | null;
    totalChips?: number | null;
    totalValue?: number | null;
}) {
    const stacks =
        Array.isArray(body.stacks) && body.stacks.length
            ? body.stacks.map((s) => ({
                  value: s.value == null || Number(s.value) === 0 ? null : Number(s.value),
                  count: Math.max(0, Math.round(Number(s.count) || 0)),
              }))
            : null;

    if (stacks) {
        const up = rollUpStacks(stacks);
        return {
            expected_stacks: stacks,
            expected_denoms: up.denoms,
            expected_total_chips: up.totalChips,
            expected_total_value: up.totalValue,
            labeled_at: new Date().toISOString(),
        };
    }

    // Merge repeated values rather than storing them as separate rows. The
    // denomination editor lets you add two rows for the same value, and the
    // scorer compares expectation against a pipeline tally that is keyed by
    // value — so [{500,3},{500,2}] could never match a correct result of
    // {500: 5}, failing an exactly-right image AND recording it as a silent
    // error. rollUpStacks already canonicalises the per-stack path this way.
    const merged = new Map<number, number>();
    for (const d of body.denoms ?? []) {
        if (!d || d.value == null || d.count == null) continue;
        const value = Number(d.value);
        const count = Math.max(0, Math.round(Number(d.count) || 0));
        merged.set(value, (merged.get(value) ?? 0) + count);
    }
    const denoms = [...merged.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.value - a.value);

    if (!denoms.length) {
        return {
            expected_stacks: null,
            expected_denoms: [],
            expected_total_chips: null,
            expected_total_value: null,
            labeled_at: null,
        };
    }

    return {
        expected_stacks: null,
        expected_denoms: denoms,
        expected_total_chips:
            body.totalChips != null ? Number(body.totalChips) : denoms.reduce((t, d) => t + d.count, 0),
        expected_total_value:
            body.totalValue != null
                ? Number(body.totalValue)
                : denoms.reduce((t, d) => t + d.value * d.count, 0),
        labeled_at: new Date().toISOString(),
    };
}
