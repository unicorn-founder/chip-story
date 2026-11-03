// One run: its results, and the aggregate it finishes with.
//
// PATCH recomputes `metrics` from the run's stored eval_results rather than
// accumulating as results arrive, so finishing is idempotent and a run whose
// scoring rules changed can be re-finished without re-running inference.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { CASE_COLUMNS, CaseRow, isLabeled } from '@/app/lib/eval-cases';
import {
    aggregate,
    normalizeExpected,
    scoreCase,
    CaseScore,
    PipelineResult,
    ScoredResult,
} from '@/app/lib/eval-scoring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ResultRow {
    id: string;
    case_id: string;
    repeat_index: number;
    ok: boolean;
    error: string | null;
    duration_ms: number | null;
    score: CaseScore | null;
    raw?: PipelineResult | null;
}

async function loadResults(runId: string, opts: { withRaw?: boolean; caseId?: string } = {}) {
    const supabase = getSupabaseAdmin();
    let q = supabase
        .from('eval_results')
        .select(`id, case_id, repeat_index, ok, error, duration_ms, score${opts.withRaw ? ', raw' : ''}`)
        .eq('run_id', runId);
    // `raw` is ~25KB per row, so never pull it for rows that are not being
    // re-derived: a 400-result run is 10MB of JSON nobody reads.
    if (opts.caseId) q = q.eq('case_id', opts.caseId);
    const { data, error } = await q.order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as ResultRow[];
}

/**
 * Recompute scores from stored `raw` and write them back.
 *
 * Inference is the expensive part of a run and `eval_results.raw` keeps the
 * whole pipeline response, so a change to the scoring rules — or a case whose
 * ground truth was corrected after the fact — costs a pass over Postgres rather
 * than another sweep of Roboflow and Claude.
 *
 * `caseId` narrows it to one case. That is the labelling path: judging an image
 * changes exactly its own results, and re-deriving the other 400 is pure waste.
 * Without it, every keystroke-level save cost a full-run recompute — 10MB of
 * raw fetched and one sequential UPDATE per result, ~45s on a 400-result run.
 */
async function rescore(runId: string, caseId?: string): Promise<ResultRow[]> {
    const supabase = getSupabaseAdmin();
    const rows = await loadResults(runId, { withRaw: true, caseId });

    const caseIds = [...new Set(rows.map((r) => r.case_id))];
    const { data: caseRows, error: caseErr } = await supabase
        .from('eval_cases')
        .select(CASE_COLUMNS)
        .in('id', caseIds);
    if (caseErr) throw new Error(caseErr.message);

    // Unlabelled AND ignored cases both map to null, NOT to an empty
    // expectation. normalizeExpected would happily return one, and scoreCase
    // skips every check it was not given — so either would rescore as a pass
    // and inflate the run.
    const expectedById = new Map(
        (caseRows ?? []).map((raw) => {
            const c = raw as unknown as CaseRow;
            return [c.id, isLabeled(c) && !c.ignored_at ? normalizeExpected(c) : null] as const;
        })
    );

    const updated: ResultRow[] = [];
    const writes: { id: string; score: CaseScore | null }[] = [];
    for (const r of rows) {
        if (!r.ok || !r.raw) { updated.push(r); continue; }
        const expected = expectedById.get(r.case_id) ?? null;
        const score = expected ? scoreCase(expected, r.raw) : null;
        // Write nulls back too: a case whose label was removed must lose its
        // stale score rather than keep reporting the old verdict.
        writes.push({ id: r.id, score });
        updated.push({ ...r, score });
    }

    // Chunked and concurrent. A sequential loop here was the other half of the
    // 45s: one network round trip per result, serialised.
    const CHUNK = 25;
    for (let i = 0; i < writes.length; i += CHUNK) {
        const batch = writes.slice(i, i + CHUNK);
        const results = await Promise.all(
            batch.map((w) => supabase.from('eval_results').update({ score: w.score }).eq('id', w.id))
        );
        const failed = results.find((res) => res.error);
        if (failed?.error) throw new Error(failed.error.message);
    }

    return updated;
}

interface CaseMeta {
    label: string | null;
    imageUrl: string;
    labeled: boolean;
    ignored: boolean;
    ignoreReason: string | null;
    labelSource: string | null;
}

/** Case state for a run's results. Needed because a case can be ignored — or
 *  labelled — AFTER the run that produced its result, and the aggregate has to
 *  reflect where things stand now, not at sweep time. */
async function loadCaseMeta(rows: ResultRow[]): Promise<Map<string, CaseMeta>> {
    const ids = [...new Set(rows.map((r) => r.case_id))];
    const out = new Map<string, CaseMeta>();
    if (!ids.length) return out;

    const { data } = await getSupabaseAdmin()
        .from('eval_cases')
        .select('id, label, image_url, labeled_at, expected_denoms, expected_stacks, ignored_at, ignore_reason, label_source')
        .in('id', ids);

    for (const c of (data ?? []) as unknown as CaseRow[]) {
        out.set(c.id, {
            label: c.label,
            imageUrl: c.image_url,
            labeled: isLabeled(c),
            ignored: !!c.ignored_at,
            ignoreReason: c.ignore_reason,
            labelSource: c.label_source,
        });
    }
    return out;
}

const toScored = (rows: ResultRow[], meta: Map<string, CaseMeta>): ScoredResult[] =>
    rows.map((r) => ({
        caseId: r.case_id,
        repeatIndex: r.repeat_index,
        ok: r.ok,
        score: r.score,
        durationMs: r.duration_ms,
        ignored: meta.get(r.case_id)?.ignored ?? false,
        ignoreReason: meta.get(r.case_id)?.ignoreReason ?? null,
        labelSource: meta.get(r.case_id)?.labelSource ?? null,
    }));

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;

    const supabase = getSupabaseAdmin();
    const { data: run, error } = await supabase
        .from('eval_runs')
        .select('id, label, git_sha, notes, splits, case_count, repeats, source, metrics, started_at, finished_at')
        .eq('id', id)
        .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 404 });

    /**
     * `?caseId=X&raw=1` returns that one case's rows WITH `raw`.
     *
     * The list deliberately never carries `raw` — 25KB a row, 10MB on a 400-row
     * run, and nothing on screen reads it. But the per-case image view needs the
     * stack boxes to draw an overlay, so it asks for exactly the one row it is
     * showing.
     */
    const url = new URL(req.url);
    const onlyCase = url.searchParams.get('caseId');
    const wantRaw = url.searchParams.get('raw') === '1';

    let rows: ResultRow[];
    try {
        rows = await loadResults(id, onlyCase && wantRaw ? { withRaw: true, caseId: onlyCase } : {});
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }

    // Case summaries travel with the results so the label queue can render its
    // whole worklist — thumbnail, name, labelled-or-not — from one request, and
    // only pull the heavy `raw` for the image actually on screen.
    const caseById = await loadCaseMeta(rows);

    return NextResponse.json({
        run: {
            id: run.id,
            label: run.label,
            gitSha: run.git_sha,
            notes: run.notes,
            splits: run.splits ?? [],
            caseCount: run.case_count,
            repeats: run.repeats,
            source: run.source,
            // Live aggregate while a run is still in flight, or while labelling
            // is still filling in; the stored one once it has been finished.
            metrics: run.metrics ?? aggregate(toScored(rows, caseById)),
            startedAt: run.started_at,
            finishedAt: run.finished_at,
        },
        results: rows.map((r) => {
            const c = caseById.get(r.case_id);
            return {
                id: r.id,
                caseId: r.case_id,
                repeatIndex: r.repeat_index,
                ok: r.ok,
                error: r.error,
                durationMs: r.duration_ms,
                score: r.score,
                // Only ever present on a `?caseId=&raw=1` fetch — see loadResults.
                ...(wantRaw && onlyCase ? { raw: r.raw ?? null } : {}),
                caseLabel: c?.label ?? null,
                imageUrl: c?.imageUrl ?? null,
                labeled: c?.labeled ?? false,
                ignored: c?.ignored ?? false,
                ignoreReason: c?.ignoreReason ?? null,
            };
        }),
    });
}

/** Finish a run: recompute its aggregate and stamp finished_at. Idempotent.
 *
 *  `?rescore=1` first re-derives per-result scores from the stored raw pipeline
 *  output — use it after changing scoring rules or fixing ground truth, instead
 *  of re-running inference.
 *
 *  `?caseId=<id>` narrows the re-derivation to one case, which is what the
 *  labelling UI wants: judging an image only changes that image's results, and
 *  the aggregate is then rebuilt from stored scores (cheap, no raw). Returns the
 *  rescored rows so the caller can patch its list without refetching the run. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const shouldRescore = ['1', 'true'].includes((searchParams.get('rescore') ?? '').toLowerCase());
    const onlyCase = searchParams.get('caseId') ?? undefined;

    let updated: ResultRow[] = [];
    let rows: ResultRow[];
    let meta: Map<string, CaseMeta>;
    try {
        if (shouldRescore) updated = await rescore(id, onlyCase);
        // Always aggregate over the WHOLE run, reading stored scores only. A
        // targeted rescore changes a couple of rows; the headline still has to
        // cover every result.
        rows = await loadResults(id);
        meta = await loadCaseMeta(rows);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }

    const metrics = aggregate(toScored(rows, meta));
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
        .from('eval_runs')
        .update({ metrics, finished_at: new Date().toISOString() })
        .eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({
        metrics,
        updated: updated.map((r) => ({
            id: r.id,
            caseId: r.case_id,
            repeatIndex: r.repeat_index,
            score: r.score,
        })),
    });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('eval_runs').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
}
