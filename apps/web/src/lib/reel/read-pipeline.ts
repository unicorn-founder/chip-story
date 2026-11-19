// src/lib/reel/read-pipeline.ts
//
// The hand read, in the browser: what the phone does in apps/mobile/lib/hand/
// read.ts and video.ts, with a hidden <video> and a <canvas> where the phone
// has ffmpeg. A clip becomes a reel_drafts row, the file goes to hand-clips,
// a mosaic of sampled frames goes to chip-photos (the read route only fetches
// from our own Storage), and /api/runout/read reads it through the proxy.
//
// The mosaic is built exactly like the phone's (same rate, frame cap, tile
// width and pixel budget), because the reader's accuracy was measured on
// those. A canvas also has a size limit the phone doesn't, so tiles shrink
// further when a side would pass 16384 px.
//
// The server finishes a read even when the stream drops (a closed tab, a
// network blip, the proxy's 300 s limit) and keeps the outcome in
// runout_reads under the draft's id. A stream that ends without an answer is
// collected from there; resumeReads() collects the ones a closed tab left.
//
// Browser only: it needs document, canvas and the user's browser session.

import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/browser';
import { BackendCallError, streamBackend } from '@/lib/backend';
import { captionsFor, firstDoc, hookIdeas } from '@/lib/reel/hand';
import type { ReadResult, ReelDoc } from '@/lib/reel/types';

export const MAX_CLIP_BYTES = 250 * 1024 * 1024;
export const MAX_CLIP_SECONDS = 5 * 60;
export const MIN_CLIP_SECONDS = 1;

const COLS = 10;
const MAX_FRAMES = 300;
const MAX_FPS = 6;
const MAX_TILE_WIDTH = 720;
const MIN_TILE_WIDTH = 320;
const MOSAIC_PIXEL_BUDGET = 160e6;
const MAX_CANVAS_SIDE = 16384;
/** The route refuses mosaics past 20 MB. */
const MAX_MOSAIC_BYTES = 18 * 1024 * 1024;

/** How long a read the server took may run before we stop waiting for it. */
const COLLECT_FOR_MS = 6 * 60 * 1000;
/** The server marks a read it took within a second or two; nothing after this, it never arrived. */
const ARRIVED_WITHIN_MS = 15_000;
const POLL_MS = 4000;

export interface ClipInfo {
    duration: number;
    width: number;
    height: number;
}

export type ReadStep = 'uploading' | 'frames' | 'sending' | 'hands' | 'board' | 'collecting';

export interface ReadProgress {
    step: ReadStep;
    draftId: string;
    /** Bytes of the clip uploaded so far, of `total`. */
    loaded: number;
    total: number;
    /** Share of the mosaic's frames drawn, 0..1. */
    frames: number;
}

export interface ReadOutcome {
    draftId: string;
    status: 'ready' | 'needs_check' | 'failed';
    /** Cards the read wasn't sure of. */
    unsure: number;
    error?: string;
    /** The read was turned down because the Free plan's reads are used (the backend's 429 with upgrade). */
    upgrade?: boolean;
}

/** A hook a template asked for: `prefer` picks the read's own idea that contains it, `hook` is the fallback line. */
export interface TemplateHook {
    hook?: string;
    prefer?: string;
}

/** The upload stopped because the connection did; trying again starts it over. */
export class UploadInterrupted extends Error {
    constructor(public fraction: number) {
        super('The connection dropped.');
    }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
const aborted = () => new DOMException('Cancelled', 'AbortError');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let cached: SupabaseClient | null = null;
const client = () => (cached ??= createClient());

async function userId(sb: SupabaseClient): Promise<string> {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) throw new Error('You’re signed out. Sign in again, then try again.');
    return user.id;
}

/** The clip's extension and type as Storage keeps them, or null for a file we don't read. */
export function clipType(file: File): { ext: 'mp4' | 'mov' | 'webm'; mime: string } | null {
    const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
    if (file.type === 'video/mp4' || file.type === 'video/x-m4v' || ext === 'mp4' || ext === 'm4v') return { ext: 'mp4', mime: 'video/mp4' };
    if (file.type === 'video/quicktime' || ext === 'mov') return { ext: 'mov', mime: 'video/quicktime' };
    if (file.type === 'video/webm' || ext === 'webm') return { ext: 'webm', mime: 'video/webm' };
    return null;
}

// ---- Video ---------------------------------------------------------------------

function openVideo(src: string): Promise<HTMLVideoElement> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        // A signed Storage URL is another origin: without this the canvas is tainted and can't be exported.
        if (!src.startsWith('blob:')) video.crossOrigin = 'anonymous';
        video.onloadedmetadata = () => resolve(video);
        video.onerror = () => reject(new Error('This browser can’t play that clip. Export it as an MP4 (H.264) and try again.'));
        video.src = src;
    });
}

function closeVideo(video: HTMLVideoElement) {
    video.removeAttribute('src');
    video.load();
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { cleanup(); reject(new Error('We couldn’t read frames from that clip.')); }, 10_000);
        const done = () => { cleanup(); resolve(); };
        const failed = () => { cleanup(); reject(new Error('We couldn’t read frames from that clip.')); };
        const cleanup = () => { clearTimeout(timer); video.removeEventListener('seeked', done); video.removeEventListener('error', failed); };
        video.addEventListener('seeked', done);
        video.addEventListener('error', failed);
        video.currentTime = t;
    });
}

/** Duration and size of a clip (a File or a URL), from the browser's own decoder. */
export async function probeClip(src: File | string): Promise<ClipInfo> {
    const url = typeof src === 'string' ? src : URL.createObjectURL(src);
    const video = await openVideo(url);
    try {
        let duration = video.duration;
        // A recorded WebM can leave its duration out; seeking past the end makes the browser find it.
        if (!Number.isFinite(duration)) {
            await seek(video, 1e9).catch(() => {});
            duration = video.duration;
        }
        if (!(duration > 0) || !video.videoWidth || !video.videoHeight) throw new Error('This browser can’t play that clip. Export it as an MP4 (H.264) and try again.');
        return { duration, width: video.videoWidth, height: video.videoHeight };
    } finally {
        closeVideo(video);
        if (typeof src !== 'string') URL.revokeObjectURL(url);
    }
}

// ---- Mosaic --------------------------------------------------------------------

/** The phone's rate rule: 6 fps, lowered so the clip never passes 300 frames. */
export function samplingFps(duration: number): number {
    return Math.min(MAX_FPS, Math.floor((MAX_FRAMES / duration) * 100) / 100);
}

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

export function mosaicPlan(info: ClipInfo) {
    const fps = samplingFps(info.duration);
    const frameCount = Math.min(MAX_FRAMES, Math.ceil(info.duration * fps));
    const rows = Math.ceil(frameCount / COLS);
    const aspect = info.height / info.width;
    // Worst case a portrait 9:16 tile, as on the phone; never wider than the clip itself.
    const fit = Math.sqrt(MOSAIC_PIXEL_BUDGET / (frameCount * (16 / 9)));
    let tileW = Math.max(MIN_TILE_WIDTH, Math.min(MAX_TILE_WIDTH, even(fit)));
    tileW = Math.min(tileW, even(info.width), even(MAX_CANVAS_SIDE / COLS), even(MAX_CANVAS_SIDE / rows / aspect));
    const tileH = even(tileW * aspect);
    return { fps, frameCount, rows, tileW, tileH };
}

async function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
    for (const quality of [0.85, 0.72, 0.6, 0.45]) {
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
        if (blob && blob.size <= MAX_MOSAIC_BYTES) return blob;
    }
    throw new Error('That clip has too much in it to read in one go. Trim it to the hand and try again.');
}

/** Every sampled frame, tiled row by row, 10 per row, into one JPEG; the last row padded black. */
async function buildMosaic(src: string, info: ClipInfo, onFraction: (f: number) => void, signal: AbortSignal) {
    const plan = mosaicPlan(info);
    const video = await openVideo(src);
    const canvas = document.createElement('canvas');
    try {
        canvas.width = COLS * plan.tileW;
        canvas.height = plan.rows * plan.tileH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('This browser can’t draw the frames. Try the latest Chrome or Safari.');
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < plan.frameCount; i++) {
            if (signal.aborted) throw aborted();
            await seek(video, Math.max(0.001, i / plan.fps));
            ctx.drawImage(video, (i % COLS) * plan.tileW, Math.floor(i / COLS) * plan.tileH, plan.tileW, plan.tileH);
            onFraction((i + 1) / plan.frameCount);
        }
        return { blob: await toJpeg(canvas), fps: plan.fps, frameCount: plan.frameCount };
    } finally {
        closeVideo(video);
        // Lets the browser drop the bitmap now rather than whenever it collects.
        canvas.width = 0;
        canvas.height = 0;
    }
}

// ---- Storage -------------------------------------------------------------------

/** The clip, PUT to a signed upload URL by XHR: fetch can't report upload progress. */
async function uploadClip(sb: SupabaseClient, path: string, file: File, mime: string, onProgress: (loaded: number) => void, signal: AbortSignal): Promise<void> {
    const { data, error } = await sb.storage.from('hand-clips').createSignedUploadUrl(path);
    if (error || !data) throw new Error(error?.message ?? 'We couldn’t start the upload.');
    await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        let sent = 0;
        xhr.open('PUT', data.signedUrl);
        xhr.setRequestHeader('content-type', mime);
        xhr.setRequestHeader('x-upsert', 'false');
        xhr.setRequestHeader('cache-control', 'max-age=3600');
        const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (key) xhr.setRequestHeader('apikey', key);
        xhr.upload.onprogress = (e) => { sent = e.loaded; onProgress(e.loaded); };
        xhr.onload = () => {
            // An earlier attempt whose answer we never got may have landed: it's there.
            if (xhr.status < 300 || /already exists|duplicate/i.test(xhr.responseText)) { onProgress(file.size); resolve(); return; }
            let message = `The upload failed (${xhr.status}).`;
            try { message = (JSON.parse(xhr.responseText) as { message?: string }).message ?? message; } catch { /* not JSON */ }
            reject(new Error(message));
        };
        xhr.onerror = () => reject(new UploadInterrupted(sent / file.size));
        xhr.ontimeout = () => reject(new UploadInterrupted(sent / file.size));
        xhr.onabort = () => reject(aborted());
        if (signal.aborted) { reject(aborted()); return; }
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(file);
    });
}

/** The mosaic into chip-photos, under a new name each time (users may add files there, not replace them). */
async function uploadMosaic(sb: SupabaseClient, uid: string, id: string, blob: Blob): Promise<string> {
    const path = `runouts/${uid}/${id}-${Date.now()}.jpg`;
    // Storage answers 429 in bursts; a few seconds later it takes the upload.
    for (let attempt = 1; ; attempt++) {
        const { error } = await sb.storage.from('chip-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (!error || /already exists|duplicate/i.test(error.message)) break;
        if (attempt >= 3) throw new Error(`We couldn’t send the frames: ${error.message}`);
        await sleep(3000 * attempt);
    }
    return sb.storage.from('chip-photos').getPublicUrl(path).data.publicUrl;
}

/** The poster's width: a still for both apps' lists, sharp at a card's size on a 2× screen. */
const POSTER_W = 480;

/**
 * A still from the middle of the clip into chip-photos, beside the pictures the
 * phone puts on a reel: the reel's preview in the library and on the phone
 * (ReelDoc.poster). Null when it can't be made; the reel works without one.
 */
async function makePoster(sb: SupabaseClient, uid: string, id: string, src: string): Promise<string | null> {
    const canvas = document.createElement('canvas');
    let video: HTMLVideoElement | null = null;
    try {
        video = await openVideo(src);
        await seek(video, Math.max(0.001, (video.duration || 0) / 2));
        const w = video.videoWidth || 9, h = video.videoHeight || 16;
        canvas.width = Math.min(POSTER_W, w);
        canvas.height = Math.round((canvas.width * h) / w);
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.8));
        if (!blob) return null;
        const path = `reels/${uid}/${id}-poster-${Date.now()}.jpg`;
        const { error } = await sb.storage.from('chip-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (error) return null;
        return sb.storage.from('chip-photos').getPublicUrl(path).data.publicUrl;
    } catch {
        return null;
    } finally {
        if (video) closeVideo(video);
        canvas.width = 0;
        canvas.height = 0;
    }
}

// ---- Rows ----------------------------------------------------------------------

async function update(id: string, fields: Record<string, unknown>) {
    const row = { ...fields, updated_at: new Date().toISOString() };
    let { error } = await client().from('reel_drafts').update(row).eq('id', id);
    if (error) {
        await sleep(2000);
        ({ error } = await client().from('reel_drafts').update(row).eq('id', id));
    }
    if (error) throw new Error(`We couldn’t save the reel: ${error.message}`);
}

async function insertDraft(sb: SupabaseClient, title: string, info: ClipInfo, eventId: string | null): Promise<string> {
    const { data, error } = await sb.from('reel_drafts').insert({
        title,
        status: 'uploading',
        event_id: eventId,
        clip_duration_s: Math.round(info.duration * 100) / 100,
        clip_width: info.width,
        clip_height: info.height,
    }).select('id').single();
    if (error?.code === '42P01' || error?.code === 'PGRST205') throw new Error('Reels can’t be saved yet: the database isn’t set up for them.');
    if (error || !data) throw new Error(`We couldn’t start the reel: ${error?.message ?? 'no answer'}`);
    return data.id as string;
}

/** "Hand · Nov 10, 21:40", from when the clip was filmed when the file says so. */
function titleFor(file: File): string {
    const t = file.lastModified > 0 && file.lastModified <= Date.now() ? new Date(file.lastModified) : new Date();
    return `Hand · ${t.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
}

// ---- The read ------------------------------------------------------------------

interface DraftCtx {
    id: string;
    title: string;
    duration: number;
    template?: TemplateHook | null;
    /** The clip's still (makePoster), written into the doc with the read. */
    poster?: string | null;
}

const running = new Set<string>();

/** Whether this tab is reading the draft right now. */
export function isReading(id: string): boolean {
    return running.has(id);
}

function unsureCount(read: ReadResult): number {
    const all = [...(read.sure?.near ?? []), ...(read.sure?.far ?? []), ...(read.sure?.board ?? []), ...(read.others ?? []).flatMap((o) => o.sure ?? [])];
    return all.filter((ok) => ok === false).length;
}

function withHook(doc: ReelDoc, read: ReadResult, template: TemplateHook | null | undefined): ReelDoc {
    if (!template) return doc;
    const preferred = template.prefer ? hookIdeas(read).find((i) => i.includes(template.prefer!)) : undefined;
    const text = preferred ?? template.hook;
    if (!text) return doc;
    return { ...doc, layers: doc.layers.map((l) => (l.id === doc.hookId ? { ...l, text } : l)) };
}

function stripPhase(ev: Record<string, unknown>): ReadResult {
    const rest = { ...ev };
    delete rest.phase;
    return rest as unknown as ReadResult;
}

async function finish(draft: DraftCtx, read: ReadResult): Promise<ReadOutcome> {
    const unsure = unsureCount(read);
    const status = unsure > 0 ? 'needs_check' : 'ready';
    const first = withHook(firstDoc(read, draft.duration), read, draft.template);
    const doc = draft.poster ? { ...first, poster: draft.poster } : first;
    await update(draft.id, { status, read, read_error: null, doc, captions: captionsFor({ read, doc, title: draft.title }) });
    return { draftId: draft.id, status, unsure };
}

async function fail(draft: DraftCtx, message: string): Promise<ReadOutcome> {
    await update(draft.id, { status: 'failed', read_error: message }).catch(() => {});
    return { draftId: draft.id, status: 'failed', unsure: 0, error: message };
}

/** Waits for the outcome the server kept for this read (runout_reads, keyed by the draft id). */
async function collect(draft: DraftCtx, since: number, heard: boolean): Promise<ReadOutcome> {
    for (;;) {
        const { data, error } = await client().from('runout_reads').select('result, error').eq('job_id', draft.id).maybeSingle();
        if (error) return fail(draft, 'We lost track of the read. Try again.');
        if (data?.result) return finish(draft, stripPhase(data.result as Record<string, unknown>));
        if (data?.error) return fail(draft, String(data.error));
        const waited = Date.now() - since;
        // Never answered and never marked: the request didn't get there.
        if (!data && !heard && waited > ARRIVED_WITHIN_MS) return fail(draft, 'The read didn’t reach the server. Try again.');
        if (waited > COLLECT_FOR_MS) return fail(draft, 'The read took too long. Try again.');
        await sleep(POLL_MS);
    }
}

async function readMosaic(draft: DraftCtx, mosaic: { url: string; fps: number; frameCount: number }, onStep: (s: ReadStep) => void): Promise<ReadOutcome> {
    running.add(draft.id);
    try {
        await update(draft.id, { status: 'reading', read_error: null });
        const since = Date.now();
        // A holder, not a `let`: TS doesn't see assignments made inside the callback.
        const got: { result: ReadResult | null; failed: string | null; heard: boolean } = { result: null, failed: null, heard: false };
        onStep('hands');
        try {
            await streamBackend('runout/read', { mosaicUrl: mosaic.url, fps: mosaic.fps, cols: COLS, frameCount: mosaic.frameCount, jobId: draft.id, notify: false, lang: 'en' }, (ev) => {
                got.heard = true;
                if (ev.phase === 'overview' || ev.phase === 'zoom') onStep('board');
                else if (ev.phase === 'result') got.result = stripPhase(ev);
                else if (ev.phase === 'error') got.failed = String(ev.error ?? 'We couldn’t read that clip.');
            });
        } catch (e) {
            // The stream can error as it closes, after the answer came through: use it.
            if (got.result) return await finish(draft, got.result);
            if (got.failed) return await fail(draft, got.failed);
            // The server answered with a refusal (signed out, out of reads): nothing to collect.
            if (e instanceof BackendCallError && e.upgrade) return { ...await fail(draft, e.message), upgrade: true };
            if (e instanceof BackendCallError) return await fail(draft, e.status === 401 ? 'You’re signed out. Sign in again, then try again.' : e.message);
            onStep('collecting');
            return await collect(draft, since, got.heard);
        }
        if (got.result) return await finish(draft, got.result);
        if (got.failed) return await fail(draft, got.failed);
        // The stream ended without an answer (the proxy's time limit): the server is still reading.
        onStep('collecting');
        return await collect(draft, since, got.heard);
    } finally {
        running.delete(draft.id);
    }
}

/**
 * Reads a new clip: the row, the clip and the mosaic, then the read. The clip
 * uploads while the frames are drawn. Throws UploadInterrupted when the
 * connection drops during the upload (the row stays in 'uploading'; pass its
 * `draftId` to try again) and an AbortError when `signal` cancels it.
 */
export async function readClip(file: File, opts: {
    info: ClipInfo;
    eventId: string | null;
    template?: TemplateHook | null;
    draftId?: string | null;
    onProgress: (p: ReadProgress) => void;
    signal: AbortSignal;
}): Promise<ReadOutcome> {
    const type = clipType(file);
    if (!type) throw new Error('That isn’t a video we can read. Use MP4, MOV or WebM.');
    const sb = client();
    const uid = await userId(sb);
    const title = titleFor(file);

    const id = opts.draftId ?? await insertDraft(sb, title, opts.info, opts.eventId);
    const draft: DraftCtx = { id, title, duration: opts.info.duration, template: opts.template };

    const p: ReadProgress = { step: 'uploading', draftId: id, loaded: 0, total: file.size, frames: 0 };
    const emit = (change: Partial<ReadProgress>) => { Object.assign(p, change); opts.onProgress({ ...p }); };
    emit({});

    // Either half failing stops the other; the caller's cancel stops both.
    const inner = new AbortController();
    const stop = () => inner.abort();
    opts.signal.addEventListener('abort', stop, { once: true });
    const path = `${uid}/${id}.${type.ext}`;
    const src = URL.createObjectURL(file);
    try {
        const upload = uploadClip(sb, path, file, type.mime, (loaded) => emit({ loaded }), inner.signal)
            .then(() => update(id, { clip_path: path }));
        const mosaic = buildMosaic(src, opts.info, (frames) => emit({ frames }), inner.signal);
        upload.catch(stop);
        mosaic.catch(() => {});
        await upload;
        if (p.frames < 1) emit({ step: 'frames' });
        let built: Awaited<typeof mosaic>;
        try {
            built = await mosaic;
        } catch (e) {
            if (isAbort(e)) throw e;
            // The clip is up: the reel can still be made with the cards filled in by hand.
            return await fail(draft, e instanceof Error ? e.message : 'We couldn’t read frames from that clip.');
        }
        emit({ step: 'sending' });
        const [url, poster] = await Promise.all([uploadMosaic(sb, uid, id, built.blob), makePoster(sb, uid, id, src)]);
        draft.poster = poster;
        return await readMosaic(draft, { url, fps: built.fps, frameCount: built.frameCount }, (step) => emit({ step }));
    } finally {
        opts.signal.removeEventListener('abort', stop);
        URL.revokeObjectURL(src);
    }
}

/** Reads a draft again from the clip already in Storage: a failed read's "Try again". */
export async function rereadDraft(id: string, opts: { onProgress: (p: ReadProgress) => void; signal: AbortSignal }): Promise<ReadOutcome> {
    const sb = client();
    const uid = await userId(sb);
    const { data: row, error } = await sb.from('reel_drafts').select('id, title, clip_path, clip_duration_s').eq('id', id).maybeSingle();
    if (error || !row) throw new Error('That reel isn’t there any more.');
    if (!row.clip_path) throw new Error('The clip never finished uploading. Upload it again.');
    const { data: signed } = await sb.storage.from('hand-clips').createSignedUrl(row.clip_path as string, 3600);
    if (!signed?.signedUrl) throw new Error('We couldn’t open the clip. Try again in a moment.');

    const p: ReadProgress = { step: 'frames', draftId: id, loaded: 1, total: 1, frames: 0 };
    const emit = (change: Partial<ReadProgress>) => { Object.assign(p, change); opts.onProgress({ ...p }); };
    emit({});
    const info = await probeClip(signed.signedUrl);
    const draft: DraftCtx = { id, title: row.title as string, duration: info.duration };
    await update(id, { status: 'uploading', read_error: null });
    let built: Awaited<ReturnType<typeof buildMosaic>>;
    try {
        built = await buildMosaic(signed.signedUrl, info, (frames) => emit({ frames }), opts.signal);
    } catch (e) {
        if (isAbort(e)) { await update(id, { status: 'failed' }).catch(() => {}); throw e; }
        return fail(draft, e instanceof Error ? e.message : 'We couldn’t read frames from that clip.');
    }
    emit({ step: 'sending' });
    const [url, poster] = await Promise.all([uploadMosaic(sb, uid, id, built.blob), makePoster(sb, uid, id, signed.signedUrl)]);
    draft.poster = poster;
    return readMosaic(draft, { url, fps: built.fps, frameCount: built.frameCount }, (step) => emit({ step }));
}

/**
 * Collects reads a closed tab left in 'reading': the server finished them (or
 * is finishing them) and kept the outcome. Calls `onSettled` as each one is
 * saved. Quietly does nothing without a session or the table.
 */
export async function resumeReads(onSettled?: (o: ReadOutcome) => void): Promise<void> {
    let sb: SupabaseClient;
    try { sb = client(); } catch { return; }
    const { data, error } = await sb.from('reel_drafts').select('id, title, clip_duration_s, updated_at').eq('status', 'reading');
    if (error || !data) return;
    await Promise.all(data.filter((r) => !running.has(r.id as string)).map(async (r) => {
        const draft: DraftCtx = { id: r.id as string, title: r.title as string, duration: Number(r.clip_duration_s ?? 20) };
        running.add(draft.id);
        try {
            // A read is marked 'reading' as it is sent, so the row's last change is when it went.
            onSettled?.(await collect(draft, new Date(r.updated_at as string).getTime(), false));
        } catch {
            // Left for the next visit.
        } finally {
            running.delete(draft.id);
        }
    }));
}
