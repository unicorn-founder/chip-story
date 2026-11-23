// lib/replay/api.ts
//
// The backend's table-replay routes, from the phone: reading a told hand
// (/api/hand/replay), a hand told aloud as text (/api/voice/transcribe), the
// coach (/api/hand/coach), a felt, card back or room drawn with Nano Banana
// (/api/hand/image) and a replay's table as a video for the editor's export
// (/api/reel/render, the web studio's own server render, streamed as NDJSON). Each throws an Error with words to
// show, in the app's language: a Free plan's limit (429 with `upgrade`) says
// so, since the server's own words are English.

import { fetch as expoFetch } from 'expo/fetch';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { lang, t } from '@/lib/i18n';
import { replayLength, type Coach, type ReplayDoc, type ToldHand } from '@/lib/replay/web/replay';
import { tableDoc } from '@/lib/replay/draft';
import { localProfile } from '@/lib/replay/profile';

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

/** The coach's notes on the hand, with pot odds and equity worked out. */
export async function coachTold(told: ToldHand): Promise<Coach> {
    const res = await post<Omit<Coach, 'at'>>('/api/hand/coach', { told, lang }, t.replay.coach.failed);
    return { ...res, at: new Date().toISOString() };
}

/** A table piece drawn from a description: its public URL. */
export async function drawPiece(description: string, look: 'felt' | 'cardback' | 'room'): Promise<string> {
    const res = await post<{ url?: string }>('/api/hand/image', { description: description.slice(0, 300), look }, t.replay.look.drawFailed);
    if (!res.url) throw new Error(t.replay.look.drawFailed);
    return res.url;
}

/**
 * A replay's table alone as a video (lib/replay/draft.ts tableDoc): rendered
 * by the backend with the web's renderer (/api/reel/render), silent, no badge,
 * watermark or end card, and downloaded into the draft's folder. The editor's
 * export then uses it as the clip and lays the reel over it as for a filmed
 * hand. `onProgress` goes 0..1 while the backend draws it. Takes one export
 * from the plan.
 */
export async function tableVideo(o: { id: string; replay: ReplayDoc; dir: string; onProgress: (p: number) => void; signal?: AbortSignal }): Promise<string> {
    const auth = await token();
    const res = await expoFetch(`${API_BASE_URL}/api/reel/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
        body: JSON.stringify({ reelId: o.id, draft: { doc: tableDoc(o.replay), read: null, clipDuration: replayLength(o.replay) }, profile: { ...localProfile(), badgeOn: false }, clipUrl: null }),
        signal: o.signal,
    }).catch(() => { throw new Error(t.replay.errors.network); });
    if (!res.ok) throw await refusal(res, t.replay.replay.exportFailed);

    let path: string | null = null;
    let failed: string | null = null;
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const line = (raw: string) => {
        const ev = JSON.parse(raw) as { progress?: number; done?: boolean; path?: string; error?: string };
        if (typeof ev.progress === 'number') o.onProgress(ev.progress);
        if (ev.done && ev.path) path = ev.path;
        if (ev.error) failed = ev.error;
    };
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
    if (failed || !path) {
        if (failed) console.warn('[replay] table video', failed);
        throw new Error(t.replay.replay.exportFailed);
    }
    const { data, error } = await supabase.storage.from('reel-exports').createSignedUrl(path, 600);
    if (error || !data?.signedUrl) throw new Error(t.replay.replay.exportFailed);
    const file = `${o.dir}table-${Date.now().toString(36)}.mp4`;
    const got = await FileSystem.downloadAsync(data.signedUrl, file);
    if (got.status !== 200) throw new Error(t.replay.replay.exportFailed);
    // Only the table: the reel made from it is uploaded as the export (lib/sync/reels.ts uploadExport).
    void supabase.storage.from('reel-exports').remove([path]).catch(() => null);
    return file;
}
