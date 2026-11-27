'use server';

// src/app/(studio)/sample-actions.ts
//
// "Open the sample" on the Studio home's first run (components/studio/DropZone.tsx):
// a copy of the sample hand (lib/reel/sample-hand.ts) as the viewer's own reel —
// guests included — ready to edit, so someone without a clip at hand can try
// the whole thing. No read is spent: the copy carries the sample's read and
// starts from it as a fresh read would (firstDoc), marked `sample` so the
// editor runs its walkthrough (components/editor/Tour.tsx).
//
// The clip is copied into the viewer's own hand-clips folder, so from here it
// is an ordinary reel: the editor, the export (a normal one, using the Free
// plan's one export), deleting it and the phone's sync all work as for an
// upload.

import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { captionsFor, firstDoc } from '@/lib/reel/hand';
import { SAMPLE_HAND, publicStorageUrl } from '@/lib/reel/sample-hand';

export async function openSampleHand(): Promise<{ id: string } | { error: string }> {
    if (isDemo()) return { error: 'The sample hand isn’t in demo mode.' };
    const viewer = await getViewer();
    if (!viewer) return { error: 'Your session ended. Reload the page and try again.' };
    const supabase = await createClient();
    const s = SAMPLE_HAND;
    const doc = { ...firstDoc(s.read, s.duration), poster: publicStorageUrl(s.poster), sample: true };

    const { data, error } = await supabase.from('reel_drafts').insert({
        title: s.title,
        status: 'ready',
        clip_duration_s: s.duration,
        read: s.read,
        doc,
        captions: captionsFor({ read: s.read, doc, title: s.title }),
    }).select('id').single();
    if (error || !data) {
        console.error('[sample] could not make the reel', error?.message);
        return { error: 'Couldn’t open the sample. Try again.' };
    }
    const id = data.id as string;

    try {
        const res = await fetch(publicStorageUrl(s.clip));
        if (!res.ok) throw new Error(`sample clip: ${res.status}`);
        const path = `${viewer.id}/${id}.mp4`;
        const { error: upErr } = await supabase.storage.from('hand-clips').upload(path, await res.arrayBuffer(), { contentType: 'video/mp4', upsert: true });
        if (upErr) throw new Error(upErr.message);
        const { error: rowErr } = await supabase.from('reel_drafts').update({ clip_path: path }).eq('id', id);
        if (rowErr) throw new Error(rowErr.message);
    } catch (e) {
        console.error('[sample] could not copy the clip', e instanceof Error ? e.message : e);
        await supabase.from('reel_drafts').delete().eq('id', id);
        return { error: 'Couldn’t open the sample. Try again.' };
    }
    return { id };
}
