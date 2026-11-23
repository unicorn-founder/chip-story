// lib/sync/reels.ts
//
// Hand reels shared with the web studio through reel_drafts
// (supabase/app/migrations/20261110120000_web_studio.sql, 20261117120000_sync.sql).
// The phone's drafts stay JSON files on the phone (lib/hand/store.ts), the
// working copy the editor, the frames and ffmpeg need; each is also a row,
// in the phone's own model: doc_format 'mobile-1', `doc` the draft without
// what only this phone has (its frames, file paths, a read in progress).
//
// Push: every draft changed or deleted on the phone is noted (an outbox in
// AsyncStorage) and pushed a few seconds later, at start-up and whenever the
// app comes back. An update names the revision it last saw; when the row has
// moved on, what moved decides: housekeeping there (an export, captions, the
// same doc saved again) and the phone's edits go over it; real edits on both
// sides and the phone's are kept as a copy while the row's version takes the
// draft's place. A delete is a tombstone (deleted_at). A read still running
// isn't pushed until it's done.
//
// Pull: every row changed since the last pull. A phone draft from elsewhere
// (another phone, or this one after a reinstall) becomes a draft here, its
// clip downloaded from hand-clips when it's first opened (prepareDraft), which
// also samples its frames for the editor's track. A reel in the web's model is
// converted (lib/sync/from-web.ts) once its read is done and is edited like
// any other; saving it here makes the row the phone's again. Only a clip the
// phone can't play keeps a web reel listed but not editable (origin 'web').
//
// Posters: each reel's still for both apps' lists is a public URL in the doc
// (`poster`). The web makes one when it uploads; the phone, from its read's
// frames, the first time it pushes a draft.
//
// Exports: each export is uploaded to reel-exports (uploadExport), and the
// draft remembers where, so the web library shows it as exported.
//
// Table replays (lib/replay/draft.ts) are drafts like any other, with no clip:
// their row carries the replay (`doc.replay`, in the web's model either way)
// and no clip path; the table's sounds, laid out from the replay, stay out of
// the row and are laid out again on the way in, here or on the web.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { supabase } from '@/services/supabase';
import {
    CLIP_DIR, allDrafts, applyResult, draftRestored, getDraft, layersOf, newDraft, onDraftEdited, problemSlots, putSyncedDraft, removeSyncedDraft, updateHandDraft, workDir,
    type HandDraft, type ReelLayer, type RunoutResult,
} from '@/lib/hand/store';
import { toLocal, toRemote } from '@/lib/sync/media';
import { layerSig, webToPhone } from '@/lib/sync/from-web';
import { uploadClip } from '@/lib/hand/clip-upload';
import { frameUri, sampleClip } from '@/lib/hand/video';
import { isTableSound, withReplay } from '@/lib/replay/draft';
import type { ReplayDoc } from '@/lib/replay/web/replay';

const KEY = 'reel_sync_v1';
const CLIPS = 'hand-clips';
const EXPORTS = 'reel-exports';
const COLUMNS = 'id, title, status, event_id, clip_path, clip_duration_s, read, read_error, doc, doc_format, export_path, exported_at, revision, deleted_at, updated_at';

type Row = {
    id: string; title: string; status: string; event_id: string | null; clip_path: string | null; clip_duration_s: number | null;
    read: unknown; read_error: string | null; doc: unknown; doc_format: 'web-1' | 'mobile-1'; export_path: string | null; exported_at: string | null;
    revision: number; deleted_at: string | null; updated_at: string;
};

/**
 * Where the drafts stand against reel_drafts: whose account they were matched
 * with, the newest updated_at pulled, the revision last seen of each row, and
 * the drafts changed or deleted here and not pushed yet.
 */
interface ReelSync {
    userId: string | null; pulledAt: string | null; known: Record<string, number>; dirty: Record<string, 'save' | 'delete'>;
    /** Drafts whose clip has been seen in hand-clips: only those rows name it. */
    clipOk?: Record<string, true>;
    /**
     * Each row's content (title, event, doc) as last pushed or pulled, fingerprinted:
     * a conflict over a draft whose content still matches had no edits here (a
     * clip upload finishing isn't one), so the other side simply wins.
     */
    synced?: Record<string, string>;
    /**
     * Each row's content as it was there at the revision last seen, fingerprinted:
     * a row that moved on with this unchanged had only housekeeping done to it.
     */
    theirs?: Record<string, string>;
}

let state: ReelSync = { userId: null, pulledAt: null, known: {}, dirty: {} };
const restored: Promise<void> = AsyncStorage.getItem(KEY).then((v) => { if (v) state = { ...state, ...(JSON.parse(v) as Partial<ReelSync>) }; }).catch(() => {});

function setState(patch: Partial<ReelSync>) {
    state = { ...state, ...patch };
    void AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
}

const busy = (d: HandDraft) => d.read.step !== 'done' && d.read.step !== 'error';
const exists = async (uri: string) => !!uri && (await FileSystem.getInfoAsync(uri)).exists;

// ── The draft ↔ the row ───────────────────────────────────────────────

async function mapMedia(layers: ReelLayer[] | undefined, f: (uri: string, avatar: boolean) => Promise<string>): Promise<ReelLayer[] | undefined> {
    if (!layers) return undefined;
    return Promise.all(layers.map(async (l): Promise<ReelLayer> => {
        if ((l.kind === 'image' || l.kind === 'gif' || l.kind === 'audio') && l.uri) return { ...l, uri: await f(l.uri, false) };
        if (l.kind === 'badge' && l.avatar) return { ...l, avatar: await f(l.avatar, true) };
        return l;
    }));
}

/** The name the web library shows: the one given there, else the reel's hook. */
function titleOf(d: HandDraft): string {
    const hook = layersOf(d).find((l) => l.kind === 'text');
    return (d.title ?? (hook?.kind === 'text' ? hook.text : null) ?? d.hook ?? 'Untitled hand').trim().slice(0, 120) || 'Untitled hand';
}

async function toRow(d: HandDraft, userId: string) {
    const { frames: _f, remoteClip, origin: _o, web: _w, readSeen: _s, updatedAt: _u, ...rest } = d;
    const doc: HandDraft = {
        ...rest,
        frames: null,
        clip: { uri: '', duration: d.clip.duration, createdAt: d.clip.createdAt },
        // The read's result is its own column.
        read: { step: d.read.step, error: d.read.error },
        // A replay's table sounds are the replay's: each side lays them out from it.
        layers: await mapMedia(d.replay ? d.layers?.filter((l) => !isTableSound(l)) : d.layers, (u, avatar) => toRemote(u, avatar ? 'avatars' : 'reels', userId)),
    };
    const uploaded = d.clip.upload?.state === 'done';
    return {
        id: d.id,
        user_id: userId,
        title: titleOf(d),
        status: d.replay ? 'ready' : d.read.step === 'error' ? 'failed' : problemSlots(d).length ? 'needs_check' : 'ready',
        event_id: d.event?.id ?? null,
        // A clip from elsewhere (a web reel's .mov) keeps its own path.
        clip_path: remoteClip ?? (uploaded ? `${userId}/${d.id}.mp4` : null),
        clip_duration_s: d.clip.duration > 0 ? d.clip.duration : null,
        read: d.read.result ?? null,
        read_error: d.read.error ?? null,
        doc,
        doc_format: 'mobile-1' as const,
        export_path: d.export?.path ?? null,
        exported_at: d.export ? new Date(d.export.at).toISOString() : null,
        updated_by: Platform.OS === 'android' ? 'android' : 'ios',
        deleted_at: null,
    };
}

type Events = Map<string, { name: string; location: string | null }>;

/** The row's event as a draft keeps it: its name and place from the events table (the web may have moved the reel). */
function eventOf(row: Row, had: HandDraft['event'], events: Events): HandDraft['event'] {
    if (!row.event_id) return null;
    if (had?.id === row.event_id) return had;
    const e = events.get(row.event_id);
    return { id: row.event_id, name: e?.name ?? had?.name ?? '', location: e?.location ?? null, meStackAt: null };
}

/** A phone draft from the row, keeping what this phone already has of it (its clip file, frames). */
async function fromPhoneRow(row: Row, local: HandDraft | null, events: Events): Promise<HandDraft> {
    const w = row.doc as HandDraft;
    if (w.replay) {
        // No clip: the table and its sounds come from the replay.
        return withReplay({
            ...w, id: row.id, title: row.title, remoteClip: undefined, readSeen: true,
            read: { step: 'done' }, event: eventOf(row, w.event, events),
            export: row.export_path ? { path: row.export_path, at: Date.parse(row.exported_at ?? row.updated_at) } : undefined,
            updatedAt: Date.parse(row.updated_at),
        }, w.replay);
    }
    const file = local && (await exists(local.clip.uri)) ? local.clip.uri : `${CLIP_DIR}${row.id}.mp4`;
    return {
        ...w,
        id: row.id,
        title: row.title,
        clip: { ...w.clip, uri: file, thumbUri: local?.clip.thumbUri ?? w.poster, upload: row.clip_path ? { state: 'done', attempts: 0 } : local?.clip.upload },
        frames: local?.frames ?? null,
        read: { ...w.read, step: w.read.step === 'error' ? 'error' : 'done', result: (row.read as RunoutResult | null) ?? w.read.result },
        remoteClip: row.clip_path ?? undefined,
        readSeen: true,
        event: eventOf(row, w.event, events),
        export: row.export_path ? { path: row.export_path, at: Date.parse(row.exported_at ?? row.updated_at) } : undefined,
        updatedAt: Date.parse(row.updated_at),
    };
}

/** Where a pulled draft's clip lives on this phone: the file it has, else where its download goes. */
async function clipFileFor(row: Row, local: HandDraft | null): Promise<string> {
    if (local && local.clip.uri.startsWith(CLIP_DIR) && (await exists(local.clip.uri))) return local.clip.uri;
    const ext = /\.(\w+)$/.exec(row.clip_path ?? '')?.[1]?.toLowerCase() ?? 'mp4';
    return `${CLIP_DIR}${row.id}.${ext}`;
}

/**
 * A web reel as a phone draft (lib/sync/from-web.ts), editable here. A clip the
 * phone can't play (WebM on iOS) leaves it listed only, its export to watch.
 */
async function webDraft(row: Row, local: HandDraft | null, events: Events): Promise<HandDraft> {
    const replay = (row.doc as { replay?: ReplayDoc } | null)?.replay;
    if (replay) {
        // A table replay: no clip, its table and sounds from the replay, laid out as the phone does.
        const d = webToPhone(row, local, '');
        return withReplay({ ...d, remoteClip: undefined, read: { step: 'done' }, event: eventOf(row, local?.event ?? d.event, events) }, replay);
    }
    if (Platform.OS === 'ios' && /\.webm$/i.test(row.clip_path ?? '')) return fromWebRow(row, events);
    const d = webToPhone(row, local, await clipFileFor(row, local));
    return { ...d, event: eventOf(row, local?.event ?? d.event, events) };
}

/** A web reel the phone can only list: its cards from the read, its hook, where its export is. */
function fromWebRow(row: Row, events: Events): HandDraft {
    const read = (row.read ?? null) as RunoutResult | null;
    const base = newDraft(row.id, { uri: '', duration: Number(row.clip_duration_s ?? 0) });
    const d = read ? applyResult(base, { ...read, others: read.others ?? [], flags: read.flags ?? [], notes: read.notes ?? [] }) : base;
    const doc = (row.doc ?? {}) as { hookId?: string | null; layers?: { id: string; text?: string }[]; poster?: string };
    const hook = doc.layers?.find((l) => l.id === doc.hookId)?.text ?? null;
    return {
        ...d,
        clip: { ...d.clip, thumbUri: doc.poster },
        poster: doc.poster,
        read: { step: row.status === 'failed' ? 'error' : 'done', result: read ?? undefined },
        hook,
        title: row.title,
        origin: 'web',
        web: { exportPath: row.export_path },
        event: eventOf(row, null, events),
        readSeen: true,
        updatedAt: Date.parse(row.updated_at),
    };
}

// ── Push ──────────────────────────────────────────────────────────────

const contentSig = (r: { title: string; event_id: string | null; doc: unknown }) => layerSig({ title: r.title, event: r.event_id, doc: r.doc });
const markSynced = (id: string, sig: string) => setState({ synced: { ...state.synced, [id]: sig } });
const markTheirs = (id: string, sig: string) => setState({ theirs: { ...state.theirs, [id]: sig } });

/** The row this phone just wrote: its revision, and its content as both sides now have it. */
function pushed(id: string, row: Awaited<ReturnType<typeof toRow>>, revision: number) {
    setState({ known: { ...state.known, [id]: revision } });
    const sig = contentSig(row);
    markSynced(id, sig);
    markTheirs(id, sig);
}

/** The draft's still for both apps' lists: the middle of the frames its read sampled, uploaded once. */
async function ensurePoster(id: string, userId: string) {
    const d = getDraft(id);
    if (!d || d.poster || !d.frames) return;
    const file = frameUri(d.frames.dir, Math.floor(d.frames.count / 2));
    if (!(await exists(file))) return;
    const poster = await toRemote(file, 'reels', userId).catch((e) => { console.warn('[sync] poster', id, e); return null; });
    const now = getDraft(id);
    if (poster && now) putSyncedDraft({ ...now, poster, clip: { ...now.clip, thumbUri: now.clip.thumbUri ?? poster } });
}

async function pushOne(id: string, what: 'save' | 'delete', userId: string): Promise<boolean> {
    if (what === 'delete') {
        if (state.known[id] !== undefined) {
            // Its export goes now (the row is purged after 30 days, files never are); the clip stays, as agreed.
            const { data: row } = await supabase.from('reel_drafts').select('export_path').eq('id', id).maybeSingle();
            const { error } = await supabase.from('reel_drafts').update({ deleted_at: new Date().toISOString(), export_path: null }).eq('id', id);
            if (error) throw error;
            if (row?.export_path) await supabase.storage.from(EXPORTS).remove([row.export_path]).catch(() => null);
        }
        const { [id]: _gone, ...known } = state.known;
        setState({ known });
        return true;
    }
    const d = getDraft(id);
    if (!d || d.origin === 'web') return true;
    // A read still running: pushed once it's done (that change notes it again).
    if (busy(d)) return false;
    await clipThere(d, userId);
    await ensurePoster(id, userId);
    const row = await toRow(getDraft(id) ?? d, userId);
    const seen = state.known[id];
    if (seen === undefined) {
        const { data, error } = await supabase.from('reel_drafts').upsert(row, { onConflict: 'id' }).select('revision').single();
        if (error) throw error;
        pushed(id, row, data.revision as number);
        return true;
    }
    const { data, error } = await supabase.from('reel_drafts').update(row).eq('id', id).eq('revision', seen).select('revision');
    if (error) throw error;
    if (data.length) {
        pushed(id, row, data[0].revision as number);
        return true;
    }
    return conflict(d, row, userId);
}

/**
 * Whether the clip the draft says it uploaded is really in hand-clips. A draft
 * can say so wrongly (restored from an older install); then its upload state is
 * cleared and it's uploaded again, and its row names no clip until it is.
 */
async function clipThere(d: HandDraft, userId: string): Promise<boolean> {
    if (d.remoteClip || d.clip.upload?.state !== 'done' || state.clipOk?.[d.id]) return true;
    const { data: there } = await supabase.storage.from(CLIPS).exists(`${userId}/${d.id}.mp4`);
    if (there) {
        setState({ clipOk: { ...state.clipOk, [d.id]: true } });
        return true;
    }
    putSyncedDraft({ ...d, clip: { ...d.clip, upload: undefined } });
    uploadClip(d.id);
    return false;
}

/** Rows this phone pushed before it checked clips: any naming a clip that isn't there names none (no edit, no conflict). */
async function checkPushedClips(userId: string) {
    for (const id of Object.keys(state.known)) {
        const d = getDraft(id);
        if (!d || d.origin === 'web' || (await clipThere(d, userId))) continue;
        const { data } = await supabase.from('reel_drafts').update({ clip_path: null }).eq('id', id).eq('clip_path', `${userId}/${id}.mp4`).select('revision');
        if (data?.length) setState({ known: { ...state.known, [id]: data[0].revision as number } });
    }
    setState({ clipOk: state.clipOk ?? {} });
}

/**
 * The row moved on since this phone last saw it: deleted elsewhere, saved with
 * real edits by the web or another phone, or only touched (an export, captions,
 * the same doc saved again). False: try again on the next run.
 */
async function conflict(d: HandDraft, row: Awaited<ReturnType<typeof toRow>>, userId: string): Promise<boolean> {
    const { data: there, error } = await supabase.from('reel_drafts').select(COLUMNS).eq('id', d.id).maybeSingle<Row>();
    if (error) throw error;
    // Nothing edited here since the last sync (only housekeeping, like a clip upload): the other side wins.
    if (state.synced?.[d.id] === contentSig(row)) {
        if (!there || there.deleted_at) {
            removeSyncedDraft(d.id);
            const { [d.id]: _gone, ...known } = state.known;
            setState({ known });
        } else {
            await take(there, await eventsFor([there]));
        }
        return true;
    }
    // Deleted (or gone) elsewhere while edited here: the edits bring it back.
    if (!there || there.deleted_at) {
        const { data, error: e } = await supabase.from('reel_drafts').upsert(row, { onConflict: 'id' }).select('revision').single();
        if (e) throw e;
        pushed(d.id, row, data.revision as number);
        return true;
    }
    // Its content there is still what this phone last saw: only housekeeping moved it, so the edits go over it.
    if (state.theirs?.[d.id] === contentSig(there)) {
        const { data, error: e } = await supabase.from('reel_drafts').update(row).eq('id', d.id).eq('revision', there.revision).select('revision');
        if (e) throw e;
        if (!data.length) return false;
        pushed(d.id, row, data[0].revision as number);
        return true;
    }
    // Edited there too: this phone's edits become a copy, and the draft takes the row's version. The copy
    // names the same clip in hand-clips (deleting a reel keeps its clip), so its row has the video at once;
    // only a clip not uploaded yet goes up again, under the copy's name.
    const id = Crypto.randomUUID();
    const clip = `${CLIP_DIR}${id}.mp4`;
    const copied = await exists(d.clip.uri) && await FileSystem.copyAsync({ from: d.clip.uri, to: clip }).then(() => true, () => false);
    const remote = d.remoteClip ?? (d.clip.upload?.state === 'done' ? `${userId}/${d.id}.mp4` : undefined);
    putSyncedDraft({
        ...d, id, title: `${titleOf(d)} (phone copy)`,
        clip: { ...d.clip, uri: copied ? clip : d.clip.uri, upload: remote ? { state: 'done', attempts: 0 } : undefined },
        remoteClip: remote,
        export: undefined, updatedAt: Date.now(),
    });
    setState({ dirty: { ...state.dirty, [id]: 'save' } });
    again = true;
    await take(there, await eventsFor([there]));
    return true;
}

// ── Pull ──────────────────────────────────────────────────────────────

async function eventsFor(rows: Row[]): Promise<Events> {
    const ids = [...new Set(rows.map((r) => r.event_id).filter((x): x is string => !!x))];
    if (!ids.length) return new Map();
    const { data } = await supabase.from('events').select('id, name, location').in('id', ids);
    return new Map((data ?? []).map((e) => [e.id as string, { name: e.name as string, location: (e.location as string | null) ?? null }]));
}

/** One row into the phone's drafts. */
async function take(row: Row, events: Events) {
    const local = getDraft(row.id);
    if (row.deleted_at) {
        removeSyncedDraft(row.id);
        const { [row.id]: _gone, ...known } = state.known;
        setState({ known });
        return;
    }
    putSyncedDraft(row.doc_format === 'mobile-1' ? await fromPhoneRow(row, local, events) : await webDraft(row, local, events));
    setState({ known: { ...state.known, [row.id]: row.revision } });
    markTheirs(row.id, contentSig(row));
    // What this phone would push for it now, so a later conflict can tell whether anything was edited since.
    const taken = getDraft(row.id);
    const { data: { session } } = await supabase.auth.getSession();
    if (taken && taken.origin !== 'web' && session) markSynced(row.id, contentSig(await toRow(taken, session.user.id)));
}

/** Longer than this since the last pull, and tombstones may have been purged (after 30 days): compare with the live rows. */
const STALE_MS = 25 * 24 * 3600 * 1000;

/** Drops drafts this phone synced whose rows are gone, not changed here since. */
async function reconcile() {
    const { data, error } = await supabase.from('reel_drafts').select('id').is('deleted_at', null).limit(5000);
    if (error) throw error;
    const live = new Set((data ?? []).map((r) => r.id as string));
    const known = { ...state.known };
    for (const id of Object.keys(state.known)) {
        if (live.has(id) || state.dirty[id]) continue;
        removeSyncedDraft(id);
        delete known[id];
    }
    setState({ known });
}

async function pull() {
    if (state.pulledAt && Date.now() - Date.parse(state.pulledAt) > STALE_MS) await reconcile();
    let q = supabase.from('reel_drafts').select(COLUMNS).order('updated_at').limit(500);
    if (state.pulledAt) q = q.gt('updated_at', state.pulledAt);
    // The first pull needs no tombstones.
    else q = q.is('deleted_at', null);
    const { data, error } = await q.returns<Row[]>();
    if (error) throw error;
    if (!data.length) return;
    const events = await eventsFor(data);
    for (const row of data) {
        // This phone's own save coming back.
        if (state.known[row.id] === row.revision && getDraft(row.id)) continue;
        // Changed here too: the push sorts it out (a copy if both changed it).
        if (state.dirty[row.id] && getDraft(row.id)) continue;
        // A web reel still uploading or being read: taken when it's done, which comes as a newer row.
        if (row.doc_format === 'web-1' && !row.deleted_at && (row.status === 'uploading' || row.status === 'reading')) continue;
        await take(row, events).catch((e) => console.warn('[sync] reel', row.id, e));
    }
    setState({ pulledAt: data[data.length - 1].updated_at });
}

// ── Running it ────────────────────────────────────────────────────────

async function run() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    await Promise.all([restored, draftRestored]);
    const userId = session.user.id;
    // A new account on this phone (or the first sync): every draft made here goes up to it.
    if (state.userId !== userId) {
        setState({ userId, pulledAt: null, known: {}, dirty: { ...Object.fromEntries(allDrafts().filter((d) => d.origin !== 'web').map((d) => [d.id, 'save' as const])), ...state.dirty } });
    }
    // Rows pushed before clips were checked: fixed once, so they name only clips that are there.
    if (!state.clipOk) await checkPushedClips(userId).catch((e) => console.warn('[sync] check clips', e));
    // Rows synced before content was fingerprinted: as they are now, unless changed here since.
    if (!state.synced) {
        const synced: Record<string, string> = {};
        for (const id of Object.keys(state.known)) {
            const d = getDraft(id);
            if (d && d.origin !== 'web' && !state.dirty[id] && !busy(d)) synced[id] = contentSig(await toRow(d, userId).catch(() => ({ title: '', event_id: null, doc: null })));
        }
        setState({ synced });
    }
    for (const [id, what] of Object.entries(state.dirty)) {
        try {
            const done = await pushOne(id, what, userId);
            if (done && state.dirty[id] === what) {
                const { [id]: _done, ...dirty } = state.dirty;
                setState({ dirty });
            }
        } catch (e) {
            console.warn('[sync] push reel', id, e);
        }
    }
    await pull().catch((e) => console.warn('[sync] pull reels', e));
}

let running: Promise<void> | null = null;
let again = false;

/** Brings the drafts in line with the account. Safe to call any time; calls during a run queue one more. */
export function syncReels(): Promise<void> {
    if (running) { again = true; return running; }
    running = run().finally(() => {
        running = null;
        if (again) { again = false; void syncReels(); }
    });
    return running;
}

let soon: ReturnType<typeof setTimeout> | undefined;
// One listener even across a development reload of this file: the store outlives it.
const g = globalThis as { __reelSyncOff?: () => void };
g.__reelSyncOff?.();
g.__reelSyncOff = onDraftEdited((id, deleted) => {
    const d = getDraft(id);
    // A web reel is only ever deleted from here.
    if (!deleted && d?.origin === 'web') return;
    setState({ dirty: { ...state.dirty, [id]: deleted ? 'delete' : 'save' } });
    clearTimeout(soon);
    soon = setTimeout(() => void syncReels(), 3000);
});

// ── Opening a draft from elsewhere ────────────────────────────────────

/**
 * Makes a pulled draft ready for the editor: its clip downloaded from
 * hand-clips when the file isn't on this phone, and its photos and sounds as
 * files. Throws when that can't be done now (offline).
 */
export async function prepareDraft(id: string, onDownloading?: () => void): Promise<void> {
    // A reel from elsewhere is brought up to date first (the web may have edited it since the last pull),
    // but opening never waits long for that.
    if (getDraft(id)?.remoteClip) await Promise.race([syncReels().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    const d = getDraft(id);
    if (!d || d.origin === 'web') return;
    let clip = d.clip;
    if (d.remoteClip && !(await exists(d.clip.uri))) {
        onDownloading?.();
        const { data, error } = await supabase.storage.from(CLIPS).createSignedUrl(d.remoteClip, 600);
        if (error || !data) throw error ?? new Error('No clip URL');
        const file = d.clip.uri.startsWith(CLIP_DIR) ? d.clip.uri : `${CLIP_DIR}${id}.mp4`;
        await FileSystem.makeDirectoryAsync(CLIP_DIR, { intermediates: true });
        const res = await FileSystem.downloadAsync(data.signedUrl, file);
        if (res.status !== 200) throw new Error(`Clip download failed (${res.status})`);
        clip = { ...clip, uri: file };
    }
    const local = (u: string) => toLocal(u).catch(() => u);
    const layers = await mapMedia(d.layers, (u) => local(u));
    putSyncedDraft({ ...(getDraft(id) ?? d), clip, layers });
    if (!d.frames) void sampleFrames(id);
}

/**
 * Samples a pulled draft's clip into frames, as a read here does, for the
 * editor's track and the list's preview. They stay on this phone (toRow drops them).
 */
async function sampleFrames(id: string) {
    const d = getDraft(id);
    if (!d || d.frames || !(d.clip.duration > 0) || !(await exists(d.clip.uri))) return;
    const dir = `${workDir(id)}frames/`;
    try {
        const { fps, count } = await sampleClip(d.clip.uri, d.clip.duration, dir);
        const now = getDraft(id);
        if (now && !now.frames) putSyncedDraft({ ...now, frames: { dir, fps, count } });
    } catch (e) {
        console.warn('[sync] frames', id, e);
    }
}

/** A short-lived link to a web reel's export, to watch it. */
export async function exportUrl(path: string): Promise<string | null> {
    const { data } = await supabase.storage.from(EXPORTS).createSignedUrl(path, 3600);
    return data?.signedUrl ?? null;
}

// ── Exports ───────────────────────────────────────────────────────────

/** Uploads an export to reel-exports in the background, replacing the draft's earlier one. */
export async function uploadExport(id: string, uri: string): Promise<void> {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const path = `${session.user.id}/${id}-${Date.now().toString(36)}.mp4`;
        const { data: signed, error } = await supabase.storage.from(EXPORTS).createSignedUploadUrl(path);
        if (error || !signed) throw error ?? new Error('No upload URL');
        const res = await FileSystem.uploadAsync(signed.signedUrl, uri, {
            httpMethod: 'PUT',
            uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
            sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
            headers: { 'Content-Type': 'video/mp4', 'x-upsert': 'false' },
        });
        if (res.status >= 300) throw new Error(`Upload failed (${res.status}): ${res.body.slice(0, 200)}`);
        const before = getDraft(id)?.export?.path;
        updateHandDraft((x) => ({ ...x, export: { path, at: Date.now() } }), id);
        if (before && before !== path) await supabase.storage.from(EXPORTS).remove([before]).catch(() => null);
    } catch (e) {
        console.warn('[sync] export upload', id, e);
    }
}
