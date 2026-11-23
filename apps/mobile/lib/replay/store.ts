// lib/replay/store.ts
//
// Table replays on the phone: reels without a clip, a hand told in words drawn
// as a table (components/replay/reel-player.tsx). They stay in the web
// studio's own model — a ReelDoc with `replay`, doc_format 'web-1' — so the
// phone, the web and the export read the very same thing; the phone's clip
// drafts (lib/hand/store.ts) never hold one.
//
// Each replay is a JSON file here (documents/replays/), the working copy, and
// a row in reel_drafts. Push: a replay saved or deleted here is noted and
// pushed a couple of seconds later (an upsert; a delete is a tombstone), and
// again with every reel sync (lib/sync/reels.ts calls syncReplays). Pull: every
// web-1 row with a replay changed since the last pull. A replay changed here
// and not pushed yet keeps the phone's version; otherwise the row's wins. The
// clip-draft sync skips these rows (isReplayRow), and a clip draft an older
// version of the app made from one (it had no clip to play) is dropped here.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '@/services/supabase';
import { getDraft, removeSyncedDraft } from '@/lib/hand/store';
import { newReplay, replayReelDoc, replayTitle, withReplay } from '@/lib/replay/web/replay-doc';
import { replayLength, type ReplayDoc, type ToldHand } from '@/lib/replay/web/replay';
import type { ReelDoc } from '@/lib/replay/web/types';

export interface ReplayReel {
    id: string;
    title: string;
    doc: ReelDoc;
    /** The event (tournament) it was told from, on its timeline. */
    eventId: string | null;
    createdAt: number;
    updatedAt: number;
    /** Where its last export is in reel-exports. */
    exportPath?: string | null;
}

const DIR = `${FileSystem.documentDirectory}replays/`;
const KEY = 'replay_sync_v1';
const COLUMNS = 'id, title, event_id, doc, doc_format, export_path, created_at, updated_at, deleted_at';

interface SyncState { userId: string | null; pulledAt: string | null; dirty: Record<string, 'save' | 'delete'> }

let reels = new Map<string, ReplayReel>();
let list: ReplayReel[] = [];
let state: SyncState = { userId: null, pulledAt: null, dirty: {} };
const listeners = new Set<() => void>();

const fileOf = (id: string) => `${DIR}${id}.json`;

function changed() {
    list = [...reels.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}

async function setState(patch: Partial<SyncState>) {
    state = { ...state, ...patch };
    await AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => undefined);
}

/** Read back at start-up: the files and where the sync stands. */
export const replaysRestored: Promise<void> = (async () => {
    try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) state = { ...state, ...(JSON.parse(raw) as Partial<SyncState>) };
    } catch { /* starts fresh */ }
    try {
        await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
        for (const f of await FileSystem.readDirectoryAsync(DIR)) {
            if (!f.endsWith('.json')) continue;
            try {
                const r = JSON.parse(await FileSystem.readAsStringAsync(`${DIR}${f}`)) as ReplayReel;
                if (r?.id && r.doc?.replay) reels.set(r.id, r);
            } catch { /* a broken file is skipped */ }
        }
    } catch (e) {
        console.warn('[replay] restore', e);
    }
    changed();
})();

export function useReplays(): ReplayReel[] {
    return useSyncExternalStore(subscribe, () => list, () => list);
}

export function useReplay(id: string | undefined): ReplayReel | null {
    return useSyncExternalStore(subscribe, () => (id ? reels.get(id) ?? null : null), () => null);
}

export const getReplay = (id: string) => reels.get(id) ?? null;

async function writeFile(r: ReplayReel) {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
    await FileSystem.writeAsStringAsync(fileOf(r.id), JSON.stringify(r));
}

/** Keeps a replay here and marks it to push. */
export function saveReplay(r: ReplayReel): ReplayReel {
    const next = { ...r, updatedAt: Date.now() };
    reels.set(next.id, next);
    changed();
    void writeFile(next).catch((e) => console.warn('[replay] save', e));
    void setState({ dirty: { ...state.dirty, [next.id]: 'save' } }).then(soon);
    return next;
}

/** A change to a replay's doc (the replay itself through withReplay, so its sounds and length follow). */
export function updateReplay(id: string, fn: (r: ReplayReel) => ReplayReel): ReplayReel | null {
    const r = reels.get(id);
    return r ? saveReplay(fn(r)) : null;
}

/** Sets the replay on its reel: the doc's sounds and length follow it. */
export function setReplayDoc(id: string, replay: ReplayDoc): ReplayReel | null {
    return updateReplay(id, (r) => ({ ...r, doc: withReplay(r.doc, replay), title: r.title || replayTitle(replay) }));
}

export function deleteReplay(id: string) {
    reels.delete(id);
    changed();
    void FileSystem.deleteAsync(fileOf(id), { idempotent: true }).catch(() => undefined);
    void setState({ dirty: { ...state.dirty, [id]: 'delete' } }).then(soon);
}

/** A new replay reel from a told hand: kept here and pushed. Throws when the hand can't be played through. */
export function createReplay(told: ToldHand, eventId: string | null): ReplayReel {
    const replay = newReplay({ ...told, text: told.text.slice(0, 2000) });
    const now = Date.now();
    return saveReplay({ id: Crypto.randomUUID(), title: replayTitle(replay), doc: replayReelDoc(replay), eventId, createdAt: now, updatedAt: now });
}

/** A reel_drafts row holding a table replay: the phone's replay store takes it, never the clip drafts. */
export function isReplayRow(row: { doc?: unknown; doc_format?: string | null }): boolean {
    return row.doc_format !== 'mobile-1' && !!(row.doc as { replay?: unknown } | null)?.replay;
}

// ── Sync ──────────────────────────────────────────────────────────────

let timer: ReturnType<typeof setTimeout> | null = null;
/** A push a couple of seconds after the last change. */
function soon() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void syncReplays(); }, 2000);
}

async function push(id: string, what: 'save' | 'delete') {
    if (what === 'delete') {
        const { error } = await supabase.from('reel_drafts').update({ deleted_at: new Date().toISOString(), updated_by: 'ios' }).eq('id', id);
        if (error) throw error;
        return;
    }
    const r = reels.get(id);
    if (!r) return;
    const { error } = await supabase.from('reel_drafts').upsert({
        id: r.id, title: r.title, status: 'ready', event_id: r.eventId, clip_path: null,
        clip_duration_s: r.doc.replay ? Math.round(replayLength(r.doc.replay) * 100) / 100 : null,
        read: null, doc: r.doc, doc_format: 'web-1', updated_by: 'ios',
    }, { onConflict: 'id' });
    if (error) throw error;
}

async function pull() {
    let q = supabase.from('reel_drafts').select(COLUMNS).eq('doc_format', 'web-1').order('updated_at').limit(500);
    if (state.pulledAt) q = q.gt('updated_at', state.pulledAt);
    else q = q.is('deleted_at', null);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) return;
    let touched = false;
    for (const row of data) {
        if (!isReplayRow(row)) continue;
        const id = row.id as string;
        // A clip draft an older version made of it, with no clip to play: gone.
        if (getDraft(id)) removeSyncedDraft(id);
        if (state.dirty[id]) continue;
        if (row.deleted_at) {
            if (reels.delete(id)) { touched = true; void FileSystem.deleteAsync(fileOf(id), { idempotent: true }).catch(() => undefined); }
            continue;
        }
        const r: ReplayReel = {
            id, title: (row.title as string | null) ?? '', doc: row.doc as ReelDoc, eventId: (row.event_id as string | null) ?? null,
            createdAt: Date.parse(row.created_at as string), updatedAt: Date.parse(row.updated_at as string), exportPath: (row.export_path as string | null) ?? null,
        };
        reels.set(id, r);
        touched = true;
        void writeFile(r).catch(() => undefined);
    }
    if (touched) changed();
    await setState({ pulledAt: data[data.length - 1].updated_at as string });
}

let running: Promise<void> | null = null;

/** Pushes what changed here, then pulls what changed elsewhere. Safe to call any time. */
export function syncReplays(): Promise<void> {
    running ??= (async () => {
        try {
            await replaysRestored;
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;
            // Another account on this phone: its replays come fresh; this phone's go up to it.
            if (state.userId !== session.user.id) {
                await setState({ userId: session.user.id, pulledAt: null, dirty: { ...Object.fromEntries([...reels.keys()].map((id) => [id, 'save' as const])), ...state.dirty } });
            }
            for (const [id, what] of Object.entries(state.dirty)) {
                try {
                    await push(id, what);
                    const { [id]: _done, ...dirty } = state.dirty;
                    await setState({ dirty });
                } catch (e) {
                    console.warn('[replay] push', id, e);
                }
            }
            await pull().catch((e) => console.warn('[replay] pull', e));
        } finally {
            running = null;
        }
    })();
    return running;
}
