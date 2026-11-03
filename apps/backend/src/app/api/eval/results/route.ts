// One scored result: case × repeat.
//
// The orchestrator posts the verbatim /api/chips/count response and scoring
// happens HERE, not client-side, so the browser and the CLI can never drift
// into disagreeing about what a pass is.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { CASE_COLUMNS, CaseRow, isLabeled } from '@/app/lib/eval-cases';
import { normalizeExpected, scoreCase, PipelineResult } from '@/app/lib/eval-scoring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Drop the per-stack face crops before persisting. They are base64 JPEGs the
 *  labelling UI wants on screen and nothing wants in Postgres — keeping them
 *  would multiply a stored run's size by an order of magnitude for data that is
 *  regenerable from the image. */
function stripCrops(raw: PipelineResult | null): PipelineResult | null {
    if (!raw || !Array.isArray(raw.debug)) return raw;
    return {
        ...raw,
        debug: raw.debug.map((s) => {
            const copy = { ...s };
            delete copy.cropDataUrl;
            return copy;
        }),
    };
}

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { runId, caseId, repeatIndex, raw, durationMs } = body;
    if (!runId || !caseId) {
        return NextResponse.json({ error: 'runId and caseId are required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();

    // A failed run still gets a row: an image the pipeline cannot process at all
    // is a result, and silently dropping it would inflate every rate below it.
    if (body.error || !raw) {
        const { error } = await supabase.from('eval_results').upsert(
            {
                run_id: runId,
                case_id: caseId,
                repeat_index: Math.max(0, Math.round(Number(repeatIndex) || 0)),
                ok: false,
                error: String(body.error ?? 'No pipeline result returned.').slice(0, 2000),
                duration_ms: durationMs ?? null,
            },
            { onConflict: 'run_id,case_id,repeat_index' }
        );
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ ok: false, score: null });
    }

    const { data: caseRow, error: caseErr } = await supabase
        .from('eval_cases')
        .select(CASE_COLUMNS)
        .eq('id', caseId)
        .single();
    if (caseErr) return NextResponse.json({ error: caseErr.message }, { status: 404 });

    const row = caseRow as unknown as CaseRow;

    // An unlabelled case is stored RUN BUT UNSCORED. Scoring it would be worse
    // than useless: an empty expectation satisfies every check in scoreCase and
    // comes back `pass: true`, so the suite would report perfect accuracy on
    // exactly the images nobody has judged. The raw output is kept, and the
    // score appears the moment ground truth does — see PATCH ?rescore=1.
    const score = isLabeled(row) ? scoreCase(normalizeExpected(row), raw as PipelineResult) : null;

    const { error } = await supabase.from('eval_results').upsert(
        {
            run_id: runId,
            case_id: caseId,
            repeat_index: Math.max(0, Math.round(Number(repeatIndex) || 0)),
            ok: true,
            error: null,
            duration_ms: durationMs ?? null,
            raw: stripCrops(raw as PipelineResult),
            score,
        },
        { onConflict: 'run_id,case_id,repeat_index' }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ ok: true, scored: score != null, score });
}
