// One stored result, with everything the label queue needs to judge it: the
// raw pipeline output, the case it belongs to, and that event's registered
// denominations for the dropdowns.
//
// Fetched one at a time on purpose. A sweep over every photo produces hundreds
// of results whose `raw` carries a stack list each — shipping them all to open
// the queue would be a multi-megabyte payload for one screen.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { CASE_COLUMNS, CaseRow, serializeCase } from '@/app/lib/eval-cases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;

    const supabase = getSupabaseAdmin();
    const { data: result, error } = await supabase
        .from('eval_results')
        .select('id, run_id, case_id, repeat_index, ok, error, duration_ms, raw, score')
        .eq('id', id)
        .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 404 });

    const { data: caseRow, error: caseErr } = await supabase
        .from('eval_cases')
        .select(CASE_COLUMNS)
        .eq('id', result.case_id)
        .single();
    if (caseErr) return NextResponse.json({ error: caseErr.message }, { status: 404 });

    const row = caseRow as unknown as CaseRow;
    const [{ data: chips }, { data: event }] = await Promise.all([
        supabase.from('event_chips').select('value, color, color_name').eq('event_id', row.event_id),
        supabase.from('events').select('name').eq('id', row.event_id).maybeSingle(),
    ]);

    return NextResponse.json({
        result: {
            id: result.id,
            runId: result.run_id,
            caseId: result.case_id,
            repeatIndex: result.repeat_index,
            ok: result.ok,
            error: result.error,
            durationMs: result.duration_ms,
            raw: result.raw,
            score: result.score,
        },
        case: serializeCase(row, (event as { name?: string } | null)?.name ?? null),
        chips: (chips ?? [])
            .map((c) => ({ value: Number(c.value), color: c.color, colorName: c.color_name }))
            .sort((a, b) => b.value - a.value),
    });
}
