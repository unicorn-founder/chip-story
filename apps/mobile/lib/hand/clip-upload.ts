// lib/hand/clip-upload.ts
//
// Every clip a hand reel is read from is kept in Storage too: a 1080p HEVC copy
// made on the phone (video.ts encodeForUpload), uploaded to the private
// hand-clips bucket at `{user_id}/{draft_id}.mp4`, with a hand_clips row beside
// it (migration 20261109120000_hand_clips). It starts once the read is under
// way, after the app has its own copy of the clip, and never holds the read up.
//
// The upload runs in an iOS background session, so it carries on while the app
// is suspended. If the app was closed first, resumeClipUploads (run with
// resumeReads, at start-up and whenever the app comes back) finds the file
// already there or starts again. Clips go one at a time, so a backlog of old
// drafts doesn't encode all at once.
//
// The same row records the Ready sheet's "Let Poker Creator feature this hand"
// switch: whether the user left it on, when, and which wording they saw (its
// version and the language it was shown in: "2026-11-09 de"). It starts from
// the account's setting (user_metadata.feature_hands, on unless turned off in
// Profile); turning that off withdraws every clip.

import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '@/services/supabase';
import { CLIP_DIR, allDrafts, draftRestored, getDraft, updateHandDraft, workDir, type ClipUpload, type HandDraft } from '@/lib/hand/store';
import { encodeForUpload } from '@/lib/hand/video';
import { lang, t } from '@/lib/i18n';

const BUCKET = 'hand-clips';
/** Tries per clip, interrupted ones included, before it is left alone. */
const MAX_ATTEMPTS = 5;
/** The version of the Ready sheet's featuring wording; change it whenever that wording changes. */
export const FEATURE_TERMS = '2026-11-09';
/** What a row records as the wording the user saw: its version, and the language it was in. */
const termsSeen = () => `${FEATURE_TERMS} ${lang}`;

const queued = new Set<string>();
let queue: Promise<void> = Promise.resolve();

/** Queues the clip of a draft for upload, unless it is up already, queued, or given up on. */
export function uploadClip(id: string) {
    const d = getDraft(id);
    if (!d || queued.has(id) || d.clip.upload?.state === 'done') return;
    // Still the Photos original: wait for the app's own copy (read.ts keepClip).
    if (!d.clip.uri.startsWith(CLIP_DIR)) return;
    if ((d.clip.upload?.attempts ?? 0) >= MAX_ATTEMPTS) return;
    queued.add(id);
    queue = queue.then(() => send(id)).finally(() => queued.delete(id));
}

/** Uploads every clip that should be up and isn't. */
export async function resumeClipUploads() {
    await draftRestored;
    for (const d of allDrafts()) uploadClip(d.id);
}

async function send(id: string) {
    const set = (upload: ClipUpload) => updateHandDraft((x) => ({ ...x, clip: { ...x.clip, upload } }), id);
    const d = getDraft(id);
    if (!d) return;
    const attempts = (d.clip.upload?.attempts ?? 0) + 1;
    // One file per try: a try still finishing (after a dev reload, say) never writes into another's.
    const file = `${workDir(id)}upload-${attempts}.mp4`;
    try {
        const { data: { session } } = await supabase.auth.getSession();
        // Signed out: tried again once someone signs in and the app comes back.
        if (!session) return;
        const userId = session.user.id;
        const path = `${userId}/${id}.mp4`;
        // An earlier try may have finished after the app was closed.
        const { data: there } = await supabase.storage.from(BUCKET).exists(path);
        if (!there) {
            set({ state: 'encoding', attempts });
            await FileSystem.makeDirectoryAsync(workDir(id), { intermediates: true });
            await encodeForUpload(d.clip.uri, file);
            // Called off while it encoded (read.ts cancelRead): nothing goes up.
            if (!getDraft(id)) return;
            const info = await FileSystem.getInfoAsync(file);
            await saveRow(d, userId, { bytes: info.exists ? info.size : null });

            set({ state: 'uploading', attempts });
            const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
            if (signError || !signed) throw signError ?? new Error('No upload URL');
            const res = await FileSystem.uploadAsync(signed.signedUrl, file, {
                httpMethod: 'PUT',
                uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
                sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
                headers: { 'Content-Type': 'video/mp4', 'x-upsert': 'false' },
            });
            // "Already exists": an earlier try landed after all.
            if (res.status >= 300 && !/already exists|duplicate/i.test(res.body)) throw new Error(`Upload failed (${res.status}): ${res.body.slice(0, 200)}`);
        }
        if (!getDraft(id)) return;
        await saveRow(getDraft(id) ?? d, userId, { status: 'uploaded' });
        set({ state: 'done', attempts });
    } catch (e) {
        set({ state: 'failed', attempts });
        if (__DEV__) console.warn('[clip-upload]', id, e);
    } finally {
        await FileSystem.deleteAsync(file, { idempotent: true }).catch(() => {});
    }
}

/** Creates or updates the clip's row, carrying the draft's featuring choice along. */
async function saveRow(d: HandDraft, userId: string, extra: Record<string, unknown>) {
    const { error } = await supabase.from('hand_clips').upsert({
        user_id: userId,
        draft_id: d.id,
        path: `${userId}/${d.id}.mp4`,
        duration_s: d.clip.duration > 0 ? d.clip.duration : null,
        filmed_at: d.clip.createdAt ? new Date(d.clip.createdAt).toISOString() : null,
        ...(d.feature ? { feature_ok: d.feature.ok, feature_ok_at: new Date(d.feature.at).toISOString(), feature_terms: termsSeen() } : {}),
        updated_at: new Date().toISOString(),
        ...extra,
    }, { onConflict: 'user_id,draft_id' });
    if (error) throw error;
}

/** The account's default for the featuring switch: on unless the user turned it off in Profile. */
export async function featureDefault(): Promise<boolean> {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.user.user_metadata?.feature_hands !== false;
}

/**
 * Records the Ready sheet's featuring switch for a draft: on the draft at once,
 * and on its row (made now if the upload hasn't got that far; a failure here is
 * caught up by the upload, which writes the draft's choice along).
 */
export async function recordFeature(id: string, ok: boolean) {
    updateHandDraft((x) => ({ ...x, feature: { ok, at: Date.now() } }), id);
    const d = getDraft(id);
    const { data: { session } } = await supabase.auth.getSession();
    if (!d || !session) return;
    await saveRow(d, session.user.id, {}).catch((e) => { if (__DEV__) console.warn('[clip-upload] feature', id, e); });
}

/**
 * The account-level switch in Profile. Off withdraws every clip: rows and
 * drafts both, so a pending upload can't write an old "yes" back. On only
 * changes what new reels start with.
 */
export async function setFeatureHands(on: boolean) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error(t.reel.errors.signInFirst);
    const { error } = await supabase.auth.updateUser({ data: { feature_hands: on } });
    if (error) throw error;
    if (on) return;
    const at = Date.now();
    for (const d of allDrafts()) {
        if (d.feature?.ok) updateHandDraft((x) => ({ ...x, feature: { ok: false, at } }), d.id);
    }
    const { error: rowsError } = await supabase.from('hand_clips')
        .update({ feature_ok: false, feature_ok_at: new Date(at).toISOString(), feature_terms: termsSeen(), updated_at: new Date(at).toISOString() })
        .eq('user_id', session.user.id)
        .eq('feature_ok', true);
    if (rowsError) throw rowsError;
}
