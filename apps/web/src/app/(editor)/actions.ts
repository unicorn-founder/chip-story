'use server';

// src/app/(editor)/actions.ts
//
// The editor's and Ready to post's writes to reel_drafts, as Server Actions,
// through the user's session: RLS lets a user change only their own rows. The
// export itself is uploaded from the browser straight to Storage (a reel is
// tens of megabytes, far past a Server Action's body limit); markExported
// records it afterwards.
//
// Each returns { ok } or { ok: false, error } rather than throwing, so the
// editor can show "Couldn't save" and retry. In demo mode (lib/demo.ts) there
// is no database: reads answer from the fixtures, writes say so.

import { createClient, getUser } from '@/lib/supabase/server';
import { getReel, signedUrl } from '@/lib/data/reels';
import { isDemo } from '@/lib/demo';
import type { ReadResult, ReelDoc, ReelDraft, ReelStatus } from '@/lib/reel/types';
import type { Platform } from '@/components/ui/primitives';
import { replayLength } from '@/lib/reel/replay';

export type Saved = { ok: true; at: string } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES: ReelStatus[] = ['uploading', 'reading', 'needs_check', 'ready', 'failed'];
const PLATFORMS: Platform[] = ['tiktok', 'youtube', 'instagram'];

function validDoc(doc: unknown): doc is ReelDoc {
    const d = doc as ReelDoc | null;
    return !!d && d.v === 1 && Array.isArray(d.layers) && d.layers.length <= 200 && typeof d.endCard === 'boolean' && typeof d.watermark === 'boolean';
}

/**
 * `webOnly`: a write of the web's own model (the doc, the read), which a reel
 * still in the phone's model doesn't take (lib/reel/from-mobile.ts) unless the
 * save adopts it. `since`: when the editor opened the reel; a save is refused
 * if the phone has saved it after that, so the phone's edits aren't overwritten.
 */
async function update(id: string, fields: Record<string, unknown>, opts: { webOnly?: boolean; since?: string } = {}): Promise<Saved> {
    if (isDemo()) return { ok: false, error: 'Demo mode doesn’t save.' };
    if (!UUID.test(id)) return { ok: false, error: 'Not a reel.' };
    const user = await getUser();
    if (!user) return { ok: false, error: 'You’re signed out. Sign in again to save.' };
    const at = new Date().toISOString();
    const supabase = await createClient();
    let q = supabase.from('reel_drafts').update({ ...fields, updated_at: at, updated_by: 'web' }).eq('id', id).is('deleted_at', null);
    if (opts.webOnly) q = q.eq('doc_format', 'web-1');
    if (opts.since) q = q.or(`updated_by.is.null,updated_by.eq.web,updated_at.lte."${opts.since}"`);
    const { data, error } = await q.select('id');
    if (error) {
        console.error('[web] save reel failed', error);
        return { ok: false, error: 'Couldn’t save.' };
    }
    if (!data?.length) {
        const { data: there } = await supabase.from('reel_drafts').select('updated_by').eq('id', id).is('deleted_at', null).maybeSingle();
        if (there && there.updated_by !== 'web') return { ok: false, error: 'Changed on your phone since you opened it. Reload to get that version.' };
        return { ok: false, error: 'This reel is gone, or isn’t yours.' };
    }
    return { ok: true, at };
}

/**
 * The editor's autosave. Only what the editor owns at the moment goes in:
 * while the read runs, the read pipeline writes `read`, `status` and the doc,
 * so the editor sends only the title then.
 */
export async function saveReel(id: string, patch: { title?: string; doc?: ReelDoc; read?: ReadResult | null; status?: ReelStatus; readError?: null; adopt?: boolean; since?: string }): Promise<Saved> {
    const fields: Record<string, unknown> = {};
    if (patch.title !== undefined) {
        const title = patch.title.trim().slice(0, 120);
        fields.title = title || 'Untitled hand';
    }
    if (patch.doc !== undefined) {
        if (!validDoc(patch.doc)) return { ok: false, error: 'That reel doesn’t look right.' };
        fields.doc = patch.doc;
        // A table replay's length follows its hand: keep the row's in step for the library.
        if (patch.doc.replay) fields.clip_duration_s = Math.round(replayLength(patch.doc.replay) * 100) / 100;
    }
    if (patch.read !== undefined) fields.read = patch.read;
    if (patch.status !== undefined) {
        if (!STATUSES.includes(patch.status)) return { ok: false, error: 'Not a status.' };
        fields.status = patch.status;
    }
    if (patch.readError === null) fields.read_error = null;
    if (!Object.keys(fields).length) return { ok: true, at: new Date().toISOString() };
    // A phone reel's first save here makes it the web's (its doc and read are the web's from now on).
    if (patch.adopt) fields.doc_format = 'web-1';
    const since = typeof patch.since === 'string' && !Number.isNaN(Date.parse(patch.since)) ? patch.since : undefined;
    return update(id, fields, { webOnly: !patch.adopt && (fields.doc !== undefined || fields.read !== undefined), since });
}

/** The row as it is now, while the editor waits for the read; with a signed clip URL once there is a clip. */
export async function pollReel(id: string): Promise<{ draft: ReelDraft; clipUrl: string | null } | null> {
    const draft = await getReel(id);
    if (!draft) return null;
    return { draft, clipUrl: await signedUrl('hand-clips', draft.clipPath) };
}

/** Records an export the browser has uploaded to reel-exports, and the captions written for it. */
export async function markExported(id: string, exportPath: string, captions: Partial<Record<Platform, string>> | null): Promise<Saved> {
    const user = await getUser();
    if (!isDemo() && (!user || !exportPath.startsWith(`${user.id}/${id}.`))) return { ok: false, error: 'That export isn’t yours.' };
    return update(id, {
        export_path: exportPath,
        exported_at: new Date().toISOString(),
        ...(captions ? { captions: cleanCaptions(captions) } : {}),
    });
}

function cleanCaptions(c: Partial<Record<Platform, string>>): Partial<Record<Platform, string>> {
    return Object.fromEntries(PLATFORMS.filter((p) => typeof c[p] === 'string').map((p) => [p, c[p]!.slice(0, 2200)]));
}

/** Ready to post's caption edits. */
export async function saveCaptions(id: string, captions: Partial<Record<Platform, string>>): Promise<Saved> {
    return update(id, { captions: cleanCaptions(captions) });
}

/** Ready to post's switches, which live on the doc: the watermark (for the next export) and featureOk. */
export async function saveDocFlags(id: string, flags: { watermark?: boolean; featureOk?: boolean }): Promise<Saved> {
    if (isDemo()) return { ok: false, error: 'Demo mode doesn’t save.' };
    const draft = await getReel(id);
    if (!draft) return { ok: false, error: 'This reel is gone, or isn’t yours.' };
    const doc: ReelDoc = {
        ...draft.doc,
        ...(typeof flags.watermark === 'boolean' ? { watermark: flags.watermark } : {}),
        ...(typeof flags.featureOk === 'boolean' ? { featureOk: flags.featureOk } : {}),
    };
    // A phone reel's doc here is the converted one (lib/reel/from-mobile.ts): saving it makes the reel the web's.
    return update(id, { doc, ...(draft.origin === 'phone' ? { doc_format: 'web-1', read: draft.read } : {}) });
}
