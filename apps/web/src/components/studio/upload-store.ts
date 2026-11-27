// src/components/studio/upload-store.ts
//
// This tab's uploads, outside React: the clips waiting, uploading and being
// read, and the notices about files we turned away. The uploader adds to it;
// its floating panel, the Studio home's drop zone and the Ready to check rows
// read it through useUploads(). It lives at module level so a read keeps
// going, and reporting, while the user moves between pages.
//
// Clips upload one at a time (the next starts once the previous one's read is
// under way); reads run side by side.
//
// A drop first asks how many hand reads are left (the backend's usage,
// lib/usage.ts): with none, the clips aren't uploaded and a notice says why,
// offering Pro on the Free plan and the 1st of next month on Pro. A read the
// backend turns down anyway (the limit reached mid-drop) fails on its row,
// with Go Pro on the Free plan.

import { useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/browser';
import {
    MAX_CLIP_BYTES, MAX_CLIP_SECONDS, MIN_CLIP_SECONDS, UploadInterrupted, clipType, isAbort, probeClip, readClip, rereadDraft,
    type ClipInfo, type ReadOutcome, type ReadProgress, type ReadStep, type TemplateHook,
} from '@/lib/reel/read-pipeline';
import { fetchUsage, forgetUsage, left } from '@/lib/usage';
import { CHECKOUT, PRO_REELS_PER_MONTH } from '@/components/ui/Upgrade';

export interface UploadJob {
    key: string;
    name: string;
    size: number;
    duration: number | null;
    draftId: string | null;
    phase: 'waiting' | 'working' | 'done' | 'failed' | 'interrupted';
    step: ReadStep | null;
    loaded: number;
    frames: number;
    /** When the upload started, and the time left at its current pace. */
    startedAt: number;
    secondsLeft: number | null;
    outcome: ReadOutcome | null;
    error: string | null;
}

export type NoticeAction = { label: string; href: string } | { label: string; choose: true };

export interface Notice {
    key: string;
    kind: 'error' | 'warning' | 'info';
    title: string;
    body: string;
    action?: NoticeAction;
}

export interface UploadState {
    jobs: UploadJob[];
    notices: Notice[];
    /** Drop zones on the page showing these in place; the floating panel hides while there are any. */
    inline: number;
    /** Bumped whenever a row changed on the server, so pages can refresh. */
    changes: number;
    /** The last read to finish, for "Open" and the jump to the editor. */
    finished: { key: string; draftId: string; name: string; outcome: ReadOutcome; solo: boolean; at: number } | null;
}

export interface UploadContext {
    /** The tournament a new reel files under: the one unfinished event, if there is exactly one. */
    eventId: string | null;
    /** Where "Count chips" goes for a dropped photo, when there is a tournament to count into. */
    countHref: string | null;
}

let state: UploadState = { jobs: [], notices: [], inline: 0, changes: 0, finished: null };
const listeners = new Set<() => void>();

function set(next: Partial<UploadState>) {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
}

function patch(key: string, change: Partial<UploadJob>) {
    set({ jobs: state.jobs.map((j) => (j.key === key ? { ...j, ...change } : j)) });
}

const changed = () => set({ changes: state.changes + 1 });
const job = (key: string) => state.jobs.find((j) => j.key === key);

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const EMPTY: UploadState = { jobs: [], notices: [], inline: 0, changes: 0, finished: null };

export function useUploads(): UploadState {
    return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}

/** What each job needs that the UI doesn't: the file, its probe, and its cancel. */
interface Work {
    file?: File;
    info?: ClipInfo;
    reread?: string;
    eventId: string | null;
    template: TemplateHook | null;
    controller?: AbortController;
}
const work = new Map<string, Work>();
let seq = 0;
const nextKey = () => `u${++seq}`;

// ---- Notices -------------------------------------------------------------------

function notify(n: Omit<Notice, 'key'>) {
    // The newest few; one per file is plenty.
    set({ notices: [...state.notices.slice(-2), { ...n, key: nextKey() }] });
}

export function dismissNotice(key: string) {
    set({ notices: state.notices.filter((n) => n.key !== key) });
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

/** "Dec 1": when a monthly limit starts again (the backend counts months in UTC). */
function nextMonth(): string {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// ---- Templates -------------------------------------------------------------------

const TEMPLATE_KEY = 'pc.template';

/** A template's hook, kept for the next clip this tab reads (Templates → Use template). */
export function rememberTemplate(t: TemplateHook) {
    try { sessionStorage.setItem(TEMPLATE_KEY, JSON.stringify(t)); } catch { /* storage off: the read's own hook it is */ }
}

function takeTemplate(): TemplateHook | null {
    try {
        const raw = sessionStorage.getItem(TEMPLATE_KEY);
        sessionStorage.removeItem(TEMPLATE_KEY);
        return raw ? (JSON.parse(raw) as TemplateHook) : null;
    } catch {
        return null;
    }
}

// ---- Adding files --------------------------------------------------------------

/** Checks each file and queues the clips; the rest get a notice saying why not. */
export async function addFiles(files: File[], ctx: UploadContext) {
    // Free and Pro both have a reel cap; an unanswered check (demo mode, a backend outage) lets the clips through and the backend decides.
    if (files.some((f) => !f.type.startsWith('image/'))) {
        const usage = await fetchUsage();
        const reel = usage?.limits.reel;
        if (usage && reel && left(reel) === 0) {
            if (usage.plan === 'guest') {
                notify({ kind: 'info', title: 'Your guest read is used', body: 'Create a free account to read another hand. Everything you made comes with you.', action: { label: 'Create free account', href: '/signup' } });
            } else if (usage.plan === 'free') {
                notify({ kind: 'info', title: 'Your free hand reads are used', body: `Go Pro for ${PRO_REELS_PER_MONTH} hand reels a month. Clips you already uploaded still open in the editor.`, action: { label: 'Go Pro', href: CHECKOUT } });
            } else {
                notify({ kind: 'info', title: `You’ve used this month’s ${reel.limit} hand reels`, body: `More on ${nextMonth()}. Clips you already uploaded still open in the editor.` });
            }
            return;
        }
    }
    const template = takeTemplate();
    let first = true;
    await Promise.all(files.map(async (file) => {
        if (file.type.startsWith('image/')) {
            notify({
                kind: 'info',
                title: `${file.name} is a photo, not a clip`,
                body: ctx.countHref ? 'Want to count the chips in it? The count lands on your tournament.' : 'Hand reels are made from video. Drop a clip of the hand instead.',
                action: ctx.countHref ? { label: 'Count chips', href: ctx.countHref } : undefined,
            });
            return;
        }
        if (!clipType(file)) {
            notify({ kind: 'error', title: `${file.name} isn’t a video we can read`, body: 'Hand clips can be MP4, MOV or WebM.', action: { label: 'Choose another', choose: true } });
            return;
        }
        if (file.size > MAX_CLIP_BYTES) {
            notify({ kind: 'error', title: `That clip is ${mb(file.size)}`, body: 'Hand clips can be up to 250 MB. Trim it to the hand, or export a smaller copy.', action: { label: 'Choose another', choose: true } });
            return;
        }
        let info: ClipInfo;
        try {
            info = await probeClip(file);
        } catch (e) {
            notify({ kind: 'error', title: `We can’t open ${file.name}`, body: e instanceof Error ? e.message : 'This browser can’t play that clip.', action: { label: 'Choose another', choose: true } });
            return;
        }
        if (info.duration > MAX_CLIP_SECONDS) {
            notify({ kind: 'error', title: `That clip is ${minutes(info.duration)} long`, body: 'Hand clips can be up to 5 minutes. Trim it to the hand, or send just that part.', action: { label: 'Choose another', choose: true } });
            return;
        }
        if (info.duration < MIN_CLIP_SECONDS) {
            notify({ kind: 'error', title: 'That clip is too short', body: 'We need at least a second of the hand to read it.', action: { label: 'Choose another', choose: true } });
            return;
        }
        const key = nextKey();
        // Only the first clip of a drop takes the template's hook.
        work.set(key, { file, info, eventId: ctx.eventId, template: first ? template : null });
        first = false;
        set({ jobs: [...state.jobs, blankJob(key, file.name, file.size, info.duration)] });
    }));
    void pump();
}

function blankJob(key: string, name: string, size: number, duration: number | null): UploadJob {
    return { key, name, size, duration, draftId: null, phase: 'waiting', step: null, loaded: 0, frames: 0, startedAt: 0, secondsLeft: null, outcome: null, error: null };
}

/** Reads a draft again from its uploaded clip (a failed read's "Try again"). */
export function reread(draftId: string, title: string) {
    if (state.jobs.some((j) => j.draftId === draftId && (j.phase === 'waiting' || j.phase === 'working'))) return;
    const key = nextKey();
    work.set(key, { reread: draftId, eventId: null, template: null });
    set({ jobs: [...state.jobs, { ...blankJob(key, title, 0, null), draftId }] });
    void pump();
}

// ---- Running -------------------------------------------------------------------

let pumping = false;

async function pump() {
    if (pumping) return;
    pumping = true;
    try {
        for (let next = state.jobs.find((j) => j.phase === 'waiting'); next; next = state.jobs.find((j) => j.phase === 'waiting')) {
            await run(next.key);
        }
    } finally {
        pumping = false;
    }
}

/** Runs one job; resolves once its read is under way (the next clip may upload then) or it ended. */
function run(key: string): Promise<void> {
    const w = work.get(key);
    const j = job(key);
    if (!w || !j) return Promise.resolve();
    return new Promise<void>((release) => {
        const controller = new AbortController();
        w.controller = controller;
        patch(key, { phase: 'working', step: w.reread ? 'frames' : 'uploading', loaded: 0, frames: 0, startedAt: Date.now(), error: null });

        const onProgress = (p: ReadProgress) => {
            const isNew = !job(key)?.draftId;
            const elapsed = (Date.now() - (job(key)?.startedAt ?? Date.now())) / 1000;
            // Only once there's a pace to go by: the first second of an upload says little.
            const secondsLeft = p.step === 'uploading' && p.loaded > 0 && elapsed > 1 ? Math.round((p.total - p.loaded) / (p.loaded / elapsed)) : null;
            patch(key, { draftId: p.draftId, step: p.step, loaded: p.loaded, frames: p.frames, secondsLeft });
            if (isNew) changed();
            if (p.step === 'hands') { release(); changed(); }
        };
        const going = w.reread
            ? rereadDraft(w.reread, { onProgress, signal: controller.signal })
            : readClip(w.file!, { info: w.info!, eventId: w.eventId, template: w.template, draftId: j.draftId, onProgress, signal: controller.signal });

        going.then((outcome) => {
            const listed = job(key);
            // A row the user dismissed while it read lands in the library without a word.
            if (listed) {
                const solo = !state.jobs.some((x) => x.key !== key && (x.phase === 'waiting' || x.phase === 'working'));
                patch(key, { phase: outcome.status === 'failed' ? 'failed' : 'done', outcome, error: outcome.error ?? null });
                forgetUsage();
                set({ finished: { key, draftId: outcome.draftId, name: listed.name, outcome, solo, at: Date.now() } });
            }
            work.delete(key);
            changed();
        }).catch((e: unknown) => {
            if (isAbort(e)) {
                set({ jobs: state.jobs.filter((x) => x.key !== key) });
                work.delete(key);
                return;
            }
            if (e instanceof UploadInterrupted) {
                patch(key, { phase: 'interrupted', error: e.message, loaded: Math.round(e.fraction * (job(key)?.size ?? 0)) });
                watchOnline();
                return;
            }
            patch(key, { phase: 'failed', error: e instanceof Error ? e.message : 'Something went wrong.' });
            work.delete(key);
            changed();
        }).finally(() => release());
    });
}

/** An upload the connection cut starts again when the browser is back online. */
let watching = false;
function watchOnline() {
    if (watching || typeof window === 'undefined') return;
    watching = true;
    window.addEventListener('online', () => {
        watching = false;
        state.jobs.filter((j) => j.phase === 'interrupted').forEach((j) => retry(j.key));
    }, { once: true });
}

export function retry(key: string) {
    const j = job(key);
    if (!j || j.phase !== 'interrupted' || !work.has(key)) return;
    patch(key, { phase: 'waiting', error: null });
    void pump();
}

/**
 * Cancels a clip that isn't being read yet, and drops its row (a reel without
 * its clip is no use); a clip already being read just leaves the list — the
 * read carries on and lands in the library.
 */
export function cancel(key: string) {
    const j = job(key);
    if (!j) return;
    const before = j.phase === 'waiting' || j.phase === 'interrupted' || (j.phase === 'working' && (j.step === 'uploading' || j.step === 'frames'));
    if (j.phase === 'working' && before && !work.get(key)?.reread) work.get(key)?.controller?.abort();
    if (before && j.draftId && !work.get(key)?.reread) {
        // A tombstone, so a phone that already listed it drops it too.
        void createClient().from('reel_drafts').update({ deleted_at: new Date().toISOString() }).eq('id', j.draftId).then(() => changed(), () => {});
    }
    if (j.phase !== 'working' || before) work.delete(key);
    set({ jobs: state.jobs.filter((x) => x.key !== key) });
}

/** Takes a finished row off the list. */
export function dismiss(key: string) {
    set({ jobs: state.jobs.filter((j) => j.key !== key) });
}

/** Clears finished rows from the list. */
export function clearFinished() {
    set({ jobs: state.jobs.filter((j) => j.phase !== 'done' && j.phase !== 'failed') });
}

/** A drop zone showing the uploads in place; returns its unregister. */
export function showInline(): () => void {
    set({ inline: state.inline + 1 });
    return () => set({ inline: Math.max(0, state.inline - 1) });
}
