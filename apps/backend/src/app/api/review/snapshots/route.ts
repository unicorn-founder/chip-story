import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authed(req: NextRequest) {
    return !!process.env.REVIEW_SECRET && req.headers.get('x-review-key') === process.env.REVIEW_SECRET;
}

export async function GET(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const filter = searchParams.get('filter') ?? 'all';        // all | incorrect | pending | ignored
    const limit = Math.min(60, Number(searchParams.get('limit') ?? 40));
    const before = searchParams.get('before');

    const supabase = getSupabaseAdmin();
    let q = supabase
        .from('stack_snapshots')
        .select('id, event_id, created_at, photo_url, total_value, chip_counts, ai_total, ai_chip_counts, count_correct, corrections, roboflow_uploaded_at, ignored_at')
        .order('created_at', { ascending: false })
        .limit(limit);

    if (filter === 'ignored') {
        q = q.not('ignored_at', 'is', null);
    } else {
        q = q.is('ignored_at', null);
        if (filter === 'incorrect') q = q.eq('count_correct', false);
        else if (filter === 'pending') q = q.eq('count_correct', false).is('roboflow_uploaded_at', null);
    }
    if (before) q = q.lt('created_at', before);

    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const rows = data ?? [];
    const ids = [...new Set(rows.map((r) => r.event_id).filter(Boolean))];
    const names: Record<string, string> = {};
    if (ids.length) {
        const { data: evs } = await supabase.from('events').select('id, name').in('id', ids);
        for (const e of evs ?? []) names[e.id] = e.name;
    }

    const snapshots = rows.map((r) => ({
        id: r.id,
        eventName: names[r.event_id] ?? null,
        eventId: r.event_id,
        createdAt: r.created_at,
        photoUrl: r.photo_url,
        finalTotal: r.total_value,
        aiTotal: r.ai_total,
        countCorrect: r.count_correct,
        corrections: r.corrections ?? [],
        aiChipCounts: r.ai_chip_counts ?? [],
        chipCounts: r.chip_counts ?? [],
        roboflowUploadedAt: r.roboflow_uploaded_at,
        ignoredAt: r.ignored_at,
    }));
    const nextBefore = rows.length === limit ? rows[rows.length - 1].created_at : null;
    return NextResponse.json({ snapshots, nextBefore });
}