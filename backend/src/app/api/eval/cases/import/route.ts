// Bulk-import photos from stack_snapshots as UNLABELLED eval cases.
//
// This is where the image set comes from: 500-odd real photos already sitting in
// Supabase Storage, each with the event whose denominations were in play. They
// arrive without ground truth on purpose — the point of run-then-label is to
// sweep them all once and then judge the results, rather than hand-counting
// photos before knowing which ones are even hard.
//
// Idempotent via the unique index on source_snapshot_id, so re-importing tops
// up with whatever is new instead of duplicating.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { CASE_COLUMNS, CaseRow, SPLITS, withEventNames } from '@/app/lib/eval-cases';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface SnapshotRow {
    id: string;
    event_id: string;
    photo_url: string | null;
    created_at: string;
    count_correct: boolean | null;
    chip_counts: { value: number; count: number }[] | null;
}

export async function GET(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const supabase = getSupabaseAdmin();
    const [{ count: total }, { count: imported }] = await Promise.all([
        supabase
            .from('stack_snapshots')
            .select('id', { count: 'exact', head: true })
            .not('photo_url', 'is', null),
        supabase
            .from('eval_cases')
            .select('id', { count: 'exact', head: true })
            .not('source_snapshot_id', 'is', null),
    ]);

    return NextResponse.json({
        snapshotsWithPhoto: total ?? 0,
        alreadyImported: imported ?? 0,
        available: Math.max(0, (total ?? 0) - (imported ?? 0)),
    });
}

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(1000, Math.round(Number(body.limit) || 100)));
    const split = (SPLITS as readonly string[]).includes(body.split) ? body.split : 'representative';
    const eventId: string | null = body.eventId ?? null;
    const onlyConfirmed = body.onlyConfirmed === true;
    // Off by default. Seeding from `chip_counts` looks like free ground truth,
    // but those counts were themselves produced by the pipeline and only
    // spot-checked by an operator confirming a total — so silent counting errors
    // ride along as truth. Opt in when topping up a regression set; leave off
    // for anything whose accuracy you intend to quote.
    const seedFromSnapshot = body.seedFromSnapshot === true;

    const supabase = getSupabaseAdmin();

    const { data: existing, error: exErr } = await supabase
        .from('eval_cases')
        .select('source_snapshot_id')
        .not('source_snapshot_id', 'is', null);
    if (exErr) return NextResponse.json({ error: exErr.message }, { status: 500 });
    const seen = new Set((existing ?? []).map((r) => r.source_snapshot_id as string));

    let q = supabase
        .from('stack_snapshots')
        .select('id, event_id, photo_url, created_at, count_correct, chip_counts')
        .not('photo_url', 'is', null)
        .is('ignored_at', null)
        .order('created_at', { ascending: false })
        // Over-fetch: already-imported rows are filtered in memory, and asking
        // for exactly `limit` would come up short on a second import.
        .limit(limit + seen.size);
    if (eventId) q = q.eq('event_id', eventId);
    if (onlyConfirmed) q = q.eq('count_correct', true);

    const { data: snaps, error: snapErr } = await q;
    if (snapErr) return NextResponse.json({ error: snapErr.message }, { status: 500 });

    const fresh = ((snaps ?? []) as SnapshotRow[])
        .filter((s) => s.photo_url && !seen.has(s.id))
        .slice(0, limit);

    if (!fresh.length) {
        return NextResponse.json({ imported: 0, cases: [], message: 'Nothing new to import.' });
    }

    // Only events with registered denominations can be run at all — the OCR
    // prompt is constrained to exactly those values.
    const eventIds = [...new Set(fresh.map((s) => s.event_id))];
    const [{ data: chipRows }, { data: eventRows }] = await Promise.all([
        supabase.from('event_chips').select('event_id').in('event_id', eventIds),
        supabase.from('events').select('id, name').in('id', eventIds),
    ]);
    const hasChips = new Set((chipRows ?? []).map((c) => c.event_id));
    const eventNames = new Map((eventRows ?? []).map((e) => [e.id, e.name as string]));

    const usable = fresh.filter((s) => hasChips.has(s.event_id));
    const skippedNoDenoms = fresh.length - usable.length;
    if (!usable.length) {
        return NextResponse.json({
            imported: 0,
            cases: [],
            skippedNoDenoms,
            message: 'Every candidate belongs to an event with no registered denominations.',
        });
    }

    const rows = usable.map((s) => {
        const denoms = seedFromSnapshot
            ? (s.chip_counts ?? [])
                  .filter((c) => c && c.value != null && c.count != null)
                  .map((c) => ({ value: Number(c.value), count: Number(c.count) }))
                  .sort((a, b) => b.value - a.value)
            : [];
        const labeled = denoms.length > 0;
        return {
            event_id: s.event_id,
            image_url: s.photo_url as string,
            image_path: s.photo_url as string,
            label: `${eventNames.get(s.event_id) ?? 'event'} · ${new Date(s.created_at).toLocaleDateString('en-GB')}`,
            split,
            tags: ['imported'],
            label_source: labeled ? 'ai_confirmed' : 'manual',
            source_snapshot_id: s.id,
            expected_stacks: null,
            expected_denoms: denoms,
            expected_total_chips: labeled ? denoms.reduce((t, d) => t + d.count, 0) : null,
            expected_total_value: labeled ? denoms.reduce((t, d) => t + d.value * d.count, 0) : null,
            labeled_at: labeled ? new Date().toISOString() : null,
        };
    });

    const { data, error } = await supabase
        .from('eval_cases')
        .upsert(rows, { onConflict: 'source_snapshot_id', ignoreDuplicates: true })
        .select(CASE_COLUMNS);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({
        imported: data?.length ?? 0,
        skippedNoDenoms,
        cases: await withEventNames((data ?? []) as unknown as CaseRow[]),
    });
}
