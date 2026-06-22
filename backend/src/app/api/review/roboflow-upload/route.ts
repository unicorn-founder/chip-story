import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authed(req: NextRequest): boolean {
    const key = req.headers.get('x-review-key');
    return !!process.env.REVIEW_SECRET && key === process.env.REVIEW_SECRET;
}

export async function POST(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { snapshotId } = await req.json();
    if (!snapshotId) return NextResponse.json({ error: 'snapshotId required' }, { status: 400 });

    const apiKey = process.env.ROBOFLOW_API_KEY;
    const project = process.env.ROBOFLOW_UPLOAD_PROJECT; // dataset slug of the stack-count project
    if (!apiKey || !project) {
        return NextResponse.json({ error: 'Set ROBOFLOW_API_KEY and ROBOFLOW_UPLOAD_PROJECT.' }, { status: 500 });
    }

    const supabase = getSupabaseAdmin();
    const { data: snap, error } = await supabase
        .from('stack_snapshots')
        .select('id, photo_url')
        .eq('id', snapshotId)
        .single();
    if (error || !snap) return NextResponse.json({ error: error?.message ?? 'Not found' }, { status: 404 });
    if (!snap.photo_url) return NextResponse.json({ error: 'Snapshot has no photo_url' }, { status: 400 });

    const params = new URLSearchParams({
        api_key: apiKey,
        image: snap.photo_url,                 // Roboflow fetches the public Supabase URL
        name: `${snap.id}.jpg`,                // dedupes by name — same snapshot won't double-add
        split: 'train',
        batch: process.env.ROBOFLOW_UPLOAD_BATCH ?? 'review-misses',
    });
    const url = `https://api.roboflow.com/dataset/${project}/upload?${params.toString()}`;

    let rf: any;
    try {
        const res = await fetch(url, { method: 'POST' });
        rf = await res.json().catch(() => ({}));
        if (!res.ok) return NextResponse.json({ error: 'Roboflow upload failed', detail: rf }, { status: 502 });
    } catch (e: any) {
        return NextResponse.json({ error: e?.message ?? 'Roboflow error' }, { status: 502 });
    }

    await supabase
        .from('stack_snapshots')
        .update({ roboflow_uploaded_at: new Date().toISOString() })
        .eq('id', snap.id);

    return NextResponse.json({ ok: true, duplicate: !!rf?.duplicate, roboflow: rf });
}