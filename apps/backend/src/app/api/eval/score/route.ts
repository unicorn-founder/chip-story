// Ad-hoc scoring, nothing persisted.
//
// Lets the labelling screen show "how would this case score right now" without
// opening a run — a real run is a measurement and belongs in the trend, a spot
// check is neither.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { CASE_COLUMNS, CaseRow, buildExpected } from '@/app/lib/eval-cases';
import { normalizeExpected, scoreCase, PipelineResult } from '@/app/lib/eval-scoring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { caseId, raw } = body;
    if (!raw) return NextResponse.json({ error: 'raw pipeline result required' }, { status: 400 });

    // Either score against a stored case, or against ground truth sent inline —
    // the latter is what the labelling screen uses before a case exists.
    let expectedRow: Parameters<typeof normalizeExpected>[0];
    if (caseId) {
        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase
            .from('eval_cases')
            .select(CASE_COLUMNS)
            .eq('id', caseId)
            .single();
        if (error) return NextResponse.json({ error: error.message }, { status: 404 });
        expectedRow = data as unknown as CaseRow;
    } else {
        expectedRow = buildExpected(body);
    }

    return NextResponse.json({ score: scoreCase(normalizeExpected(expectedRow), raw as PipelineResult) });
}
