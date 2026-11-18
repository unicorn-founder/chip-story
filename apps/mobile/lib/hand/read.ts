// lib/hand/read.ts
//
// The read job: sample the clip, tile the frames into a mosaic, upload it to
// our own Supabase Storage (chip-photos — the route rejects any other host),
// and stream /api/runout/read. It runs detached from any screen and reports
// into the draft store, so "Leave it running" can close the reading screen and
// the editor picks the result up later.
//
// iOS suspends the app a few seconds after it leaves the foreground, which
// drops the stream. The server finishes the read anyway and keeps the outcome
// (table runout_reads, keyed by the draft id); the app collects it when it
// comes back (resumeReads). When it's done the server sends a push
// notification (lib/push.ts) if this device registered for them; otherwise a
// read that finishes while the app is still alive in the background posts a
// local notification. Both are in the app's language: the request carries it
// (`lang`) for the server's push. Errors the server sends are shown as sent,
// except a plan's limit (a 429), which the app words itself in its language.
//
// The reading screen's X stops a read for good (cancelRead): the work on the
// phone stops at its next step, the stream is dropped, the draft goes, and the
// server is told (/api/runout/cancel) so its read stops too, without a push.

import * as FileSystem from 'expo-file-system/legacy';
import { fetch as expoFetch } from 'expo/fetch';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import {
    CLIP_DIR, allDrafts, applyResult, deleteDraft, draftRestored, getDraft, newDraft, setHandDraft, updateHandDraft, workDir, type Clip, type RunoutResult,
} from '@/lib/hand/store';
import { prefillFromLive } from '@/lib/hand/live';
import { COLS, analyzeLoudness, buildMosaic, probeDuration, sampleClip } from '@/lib/hand/video';
import { pushReady, registerPush } from '@/lib/push';
import { resumeClipUploads, uploadClip } from '@/lib/hand/clip-upload';
import { lang, t } from '@/lib/i18n';
import { analytics } from '@/services/mixpanel';

const READ_PATH = '/api/runout/read';
const CANCEL_PATH = '/api/runout/cancel';
const BUCKET = 'chip-photos';

export { workDir };

const running = new Set<string>();
/** Reads stopped with cancelRead: whatever step they were at, they go no further. */
const cancelled = new Set<string>();
/** The open stream of each read, so a cancel can drop it. */
const streams = new Map<string, AbortController>();

/** A read to leave alone: cancelled, or its draft deleted. */
const gone = (id: string) => cancelled.has(id) || !getDraft(id);

/**
 * An error the reader's answer itself raised (signed out, a refusal), as
 * opposed to the stream dropping: it fails the read rather than collecting it.
 * Marked, not matched by its words, which are in the app's language.
 */
const refused = (message: string) => Object.assign(new Error(message), { refused: true });
const isRefused = (e: unknown) => e instanceof Error && (e as Error & { refused?: boolean }).refused === true;

/**
 * Copies the picked clip into the app's own storage, so the editor's player and
 * the export can open it later, after a restart too. A failed copy keeps the
 * original; the read itself only needs it now.
 */
async function keepClip(id: string, uri: string): Promise<string> {
    if (uri.startsWith(CLIP_DIR)) return uri;
    try {
        await FileSystem.makeDirectoryAsync(CLIP_DIR, { intermediates: true });
        const ext = /\.([a-z0-9]{2,4})$/i.exec(uri)?.[1]?.toLowerCase() ?? 'mov';
        const dest = `${CLIP_DIR}${id}.${ext}`;
        await FileSystem.copyAsync({ from: uri, to: dest });
        return dest;
    } catch {
        return uri;
    }
}

/** Start (or restart after an error) the read for the current draft. */
export function startRead(id: string) {
    if (running.has(id)) return;
    running.add(id);
    // Started by the user: a fresh read, with its own one automatic retry.
    const again = getDraft(id)?.read.step === 'error';
    updateHandDraft((x) => ({ ...x, read: { ...x.read, retried: false } }), id);
    void (async () => {
        // "Try again" after the app lost track of a read the server finished: use that result.
        const row = again ? await kept(id).catch(() => null) : null;
        if (row?.result) { finish(id, row.result); return; }
        await runRead(id);
    })().finally(() => running.delete(id));
}

export function isReading(id: string): boolean {
    return running.has(id);
}

async function runRead(id: string) {
    const set = (step: Parameters<typeof updateHandDraft>[0]) => updateHandDraft(step, id);
    try {
        const d = getDraft(id);
        if (!d) return;
        const clipUri = d.clip.uri;
        // A read run again after a dropped connection keeps its start time and its one retry.
        set((x) => ({ ...x, readSeen: false, read: { step: 'sampling', startedAt: x.read.retried ? x.read.startedAt : Date.now(), retried: x.read.retried } }));
        // The copy runs alongside sampling, which reads the original while it still may.
        const copied = keepClip(id, clipUri).then((kept) => {
            if (kept !== clipUri) set((x) => ({ ...x, clip: { ...x.clip, uri: kept } }));
        });

        let frames = d.frames;
        if (!frames) {
            const duration = d.clip.duration > 0 ? d.clip.duration : await probeDuration(clipUri);
            const dir = `${workDir(id)}frames/`;
            const { fps, count } = await sampleClip(clipUri, duration, dir);
            frames = { dir, fps, count };
            const fs = frames;
            if (gone(id)) return;
            set((x) => ({ ...x, clip: { ...x.clip, duration }, frames: fs }));
            // The clip's loudness, while the original is at hand: where the players react,
            // which auto sounds keep clear of (lib/hand/autosound). Never holds the read up.
            void analyzeLoudness(clipUri, `${workDir(id)}loudness.txt`).then((loudness) => set((x) => ({ ...x, loudness })), () => {});
        }
        set((x) => ({ ...x, read: { ...x.read, step: 'uploading', frameCount: frames.count } }));

        const mosaic = `${workDir(id)}mosaic.jpg`;
        await buildMosaic(frames.dir, frames.count, mosaic);
        if (gone(id)) return;
        const mosaicUrl = await upload(mosaic, id);
        if (gone(id)) return;
        // The clip itself goes up too, once the app has its copy (lib/hand/clip-upload).
        // Started after sampling, so the two don't share the encoder; never awaited.
        void copied.then(() => uploadClip(id));

        const { data: { session } } = await supabase.auth.getSession();
        // The server pushes when it's done if this device is registered for it.
        const notify = pushReady();
        // A holder, not a `let`: TS does not see assignments made inside the callback.
        const got: { result: RunoutResult | null; failed: string | null } = { result: null, failed: null };
        set((x) => ({ ...x, read: { ...x.read, sentAt: Date.now() } }));
        // Marked sent first, so a cancel from here on tells the server too.
        if (gone(id)) return;
        const stream = new AbortController();
        streams.set(id, stream);
        try {
            await postStream(READ_PATH, { mosaicUrl, fps: frames.fps, cols: COLS, frameCount: frames.count, jobId: id, notify, lang }, session?.access_token, stream.signal, () => {
                // The server has the read: from here it finishes there even if this stream drops.
                set((x) => ({ ...x, read: { ...x.read, requestedAt: Date.now(), push: notify } }));
            }, (ev) => {
                if (ev.phase === 'frames') set((x) => ({ ...x, read: { ...x.read, step: 'overview' } }));
                else if (ev.phase === 'overview' || ev.phase === 'zoom') set((x) => ({ ...x, read: { ...x.read, step: 'board' } }));
                else if (ev.phase === 'result') got.result = ev as unknown as RunoutResult;
                else if (ev.phase === 'error') got.failed = String(ev.error ?? t.reel.read.failed);
            });
        } catch (e) {
            if (gone(id)) return;
            if (__DEV__) console.warn('[hand read] the stream ended with an error:', e);
            // The stream can error as it closes, after the result came through: use it.
            if (got.result) { finish(id, got.result); return; }
            if (got.failed) throw new Error(got.failed);
            if (isRefused(e)) throw e;
            // The stream dropped (the app was suspended, the network blinked). The server
            // carries on and keeps the outcome, so collect it — also when no answer came at
            // all: the app may have been suspended after the request left, and the server
            // marks a read it took. collect() says so if it never arrived.
            await collect(id);
            return;
        } finally {
            streams.delete(id);
        }
        if (gone(id)) return;
        if (got.failed) throw new Error(got.failed);
        const r = got.result;
        if (!r) { await collect(id); return; }
        finish(id, r);
    } catch (e) {
        fail(id, e instanceof Error ? e.message : t.common.somethingWentWrong);
    }
}

function finish(id: string, r: RunoutResult) {
    if (gone(id)) return;
    const pushed = !!getDraft(id)?.read.push;
    updateHandDraft((x) => ({ ...applyResult(x, r), read: { step: 'done', frameCount: x.frames?.count, result: r, startedAt: x.read.startedAt } }), id);
    if (!pushed) void notifyIfAway(id, t.reel.read.readyTitle, t.reel.read.readyBody);
}

function fail(id: string, message: string) {
    if (gone(id)) return;
    // Set only once the server took the read: one that never reached it sends no push.
    const pushed = !!getDraft(id)?.read.push;
    updateHandDraft((x) => ({ ...x, read: { ...x.read, step: 'error', error: message } }), id);
    if (!pushed) void notifyIfAway(id, t.reel.read.failedTitle, t.reel.read.failedBody);
}

/** How long a read the server is still working on may take before we give up waiting. */
const COLLECT_FOR_MS = 6 * 60 * 1000;
/** A read the server took is marked within a second or two; none after this, it never arrived. */
const ARRIVED_WITHIN_MS = 15_000;

interface Kept { result: RunoutResult | null; error: string | null }

/** What the server kept for this read: a row once it took it, the outcome once it's done. */
async function kept(id: string): Promise<Kept | null> {
    const { data } = await supabase.from('runout_reads').select('result, error').eq('job_id', id).maybeSingle();
    return data as Kept | null;
}

/** Waits for the outcome the server kept for this read (table runout_reads). */
async function collect(id: string) {
    const read = getDraft(id)?.read;
    const answered = !!read?.requestedAt;
    const since = read?.requestedAt ?? read?.sentAt ?? Date.now();
    for (;;) {
        if (!getDraft(id)) return;
        const { data, error } = await supabase.from('runout_reads').select('result, error').eq('job_id', id).maybeSingle();
        // Nowhere to collect from (the table isn't there, or no access): read it again,
        // once, rather than make the user tap Try again.
        if (error) {
            if (__DEV__) console.warn('[hand read] cannot collect the kept read:', error.message);
            const d = getDraft(id);
            if (d && !d.read.retried) {
                updateHandDraft((x) => ({ ...x, read: { ...x.read, retried: true } }), id);
                await runRead(id);
                return;
            }
            fail(id, t.reel.read.dropped);
            return;
        }
        if (data?.result) { finish(id, data.result as RunoutResult); return; }
        if (data?.error) { fail(id, data.error); return; }
        const waited = Date.now() - since;
        // Never answered and never marked: the request didn't get there.
        if (!data && !answered && waited > ARRIVED_WITHIN_MS) { fail(id, t.reel.read.unreachable); return; }
        // Asked at least once, however long the app was away: the outcome may be there.
        if (waited > COLLECT_FOR_MS) { fail(id, t.reel.read.interrupted); return; }
        await new Promise((r) => setTimeout(r, 4000));
    }
}

/**
 * Picks up a read that was cut off: the app was suspended or closed mid-read.
 * One the server took is collected; one that never reached it starts again.
 * Runs at start-up and whenever the app comes back to the front.
 */
export async function resumeReads() {
    await draftRestored;
    for (const d of allDrafts()) {
        if (running.has(d.id) || d.read.step === 'done' || d.read.step === 'error' || d.origin === 'web') continue;
        running.add(d.id);
        void (async () => {
            // Sent but never answered (the app was closed waiting): the server may have it.
            const took = d.read.requestedAt || (d.read.sentAt && await kept(d.id).catch(() => null));
            if (took) await collect(d.id);
            else await runRead(d.id);
        })().catch((e) => fail(d.id, e instanceof Error ? e.message : t.common.somethingWentWrong)).finally(() => running.delete(d.id));
    }
    void resumeClipUploads();
}

AppState.addEventListener('change', (s) => { if (s === 'active') void resumeReads(); });

/** A local notification, but only when the app isn't in front (it shows its own banner then). */
async function notifyIfAway(id: string, title: string, body: string) {
    if (AppState.currentState === 'active') return;
    try {
        const { granted } = await Notifications.getPermissionsAsync();
        if (!granted) return;
        await Notifications.scheduleNotificationAsync({ content: { title, body, data: { url: '/hand/reading', draftId: id } }, trigger: null });
    } catch {
        // A missed notification is not worth failing the read over.
    }
}

/**
 * Asked when the user leaves a read running: so we can say when it's done.
 * Once allowed, the device registers for pushes, which reach it when it's closed.
 */
export async function askToNotify(): Promise<void> {
    try {
        const current = await Notifications.getPermissionsAsync();
        if (!current.granted && current.canAskAgain) await Notifications.requestPermissionsAsync();
        await registerPush();
    } catch {
        // Not asking is fine; the in-app banner still shows the read.
    }
}

/**
 * Stops a read for good (the reading screen's X, or deleting a draft that's
 * still reading). The draft goes with its copy of the clip, frames and mosaic,
 * the stream is dropped and nothing is notified. The server is told so the read
 * it may have stops too, the use comes back and the clip it may have uploaded is
 * deleted; when it can't be told (offline, or an older backend), its read
 * finishes there unseen.
 */
export async function cancelRead(id: string): Promise<void> {
    cancelled.add(id);
    streams.get(id)?.abort();
    deleteDraft(id);
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const res = await expoFetch(`${API_BASE_URL}${CANCEL_PATH}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ jobId: id }),
        });
        if (!res.ok && __DEV__) console.warn('[hand read] the server did not take the cancel:', res.status);
    } catch (e) {
        if (__DEV__) console.warn('[hand read] could not tell the server to stop the read:', e);
    }
}

async function upload(fileUri: string, id: string): Promise<string> {
    const { data: { user } } = await supabase.auth.getUser();
    // Storage only accepts uploads into the user's own folder; a lapsed session would
    // otherwise surface as a row-level security error.
    if (!user) throw new Error(t.reel.read.sessionExpired);
    // A new name per upload: the bucket's policies let a user add files to their folder
    // but not replace one, and "Try again" on a draft would otherwise reuse its name.
    const path = `runouts/${user.id}/${id}-${Date.now().toString(36)}.jpg`;
    const bytes = new Uint8Array(await (await fetch(fileUri)).arrayBuffer());
    // Storage answers 429 in bursts; a few seconds later it takes the upload.
    for (let attempt = 1; ; attempt++) {
        const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
        if (!error) break;
        // An earlier attempt that timed out on our side may have landed: it's there.
        if (/already exists|duplicate/i.test(error.message)) break;
        if (attempt >= 3) throw new Error(t.reel.read.uploadFailed(error.message));
        await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** NDJSON over expo/fetch, the same reader chip-processing uses for /api/chips/scan. */
async function postStream(path: string, body: unknown, token: string | undefined, signal: AbortSignal, onOpen: () => void, onEvent: (ev: Record<string, unknown>) => void) {
    const res = await expoFetch(`${API_BASE_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
        signal,
    });
    if (res.status === 401) throw refused(t.reel.read.signInAgain);
    if (res.status === 429) {
        // The plan's reads are used. The server's own words are English only, so say it here from its numbers.
        const body = await res.json().catch(() => null) as { limit?: unknown; plan?: unknown } | null;
        const limit = typeof body?.limit === 'number' ? body.limit : null;
        if (limit !== null) throw refused(body?.plan === 'free' ? t.reel.read.freeReadsUsed(limit) : t.reel.read.readsUsed(limit));
    }
    if (!res.ok) throw refused(t.reel.read.answered(res.status));
    onOpen();
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (line) onEvent(JSON.parse(line));
        }
    }
    const tail = buffer.trim();
    if (tail) onEvent(JSON.parse(tail));
}

/**
 * Start a new hand reel from a clip: replace the draft, fill from Live, start
 * reading. `source`: filmed in the app or picked from Photos, for hand_started
 * (the read's own outcome is the backend's hand_read).
 */
export function startHand(clip: Clip, source: 'camera' | 'library'): string {
    void analytics.track('hand_started', { source, seconds: Math.round(clip.duration) });
    const id = Crypto.randomUUID();
    setHandDraft(newDraft(id, clip));
    void prefillFromLive(id);
    startRead(id);
    return id;
}
