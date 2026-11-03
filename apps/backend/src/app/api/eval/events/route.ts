// Events plus their registered denominations. The labelling UI needs the chip
// values to offer a per-stack dropdown, so both come back in one call.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const supabase = getSupabaseAdmin();

    const [{ data: events, error: evErr }, { data: chips, error: chErr }] = await Promise.all([
        supabase.from('events').select('id, name').order('created_at', { ascending: false }),
        supabase.from('event_chips').select('id, event_id, value, color, color_name'),
    ]);
    if (evErr) return NextResponse.json({ error: evErr.message }, { status: 500 });
    if (chErr) return NextResponse.json({ error: chErr.message }, { status: 500 });

    const byEvent = new Map<string, { value: number; color: string | null; colorName: string | null }[]>();
    for (const c of chips ?? []) {
        const list = byEvent.get(c.event_id) ?? [];
        list.push({ value: Number(c.value), color: c.color, colorName: c.color_name });
        byEvent.set(c.event_id, list);
    }

    return NextResponse.json({
        events: (events ?? []).map((e) => ({
            id: e.id,
            name: e.name,
            chips: (byEvent.get(e.id) ?? []).sort((a, b) => b.value - a.value),
        })),
    });
}
