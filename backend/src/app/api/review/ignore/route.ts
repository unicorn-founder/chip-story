import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authed(req: NextRequest) {
    return !!process.env.REVIEW_SECRET && req.headers.get('x-review-key') === process.env.REVIEW_SECRET;
}

export async function POST(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { snapshotId, ignored } = await req.json();
    if (!snapshotId) return NextResponse.json({ error: 'snapshotId required' }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { error } = await supabase
        .from('stack_snapshots')
        .update({ ignored_at: ignored ? new Date().toISOString() : null })
        .eq('id', snapshotId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
}