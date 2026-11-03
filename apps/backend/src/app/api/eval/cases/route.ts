// Eval cases — the labelled image set.
//
// Ground truth arrives as either `stacks` (per-stack, left-to-right — the shape
// that makes an error attributable to framing, counting or denomination) or
// `denoms` (aggregate only, for images nobody attributed stack-by-stack).
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import {
    CASE_COLUMNS,
    CaseRow,
    IGNORE_REASONS,
    IgnoreReason,
    LABEL_SOURCES,
    SPLITS,
    buildExpected,
    serializeCase,
    withEventNames,
} from '@/app/lib/eval-cases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isSplit = (v: unknown): v is (typeof SPLITS)[number] =>
    typeof v === 'string' && (SPLITS as readonly string[]).includes(v);
const isSource = (v: unknown): v is (typeof LABEL_SOURCES)[number] =>
    typeof v === 'string' && (LABEL_SOURCES as readonly string[]).includes(v);
const isIgnoreReason = (v: unknown): v is IgnoreReason =>
    typeof v === 'string' && IGNORE_REASONS.some((r) => r.id === v);

export async function GET(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const split = searchParams.get('split');
    const tag = searchParams.get('tag');
    const labeled = searchParams.get('labeled');
    // 'exclude' (default) hides ignored images, 'only' lists just them, and
    // 'include' returns everything — the Images tab needs all three so an
    // ignored set can be audited rather than forgotten.
    const ignored = searchParams.get('ignored') ?? 'exclude';

    const supabase = getSupabaseAdmin();
    let q = supabase.from('eval_cases').select(CASE_COLUMNS).order('created_at', { ascending: false });
    if (ignored === 'only') q = q.not('ignored_at', 'is', null);
    else if (ignored !== 'include') q = q.is('ignored_at', null);
    if (isSplit(split)) q = q.eq('split', split);
    if (tag) q = q.contains('tags', [tag]);
    if (labeled === '1') q = q.not('labeled_at', 'is', null);
    else if (labeled === '0') q = q.is('labeled_at', null);

    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ cases: await withEventNames((data ?? []) as unknown as CaseRow[]) });
}

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { eventId, imageUrl, imagePath, label, notes, split, tags, labelSource } = body;
    if (!eventId || !imageUrl) {
        return NextResponse.json({ error: 'eventId and imageUrl are required.' }, { status: 400 });
    }

    // Ground truth is optional. Sending none creates an unlabelled case, which
    // is the normal starting state under run-then-label.
    const expected = buildExpected(body);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
        .from('eval_cases')
        .insert({
            event_id: eventId,
            image_url: imageUrl,
            image_path: imagePath ?? imageUrl,
            label: label ?? null,
            notes: notes ?? null,
            split: isSplit(split) ? split : 'regression',
            tags: Array.isArray(tags) ? tags : [],
            label_source: isSource(labelSource) ? labelSource : 'manual',
            ...expected,
        })
        .select(CASE_COLUMNS)
        .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ case: serializeCase(data as unknown as CaseRow, null) });
}

export async function PATCH(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { id } = body;
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if ('label' in body) patch.label = body.label ?? null;
    if ('notes' in body) patch.notes = body.notes ?? null;
    if (isSplit(body.split)) patch.split = body.split;
    if (Array.isArray(body.tags)) patch.tags = body.tags;
    if (isSource(body.labelSource)) patch.label_source = body.labelSource;
    if ('stacks' in body || 'denoms' in body) Object.assign(patch, buildExpected(body));

    // Ignoring requires a reason from the fixed list — the API refuses to hide
    // an image anonymously, because an exclusion nobody can audit later is
    // indistinguishable from one made to flatter the score.
    if ('ignore' in body) {
        if (body.ignore === false || body.ignore === null) {
            patch.ignored_at = null;
            patch.ignore_reason = null;
            patch.ignore_note = null;
        } else {
            const reason = body.ignore?.reason ?? body.ignoreReason;
            const note = (body.ignore?.note ?? body.ignoreNote ?? '').trim();
            if (!isIgnoreReason(reason)) {
                return NextResponse.json(
                    { error: `ignore.reason must be one of: ${IGNORE_REASONS.map((r) => r.id).join(', ')}` },
                    { status: 400 }
                );
            }
            if (reason === 'other' && !note) {
                return NextResponse.json(
                    { error: 'ignore.note is required when the reason is "other".' },
                    { status: 400 }
                );
            }
            patch.ignored_at = new Date().toISOString();
            patch.ignore_reason = reason;
            patch.ignore_note = note || null;
        }
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
        .from('eval_cases')
        .update(patch)
        .eq('id', id)
        .select(CASE_COLUMNS)
        .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ case: serializeCase(data as unknown as CaseRow, null) });
}

export async function DELETE(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('eval_cases').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
}
