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
    const { data, error } = await supabase.from('events').select('id, name').order('created_at', { ascending: false });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ events: data ?? [] });
}