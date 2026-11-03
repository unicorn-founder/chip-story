import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getSupabaseAdmin } from '@/app/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authed(req: NextRequest) {
    return !!process.env.REVIEW_SECRET && req.headers.get('x-review-key') === process.env.REVIEW_SECRET;
}

export async function POST(req: NextRequest) {
    if (!authed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'file required' }, { status: 400 });

    const buf = Buffer.from(await file.arrayBuffer());
    const supabase = getSupabaseAdmin();
    const path = `review-tests/${randomUUID()}.jpg`;
    const { error } = await supabase.storage
        .from('chip-photos')
        .upload(path, buf, { contentType: file.type || 'image/jpeg', upsert: false });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const { data } = supabase.storage.from('chip-photos').getPublicUrl(path);
    return NextResponse.json({ imageUrl: data.publicUrl });
}