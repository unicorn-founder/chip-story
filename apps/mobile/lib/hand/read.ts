// lib/hand/read.ts
//
// The read job: sample the clip, tile the frames into a mosaic, upload it to
// our own Supabase Storage (chip-photos — the route rejects any other host),
// and stream /api/runout/read. It runs detached from any screen and reports
// into the draft store, so "Leave it running" can close the reading screen and
// the editor picks the result up later.

import * as FileSystem from 'expo-file-system/legacy';
import { fetch as expoFetch } from 'expo/fetch';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import * as Crypto from 'expo-crypto';
import { applyResult, getHandDraft, newDraft, setHandDraft, updateHandDraft, type Clip, type RunoutResult } from '@/lib/hand/store';
import { prefillFromLive } from '@/lib/hand/live';
import { COLS, buildMosaic, probeDuration, sampleClip } from '@/lib/hand/video';

const READ_PATH = '/api/runout/read';
const BUCKET = 'chip-photos';

/** Working directory for one draft: frames, mosaic, overlay PNGs, the export. */
export function workDir(id: string): string {
    return `${FileSystem.cacheDirectory}hand-reel/${id}/`;
}

const running = new Set<string>();

/** Start (or restart after an error) the read for the current draft. */
export function startRead(id: string) {
    if (running.has(id)) return;
    running.add(id);
    void runRead(id).finally(() => running.delete(id));
}

export function isReading(id: string): boolean {
    return running.has(id);
}

async function runRead(id: string) {
    const set = (step: Parameters<typeof updateHandDraft>[0]) => updateHandDraft(step, id);
    try {
        const d = getHandDraft();
        if (!d || d.id !== id) return;
        set((x) => ({ ...x, read: { step: 'sampling' } }));

        let frames = d.frames;
        if (!frames) {
            const duration = d.clip.duration > 0 ? d.clip.duration : await probeDuration(d.clip.uri);
            const dir = `${workDir(id)}frames/`;
            const { fps, count } = await sampleClip(d.clip.uri, duration, dir);
            frames = { dir, fps, count };
            const fs = frames;
            set((x) => ({ ...x, clip: { ...x.clip, duration }, frames: fs }));
        }
        set((x) => ({ ...x, read: { step: 'uploading', frameCount: frames.count } }));

        const mosaic = `${workDir(id)}mosaic.jpg`;
        await buildMosaic(frames.dir, frames.count, mosaic);
        const mosaicUrl = await upload(mosaic, id);

        const { data: { session } } = await supabase.auth.getSession();
        // A holder, not a `let`: TS does not see assignments made inside the callback.
        const got: { result: RunoutResult | null } = { result: null };
        await postStream(READ_PATH, { mosaicUrl, fps: frames.fps, cols: COLS, frameCount: frames.count }, session?.access_token, (ev) => {
            if (ev.phase === 'frames') set((x) => ({ ...x, read: { ...x.read, step: 'overview' } }));
            else if (ev.phase === 'overview' || ev.phase === 'zoom') set((x) => ({ ...x, read: { ...x.read, step: 'board' } }));
            else if (ev.phase === 'result') got.result = ev as unknown as RunoutResult;
            else if (ev.phase === 'error') throw new Error(String(ev.error ?? 'The read failed.'));
        });
        const r = got.result;
        if (!r) throw new Error('The read ended without a result.');
        set((x) => ({ ...applyResult(x, r), read: { step: 'done', frameCount: frames.count, result: r } }));
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Something went wrong.';
        set((x) => ({ ...x, read: { ...x.read, step: 'error', error: message } }));
    }
}

async function upload(fileUri: string, id: string): Promise<string> {
    const { data: { user } } = await supabase.auth.getUser();
    // Storage only accepts uploads into the user's own folder; a lapsed session would
    // otherwise surface as a row-level security error.
    if (!user) throw new Error('Your session expired. Sign in again to read the clip.');
    const path = `runouts/${user.id}/${id}.jpg`;
    const bytes = new Uint8Array(await (await fetch(fileUri)).arrayBuffer());
    // Storage answers 429 in bursts; a few seconds later it takes the upload.
    for (let attempt = 1; ; attempt++) {
        const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
        if (!error) break;
        if (attempt >= 3) throw new Error(`Upload failed: ${error.message}`);
        await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** NDJSON over expo/fetch, the same reader chip-processing uses for /api/chips/scan. */
async function postStream(path: string, body: unknown, token: string | undefined, onEvent: (ev: Record<string, unknown>) => void) {
    const res = await expoFetch(`${API_BASE_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
    });
    if (res.status === 401) throw new Error('Sign in again to read the clip.');
    if (!res.ok) throw new Error(`The reader answered ${res.status}.`);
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

/** Start a new hand reel from a clip: replace the draft, fill from Live, start reading. */
export function startHand(clip: Clip): string {
    const id = Crypto.randomUUID();
    setHandDraft(newDraft(id, clip));
    void prefillFromLive(id);
    startRead(id);
    return id;
}
