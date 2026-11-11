'use client';

// src/components/editor/export.ts
//
// Rendering a reel in the browser, in real time: the clip plays in a private
// <video>, every animation frame is drawn by lib/reel/render.ts onto a
// 1080×1920 canvas, and the canvas (captureStream at 30 fps) plus the clip's
// sound (WebAudio: MediaElementSource → MediaStreamDestination) go into a
// MediaRecorder. MP4 (H.264/AAC) where the browser records it, else WebM
// (VP9/Opus). Past the clip the end card plays on a clock, and its music and
// sound effects (lib/reel/end-card.ts cardAudio), decoded up front, are
// scheduled into the same recording on the reel's own clock — the music may
// start under the clip's last seconds. The reel's own audio layers (the auto
// sounds its Sounds level keeps, lib/reel/autosound.ts, and the ones the
// creator added) are scheduled the same way, and the clip's sound goes through
// a gain at the reel's clip volume. A clip without sound still gets a sound
// track when there are sounds. Best effort: the server's export (below) also
// ducks the effects under the players and evens out the loudness; this doesn't.
//
// A hidden tab stops drawing, so the recording pauses while the tab is in the
// background and picks up when it's back. Cancel stops it at once.
//
// Exports for signed-in creators render on the backend instead (renderOnServer,
// below): always MP4, faster than real time, with the same renderer. This
// in-browser render is what demo mode uses, which has no backend session.
//
// The AudioContext must be created in the click that starts the export
// (browsers only let sound start from a user gesture); the dialog passes it in.
// It is suspended with the recording while the tab is hidden, so the card's
// scheduled sounds wait too.

import { BackendCallError, isUpgrade, type BackendError } from '@/lib/backend';
import { presentSounds, soundLevelOf } from '@/lib/reel/autosound';
import { cardAudio } from '@/lib/reel/end-card';
import { cardDesign, clipLength, drawFrame, loadImages, reelLength, type RenderDraft, type RenderProfile } from '@/lib/reel/render';

export interface Format { mime: string; ext: 'mp4' | 'webm'; type: string }

const FORMATS: Format[] = [
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/mp4', ext: 'mp4', type: 'video/mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', type: 'video/webm' },
    { mime: 'video/webm', ext: 'webm', type: 'video/webm' },
];

/** The best format this browser records, or null when it records none. */
export function pickFormat(): Format | null {
    if (typeof MediaRecorder === 'undefined') return null;
    return FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime)) ?? null;
}

/** About how big the file comes out, in megabytes, at the bitrate below. */
export const BITRATE = 6_000_000;
export const sizeMb = (seconds: number) => Math.round(((BITRATE + 160_000) * seconds) / 8 / 1_000_000);

export class Cancelled extends Error {
    constructor() { super('Cancelled'); }
}

export interface Rendered { blob: Blob; format: Format; withSound: boolean }

export interface RenderJob {
    done: Promise<Rendered>;
    cancel: () => void;
}

export function renderReel(o: {
    draft: RenderDraft;
    profile: RenderProfile;
    src: string | null;
    audio: AudioContext | null;
    /** The reel's Sounds level (soundLevelOf); unset, the doc's, else the profile's, else Balanced. */
    soundLevel?: number;
    /** Playback position over the whole reel, 0–1. */
    onProgress: (fraction: number) => void;
    onStage: (stage: 'prepare' | 'encode') => void;
}): RenderJob {
    const token: { cancelled: boolean; stop: (() => void) | null } = { cancelled: false, stop: null };
    return {
        done: run(o, token),
        cancel: () => { token.cancelled = true; token.stop?.(); },
    };
}

/**
 * The clip, downloaded whole first: a render in real time can't wait for the
 * network halfway through, and a blob URL is same-origin, so drawing it never
 * taints the canvas.
 */
async function loadVideo(src: string): Promise<{ video: HTMLVideoElement; url: string }> {
    const res = await fetch(src).catch(() => null);
    if (!res?.ok) throw new Error('The clip didn’t load.');
    const url = URL.createObjectURL(await res.blob());
    const video = await new Promise<HTMLVideoElement>((resolve, reject) => {
        const v = document.createElement('video');
        v.playsInline = true;
        v.preload = 'auto';
        v.onloadeddata = () => { v.onloadeddata = null; resolve(v); };
        v.onerror = () => reject(new Error('This browser can’t play the clip.'));
        v.src = url;
        v.load();
    }).catch((e) => { URL.revokeObjectURL(url); throw e; });
    return { video, url };
}

/** The reel's and the end card's sound files, decoded once and kept for every export after (a failed one is tried again next time). */
const buffers = new Map<string, Promise<AudioBuffer | null>>();

function decoded(audio: AudioContext, src: string): Promise<AudioBuffer | null> {
    let buffer = buffers.get(src);
    if (!buffer) {
        buffer = fetch(src)
            .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
            .then((data) => audio.decodeAudioData(data))
            .catch(() => { buffers.delete(src); return null; });
        buffers.set(src, buffer);
    }
    return buffer;
}

/** A sound on the reel's clock, decoded: from `from` to `until` seconds into the reel, starting `offset` s into the file. */
interface Cue { buffer: AudioBuffer; from: number; until: number; offset: number; volume: number; fadeOut: number | null }

/** How far ahead of its moment a sound is scheduled, in seconds: a frame or two late on the reel's clock still starts it on time. */
const LEAD = 0.25;

function seek(v: HTMLVideoElement, t: number): Promise<void> {
    return new Promise((resolve) => {
        if (Math.abs(v.currentTime - t) < 0.01 && v.readyState >= 2) { resolve(); return; }
        v.addEventListener('seeked', () => resolve(), { once: true });
        v.currentTime = t;
    });
}

async function run(o: Parameters<typeof renderReel>[0], token: { cancelled: boolean; stop: (() => void) | null }): Promise<Rendered> {
    const format = pickFormat();
    if (!format) throw new Error('This browser can’t record video. Try Chrome, Edge or Safari.');
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Couldn’t start drawing.');

    const disposers: (() => void)[] = [];
    let rec: MediaRecorder | null = null;
    o.onStage('prepare');
    try {
        const loaded = o.src ? await loadVideo(o.src) : null;
        const video = loaded?.video ?? null;
        if (loaded) disposers.push(() => { loaded.video.pause(); loaded.video.removeAttribute('src'); loaded.video.load(); URL.revokeObjectURL(loaded.url); });
        if (token.cancelled) throw new Cancelled();
        await document.fonts?.ready;
        await loadImages(o.draft.doc, o.profile);

        const clip = clipLength(o.draft, video);
        const total = reelLength(o.draft, clip, o.profile);
        const stream = canvas.captureStream(30);
        disposers.push(() => stream.getTracks().forEach((t) => t.stop()));

        // The reel's sounds and the end card's music and sounds, decoded before the recording starts; one that won't load is left out.
        const audio = o.audio;
        const cues: Cue[] = [];
        if (audio) {
            const level = o.soundLevel ?? soundLevelOf(o.draft.doc, o.profile.sounds);
            // Auto sounds may run on into the end card (its whoosh); what the creator added stops with the clip.
            const layers = presentSounds(o.draft.doc.layers, level).flatMap((l) => (l.kind === 'audio' && l.sound?.src
                ? [{ src: l.sound.src, from: Math.max(0, l.from), until: Math.min(total, l.sound.auto ? l.until : Math.min(l.until, clip)), offset: Math.max(0, l.sound.offset), volume: l.sound.volume, fadeOut: null }]
                : []));
            const card = o.draft.doc.endCard
                ? cardAudio(cardDesign(o.draft.doc, o.profile)).map((c) => ({ src: c.src, from: clip + c.at, until: clip + c.until, offset: 0, volume: c.volume, fadeOut: c.fadeOut }))
                : [];
            await Promise.all([...layers, ...card].filter((c) => c.until > c.from).map(async ({ src, ...c }) => {
                const buffer = await decoded(audio, src);
                if (buffer) cues.push({ ...c, buffer });
            }));
            if (token.cancelled) throw new Cancelled();
        }
        const clipVolume = Math.max(0, Math.min(1, o.draft.doc.clipVolume ?? 1));

        // One sound track for all of it: the clip's own sound, the reel's and the card's.
        let clipSound = false;
        let mix: MediaStreamAudioDestinationNode | null = null;
        if (audio && (video || cues.length)) {
            try {
                const dest = audio.createMediaStreamDestination();
                if (video) {
                    try {
                        const node = audio.createMediaElementSource(video);
                        const gain = audio.createGain();
                        gain.gain.value = clipVolume;
                        node.connect(gain).connect(dest);
                        disposers.push(() => { node.disconnect(); gain.disconnect(); });
                        clipSound = true;
                    } catch { /* the clip plays muted; the other sounds still go in */ }
                }
                if (clipSound || cues.length) {
                    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
                    mix = dest;
                    // Silence from the first frame on: a track nothing plays into records nothing, and a later sound could then land at the start of the file.
                    const hold = audio.createConstantSource();
                    hold.offset.value = 0;
                    hold.connect(dest);
                    hold.start();
                    disposers.push(() => { hold.stop(); hold.disconnect(); });
                }
                await audio.resume();
            } catch {
                clipSound = false;
                mix = null;
            }
        }
        let withSound = clipSound || (!!mix && cues.length > 0);
        if (video && !clipSound) video.muted = true;

        const pending = mix ? [...cues] : [];
        const playing: AudioBufferSourceNode[] = [];
        disposers.push(() => playing.forEach((s) => { try { s.stop(); } catch { /* never started */ } s.disconnect(); }));
        /** Schedules each sound due within LEAD of reel second `t`, from wherever the reel is: one already under way starts part-way in. */
        const cue = (t: number) => {
            if (!audio || !mix) return;
            const now = audio.currentTime;
            for (let i = pending.length - 1; i >= 0; i--) {
                const c = pending[i];
                const { from, until } = c;
                if (t < from - LEAD) continue;
                pending.splice(i, 1);
                const offset = c.offset + Math.max(0, t - from);
                if (t >= until || offset >= c.buffer.duration) continue;
                const start = now + Math.max(0, from - t), stop = now + (until - t);
                const gain = audio.createGain();
                gain.gain.setValueAtTime(c.volume, start);
                if (c.fadeOut) {
                    // The music fades out over its last seconds, to silence at the card's end.
                    gain.gain.setValueAtTime(c.volume, Math.max(start, stop - c.fadeOut));
                    gain.gain.linearRampToValueAtTime(0, stop);
                }
                const node = audio.createBufferSource();
                node.buffer = c.buffer;
                node.connect(gain).connect(mix);
                node.start(start, offset);
                node.stop(stop);
                playing.push(node);
            }
        };

        const frame = (t: number) => drawFrame(ctx, { draft: o.draft, profile: o.profile, t, video, scale: 1, duration: clip });
        if (video) await seek(video, 0);
        frame(0);
        if (token.cancelled) throw new Cancelled();

        const recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: BITRATE, audioBitsPerSecond: 160_000 });
        rec = recorder;
        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
        o.onStage('encode');

        await new Promise<void>((resolve, reject) => {
            let phase: 'video' | 'clock' = video ? 'video' : 'clock';
            let base = 0, start = performance.now(), hiddenAt = 0, raf = 0;
            const stop = () => {
                cancelAnimationFrame(raf);
                document.removeEventListener('visibilitychange', onVisibility);
                video?.removeEventListener('error', onError);
            };
            const onError = () => { stop(); reject(new Error('The clip stopped loading.')); };
            token.stop = () => { stop(); video?.pause(); reject(new Cancelled()); };
            recorder.onerror = () => { stop(); reject(new Error('The recorder stopped.')); };
            const onVisibility = () => {
                if (document.hidden) {
                    hiddenAt = performance.now();
                    cancelAnimationFrame(raf);
                    video?.pause();
                    if (recorder.state === 'recording') recorder.pause();
                    if (cues.length) void audio?.suspend();
                } else {
                    if (recorder.state === 'paused') recorder.resume();
                    if (cues.length) void audio?.resume();
                    start += performance.now() - hiddenAt;
                    if (phase === 'video') video?.play().catch(() => {});
                    raf = requestAnimationFrame(tick);
                }
            };
            const tick = () => {
                let t: number;
                if (phase === 'video' && video) {
                    t = video.currentTime;
                    if (video.ended || t >= clip - 0.02) {
                        video.pause();
                        phase = 'clock';
                        base = clip;
                        start = performance.now();
                        t = clip;
                    }
                } else {
                    t = base + (performance.now() - start) / 1000;
                }
                cue(t);
                if (t >= total) {
                    frame(total - 0.001);
                    o.onProgress(1);
                    stop();
                    resolve();
                    return;
                }
                frame(t);
                o.onProgress(t / total);
                raf = requestAnimationFrame(tick);
            };
            document.addEventListener('visibilitychange', onVisibility);
            video?.addEventListener('error', onError);
            recorder.start(1000);
            if (video) {
                video.play().then(() => { raf = requestAnimationFrame(tick); }).catch(async () => {
                    // Sound isn't allowed without a fresh click: record without it rather than not at all.
                    video.muted = true;
                    withSound = !!mix && cues.length > 0;
                    try { await video.play(); raf = requestAnimationFrame(tick); } catch { stop(); reject(new Error('The clip wouldn’t play.')); }
                });
            } else {
                start = performance.now();
                raf = requestAnimationFrame(tick);
            }
        });

        recorder.stop();
        await stopped;
        const blob = new Blob(chunks, { type: format.type });
        if (!blob.size) throw new Error('The recording came out empty.');
        return { blob, format, withSound };
    } finally {
        if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* already stopping */ } }
        for (const d of disposers.reverse()) { try { d(); } catch { /* best effort */ } }
    }
}

/**
 * Whether the clip has a sound track: true, false, or null when this browser
 * can't tell. Firefox and Safari say so directly; Chrome only after decoding
 * some, so the clip plays muted for a moment first.
 */
export async function probeSound(src: string): Promise<boolean | null> {
    type Probe = HTMLVideoElement & { mozHasAudio?: boolean; audioTracks?: { length: number }; webkitAudioDecodedByteCount?: number };
    const v = document.createElement('video') as Probe;
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    try {
        await new Promise<void>((resolve, reject) => { v.onloadeddata = () => resolve(); v.onerror = () => reject(new Error('no clip')); v.src = src; });
        if (typeof v.mozHasAudio === 'boolean') return v.mozHasAudio;
        if (v.audioTracks) return v.audioTracks.length > 0;
        if (typeof v.webkitAudioDecodedByteCount === 'number') {
            await v.play().catch(() => {});
            await new Promise((r) => setTimeout(r, 700));
            v.pause();
            return v.webkitAudioDecodedByteCount > 0;
        }
        return null;
    } catch {
        return null;
    } finally {
        v.removeAttribute('src');
        v.load();
    }
}

// ── On the server ─────────────────────────────────────────────────────

/** The server's heartbeat: the step, the frame, seconds in, its memory and the machine's, in MB. */
interface Beat { step: string; frame: number; frames: number; s: number; mb: number; machine: number | null }

export interface ServerJob {
    /** Where the backend stored the MP4 in reel-exports. */
    done: Promise<{ path: string }>;
    cancel: () => void;
}

/**
 * The reel rendered to MP4 by the backend (apps/backend app/api/reel/render)
 * with this same renderer, and stored in reel-exports there: MP4 whatever the
 * browser, faster than real time, and the tab may sit in the background.
 * Closing the tab or cancelling stops it. The answer streams in NDJSON:
 * stages, progress over the frames, then the stored path or an error. A Free
 * account whose one export is used gets a plain 429 before anything streams;
 * that throws a BackendCallError whose `upgrade` is true.
 */
export function renderOnServer(o: {
    reelId: string;
    draft: RenderDraft;
    profile: RenderProfile;
    clipUrl: string | null;
    onProgress: (fraction: number) => void;
    onStage: (stage: 'prepare' | 'encode' | 'save') => void;
}): ServerJob {
    const abort = new AbortController();
    const done = (async () => {
        const res = await fetch('/api/backend/reel/render', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
            body: JSON.stringify({ reelId: o.reelId, draft: { read: o.draft.read, doc: o.draft.doc, clipDuration: o.draft.clipDuration }, profile: o.profile, clipUrl: o.clipUrl }),
        }).catch((e: unknown) => { throw abort.signal.aborted ? new Cancelled() : e; });
        if (!res.ok || !res.body) {
            const body = (await res.json().catch(() => null)) as BackendError | null;
            if (isUpgrade(res.status, body)) throw new BackendCallError(res.status, body!);
            throw new Error(body?.error ?? `The render didn’t start (${res.status}).`);
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest = '';
        /** The server's last heartbeat: when it's killed outright (out of memory or time) this is all that says where. */
        let beat: Beat | null = null;
        for (;;) {
            const { value, done: end } = await reader.read().catch((e: unknown) => { throw abort.signal.aborted ? new Cancelled() : e; });
            if (end) break;
            rest += value;
            const lines = rest.split('\n');
            rest = lines.pop() ?? '';
            for (const line of lines) {
                if (!line.trim()) continue;
                const m = JSON.parse(line) as { stage?: 'prepare' | 'encode' | 'save'; progress?: number; done?: boolean; path?: string; error?: string; beat?: Beat };
                if (m.error) throw new Error(m.error);
                if (m.beat) { beat = m.beat; continue; }
                if (m.stage) o.onStage(m.stage);
                if (typeof m.progress === 'number') o.onProgress(m.progress);
                if (m.done && m.path) return { path: m.path };
            }
        }
        if (abort.signal.aborted) throw new Cancelled();
        const where = beat ? ` (the server went quiet after ${beat.s} s at ${beat.step}, frame ${beat.frame} of ${beat.frames}, ${beat.mb} MB${beat.machine != null ? ` · ${beat.machine} MB in all` : ''})` : '';
        throw new Error(`The render stopped before it finished${where}.`);
    })();
    return { done, cancel: () => abort.abort() };
}
