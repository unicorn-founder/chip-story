// Image intake for eval cases.
//
// Uploads land in the existing `chip-photos` bucket under an `eval/` prefix.
// They have to live in our own Supabase Storage because /api/chips/count
// refuses any imageUrl outside it (assertAllowedUrl), and the harness scores
// the pipeline through that same route rather than a private back door.
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'file required' }, { status: 400 });

    const buf = Buffer.from(await file.arrayBuffer());
    const supabase = getSupabaseAdmin();
    const path = `eval/${randomUUID()}.jpg`;
    const { error } = await supabase.storage
        .from('chip-photos')
        .upload(path, buf, { contentType: file.type || 'image/jpeg', upsert: false });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const { data } = supabase.storage.from('chip-photos').getPublicUrl(path);
    return NextResponse.json({ imagePath: path, imageUrl: data.publicUrl });
}
