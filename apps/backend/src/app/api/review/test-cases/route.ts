import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authed(req: NextRequest) {
    return !!process.env.REVIEW_SECRET && req.headers.get('x-review-key') === process.env.REVIEW_SECRET;
}

export async function GET(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
        .from('chip_test_cases')
        .select('id, event_id, image_url, label, expected, created_at')
        .order('created_at', { ascending: false });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const rows = data ?? [];
    const ids = [...new Set(rows.map((r) => r.event_id).filter(Boolean))];
    const names: Record<string, string> = {};
    if (ids.length) {
        const { data: evs } = await supabase.from('events').select('id, name').in('id', ids);
        for (const e of evs ?? []) names[e.id] = e.name;
    }
    const cases = rows.map((r) => ({
        id: r.id, eventId: r.event_id, eventName: names[r.event_id] ?? null,
        imageUrl: r.image_url, label: r.label, expected: r.expected ?? {}, createdAt: r.created_at,
    }));
    return NextResponse.json({ cases });
}

export async function POST(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { eventId, imageUrl, label, expected } = await req.json();
    if (!imageUrl || !eventId) return NextResponse.json({ error: 'eventId and imageUrl required' }, { status: 400 });
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
        .from('chip_test_cases')
        .insert({ event_id: eventId, image_url: imageUrl, label: label ?? null, expected: expected ?? {} })
        .select('id').single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, id: data.id });
}

export async function DELETE(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('chip_test_cases').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
}