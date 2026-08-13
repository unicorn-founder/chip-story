// Eval runs — one sweep of the suite.
//
// Creating a run returns the cases in scope alongside it, because the caller is
// the orchestrator: the browser or the CLI walks the list itself, calling
// /api/chips/count once per case per repeat. Running the whole suite inside a
// single request would blow past the route's maxDuration on any set worth
// having, and a crash halfway through would take the results with it.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { CASE_COLUMNS, CaseRow, SPLITS, withEventNames } from '@/app/lib/eval-cases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RUN_COLUMNS =
    'id, label, git_sha, notes, splits, case_count, repeats, source, metrics, started_at, finished_at';

export async function GET(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limit = Math.min(50, Number(new URL(req.url).searchParams.get('limit') ?? 20));
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
        .from('eval_runs')
        .select(RUN_COLUMNS)
        .order('started_at', { ascending: false })
        .limit(limit);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({
        runs: (data ?? []).map((r) => ({
            id: r.id,
            label: r.label,
            gitSha: r.git_sha,
            notes: r.notes,
            splits: r.splits ?? [],
            caseCount: r.case_count,
            repeats: r.repeats,
            source: r.source,
            metrics: r.metrics,
            startedAt: r.started_at,
            finishedAt: r.finished_at,
        })),
    });
}

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const splits: string[] = Array.isArray(body.splits)
        ? body.splits.filter((s: string) => (SPLITS as readonly string[]).includes(s))
        : [];
    const repeats = Math.max(1, Math.min(20, Math.round(Number(body.repeats) || 1)));
    const caseIds: string[] | null = Array.isArray(body.caseIds) && body.caseIds.length ? body.caseIds : null;

    const supabase = getSupabaseAdmin();

    // Ignored images never enter a run at all — no point spending inference on
    // an image whose result is excluded from every metric anyway.
    let q = supabase.from('eval_cases').select(CASE_COLUMNS).is('ignored_at', null);
    if (caseIds) q = q.in('id', caseIds);
    else if (splits.length) q = q.in('split', splits);
    if (typeof body.tag === 'string' && body.tag) q = q.contains('tags', [body.tag]);
    // Inference on an unlabelled image buys a stored result that cannot be
    // scored until somebody judges it. Worth it when building the set; pure cost
    // when you are re-measuring, so measurement runs can skip them.
    if (body.labeledOnly === true) q = q.not('labeled_at', 'is', null);

    const { data: caseRows, error: caseErr } = await q.order('created_at', { ascending: true });
    if (caseErr) return NextResponse.json({ error: caseErr.message }, { status: 500 });
    const cases = await withEventNames((caseRows ?? []) as unknown as CaseRow[]);
    if (!cases.length) return NextResponse.json({ error: 'No cases match that selection.' }, { status: 400 });

    const { data, error } = await supabase
        .from('eval_runs')
        .insert({
            label: body.label ?? null,
            git_sha: body.gitSha ?? null,
            notes: body.notes ?? null,
            splits,
            case_count: cases.length,
            repeats,
            source: body.source === 'ui' ? 'ui' : 'cli',
        })
        .select(RUN_COLUMNS)
        .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({
        run: {
            id: data.id,
            label: data.label,
            gitSha: data.git_sha,
            splits: data.splits ?? [],
            caseCount: data.case_count,
            repeats: data.repeats,
            startedAt: data.started_at,
        },
        cases,
    });
}
