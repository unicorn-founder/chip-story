// api/review/clips
//
// The hand clips users have let us feature (hand_clips.feature_ok, the Ready
// sheet's switch in the app), newest first, for the /review Clips tab. Each comes
// with an hour-long signed URL to watch it and one to download it, and the read's
// cards for context. The clips sit in the private hand-clips bucket; this is the
// only place that hands them out.

import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BUCKET = 'hand-clips';
const URL_TTL_S = 3600;

function authed(req: NextRequest) {
    return !!process.env.REVIEW_SECRET && req.headers.get('x-review-key') === process.env.REVIEW_SECRET;
}

export async function GET(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const limit = Math.min(60, Number(searchParams.get('limit') ?? 30));
    const before = searchParams.get('before');

    const supabase = getSupabaseAdmin();
    let q = supabase
        .from('hand_clips')
        .select('id, draft_id, path, bytes, duration_s, filmed_at, feature_ok_at')
        .eq('status', 'uploaded')
        .eq('feature_ok', true)
        .order('feature_ok_at', { ascending: false })
        .limit(limit);
    if (before) q = q.lt('feature_ok_at', before);

    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = data ?? [];
    if (!rows.length) return NextResponse.json({ clips: [] });

    const paths = rows.map((r) => r.path);
    const [watch, download, reads] = await Promise.all([
        supabase.storage.from(BUCKET).createSignedUrls(paths, URL_TTL_S),
        supabase.storage.from(BUCKET).createSignedUrls(paths, URL_TTL_S, { download: true }),
        supabase.from('runout_reads').select('job_id, result').in('job_id', rows.map((r) => r.draft_id)),
    ]);
    if (watch.error || download.error) return NextResponse.json({ error: (watch.error ?? download.error)!.message }, { status: 500 });
    const cards: Record<string, { near: unknown; far: unknown; board: unknown }> = {};
    for (const r of reads.data ?? []) {
        if (r.result) cards[r.job_id] = { near: r.result.near ?? null, far: r.result.far ?? null, board: r.result.board ?? null };
    }

    const clips = rows.map((r, i) => ({
        id: r.id,
        filmedAt: r.filmed_at,
        featureOkAt: r.feature_ok_at,
        durationS: r.duration_s,
        bytes: r.bytes,
        watchUrl: watch.data?.[i]?.signedUrl ?? null,
        downloadUrl: download.data?.[i]?.signedUrl ?? null,
        cards: cards[r.draft_id] ?? null,
    }));
    return NextResponse.json({ clips });
}
