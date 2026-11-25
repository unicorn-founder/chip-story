// lib/replay/api.ts
//
// The backend's table-replay routes, from the phone: reading a told hand
// (/api/hand/replay), a hand told aloud as text (/api/voice/transcribe), a
// felt, card back or room drawn with Nano Banana
// (/api/hand/image) and a replay's table as a video for the editor's export
// (/api/reel/render, the web studio's own server render, streamed as NDJSON). Each throws an Error with words to
// show, in the app's language: a Free plan's limit (429 with `upgrade`) says
// so, since the server's own words are English.

import { fetch as expoFetch } from 'expo/fetch';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { lang, t } from '@/lib/i18n';
import { replayLength, type ReplayDoc, type ToldHand } from '@/lib/replay/web/replay';
import { tableDoc } from '@/lib/replay/draft';
import { localProfile } from '@/lib/replay/profile';
import { whenActive } from '@/lib/foreground';
import { pushReady } from '@/lib/push';

async function token(): Promise<string> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error(t.replay.errors.signedOut);
    return session.access_token;
}

/** The server's refusal in words to show. */
async function refusal(res: { status: number; json(): Promise<unknown> }, fallback: string): Promise<Error> {
    if (res.status === 401) return new Error(t.replay.errors.signedOut);
    const body = (await res.json().catch(() => null)) as { error?: string; upgrade?: boolean } | null;
    if (res.status === 429 && body?.upgrade) return new Error(t.replay.errors.limit);
    // The routes' 400s explain what's missing in the hand, in English; better than nothing.
    return new Error(lang === 'en' && body?.error ? body.error : fallback);
}

async function post<T>(path: string, body: unknown, fallback: string): Promise<T> {
    const auth = await token();
    let res: Response;
    try {
        res = await fetch(`${API_BASE_URL}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error(t.replay.errors.network);
    }
    if (!res.ok) throw await refusal(res, fallback);
    return (await res.json()) as T;
}

/** What the player told, read into a hand: only what was said (the defaults come later, from fromTold). */
export async function readTold(text: string): Promise<ToldHand> {
    const res = await post<{ told: ToldHand }>('/api/hand/replay', { text, lang }, t.replay.tell.failed);
    return res.told;
}

/** A recording of the hand told aloud (an m4a file), as text. */
export async function transcribeTold(uri: string): Promise<string> {
    const audio = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const res = await post<{ text: string }>('/api/voice/transcribe', { audio, mediaType: 'audio/mp4' }, t.replay.tell.failed);
    return res.text;
}

/** A table piece drawn from a description: its public URL. */
export async function drawPiece(description: string, look: 'felt' | 'cardback' | 'room'): Promise<string> {
    const res = await post<{ url?: string }>('/api/hand/image', { description: description.slice(0, 300), look }, t.replay.look.drawFailed);
    if (!res.url) throw new Error(t.replay.look.drawFailed);
    return res.url;
}

/** Where a table render the app lost the stream of stands (apps/backend lib/render-jobs). */
type TableJob =
    | { state: 'running'; progress: number }
    | { state: 'done'; path: string }
    | { state: 'error'; error: string }
    | { state: 'cancelled' };

/** How long the app keeps asking after the stream went: the render's own limit (300s) and some. */
const COLLECT_FOR_MS = 6 * 60_000;
/** A job the backend still doesn't know of this long after the stream went never reached it. */
const UNKNOWN_FOR_MS = 20_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Where table render `job` stands: 'unknown' when the backend never heard of
 * it, undefined when it couldn't be asked (offline, a hiccup). Throws when the
 * backend can't keep jobs at all (one from before them answers 405).
 */
async function tableJob(job: string): Promise<TableJob | 'unknown' | undefined> {
    const res = await fetch(`${API_BASE_URL}/api/reel/render?job=${job}`, { headers: { Authorization: `Bearer ${await token()}` } }).catch(() => null);
    if (!res) return undefined;
    if (res.status === 404) return 'unknown';
    if (res.status === 401) throw new Error(t.replay.errors.signedOut);
    if (res.status === 405) throw new Error(t.replay.replay.exportFailed);
    if (!res.ok) return undefined;
    return (await res.json().catch(() => undefined)) as TableJob | undefined;
}

/** Stops table render `job` on the backend, which gives its export back. Best effort. */
async function cancelTable(job: string): Promise<void> {
    try {
        await fetch(`${API_BASE_URL}/api/reel/render?job=${job}`, { method: 'DELETE', headers: { Authorization: `Bearer ${await token()}` } });
    } catch {
        // The render then finishes unheard; its files go a day later.
    }
}

/**
 * The stored path of table render `job` once it's done, asked every two
 * seconds after the stream went. Paused while the app is in the background
 * (iOS has it suspended anyway): back in front, it asks at once.
 */
async function collectTable(job: string, onProgress: (p: number) => void, signal?: AbortSignal): Promise<string> {
    const lost = Date.now();
    for (;;) {
        if (signal?.aborted) throw new Error('cancelled');
        await whenActive();
        const s = await tableJob(job);
        if (s && s !== 'unknown') {
            if (s.state === 'done') return s.path;
            if (s.state === 'cancelled') throw new Error('cancelled');
            if (s.state === 'error') {
                console.warn('[replay] table video', s.error);
                throw new Error(t.replay.replay.exportFailed);
            }
            onProgress(s.progress);
        }
        if (s === 'unknown' && Date.now() - lost > UNKNOWN_FOR_MS) throw new Error(t.replay.errors.network);
        if (Date.now() - lost > COLLECT_FOR_MS) throw new Error(t.replay.errors.network);
        await sleep(2000);
    }
}

/**
 * A replay's table alone as a video (lib/replay/draft.ts tableDoc): rendered
 * by the backend with the web's renderer (/api/reel/render), silent, no badge,
 * watermark or end card, and downloaded into the draft's folder. The editor's
 * export then uses it as the clip and lays the reel over it as for a filmed
 * hand. `onProgress` goes 0..1 while the backend draws it. Takes one export
 * from the plan.
 *
 * It's a job (`job`, a UUID): the backend draws on when the stream goes, as it
 * does once iOS suspends the app, and the app collects the table when it's
 * back (collectTable). With a push token the backend says so with a push when
 * the app went away. Aborting `signal` cancels the render there too, which
 * gives the export back.
 */
export async function tableVideo(o: { id: string; replay: ReplayDoc; dir: string; onProgress: (p: number) => void; signal?: AbortSignal }): Promise<string> {
    const auth = await token();
    const job = Crypto.randomUUID();
    const onAbort = () => void cancelTable(job);
    o.signal?.addEventListener('abort', onAbort, { once: true });
    try {
        let path: string | null = null;
        let failed: string | null = null;
        const res = await expoFetch(`${API_BASE_URL}/api/reel/render`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
            body: JSON.stringify({
                reelId: job, job, notify: pushReady(), lang,
                draft: { doc: tableDoc(o.replay), read: null, clipDuration: replayLength(o.replay) }, profile: { ...localProfile(), badgeOn: false }, clipUrl: null,
            }),
            signal: o.signal,
        }).catch((e) => {
            if (o.signal?.aborted) throw e;
            // Never got an answer: collectTable finds out whether the backend has it.
            return null;
        });
        if (res && !res.ok) throw await refusal(res, t.replay.replay.exportFailed);
        if (res) {
            const line = (raw: string) => {
                const ev = JSON.parse(raw) as { progress?: number; done?: boolean; path?: string; error?: string };
                if (typeof ev.progress === 'number') o.onProgress(ev.progress);
                if (ev.done && ev.path) path = ev.path;
                if (ev.error) failed = ev.error;
            };
            try {
                const reader = res.body!.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    let nl: number;
                    while ((nl = buffer.indexOf('\n')) >= 0) {
                        const raw = buffer.slice(0, nl).trim();
                        buffer = buffer.slice(nl + 1);
                        if (raw) line(raw);
                    }
                }
                if (buffer.trim()) line(buffer.trim());
            } catch (e) {
                if (o.signal?.aborted) throw e;
                // The stream went (the app in the background, a network change): the render carries on without it.
            }
        }
        if (!path && !failed) path = await collectTable(job, o.onProgress, o.signal);
        if (failed || !path) {
            if (failed) console.warn('[replay] table video', failed);
            throw new Error(t.replay.replay.exportFailed);
        }
        const stored: string = path;
        const file = `${o.dir}table-${Date.now().toString(36)}.mp4`;
        // A download cut off by the app leaving gets one more go once it's back.
        for (let attempt = 0; ; attempt++) {
            await whenActive();
            const { data, error } = await supabase.storage.from('reel-exports').createSignedUrl(stored, 600);
            const got = !error && data?.signedUrl ? await FileSystem.downloadAsync(data.signedUrl, file).catch(() => null) : null;
            if (got?.status === 200) break;
            if (attempt >= 1 || o.signal?.aborted) throw new Error(t.replay.replay.exportFailed);
        }
        // Only the table: the reel made from it is uploaded as the export (lib/sync/reels.ts uploadExport).
        // The job's state file beside it goes too (a backend from before jobs stored none).
        void supabase.storage.from('reel-exports').remove([stored, stored.replace(/\.mp4$/, '.json')]).catch(() => null);
        return file;
    } finally {
        o.signal?.removeEventListener('abort', onAbort);
    }
}
