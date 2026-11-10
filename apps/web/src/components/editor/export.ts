'use client';

// src/components/editor/export.ts
//
// Rendering a reel in the browser, in real time: the clip plays in a private
// <video>, every animation frame is drawn by lib/reel/render.ts onto a
// 1080×1920 canvas, and the canvas (captureStream at 30 fps) plus the clip's
// sound (WebAudio: MediaElementSource → MediaStreamDestination) go into a
// MediaRecorder. MP4 (H.264/AAC) where the browser records it, else WebM
// (VP9/Opus). Past the clip the end card plays on a clock.
//
// A hidden tab stops drawing, so the recording pauses while the tab is in the
// background and picks up when it's back. Cancel stops it at once.
//
// The AudioContext must be created in the click that starts the export
// (browsers only let sound start from a user gesture); the dialog passes it in.

import { createClient } from '@/lib/supabase/browser';
import { clipLength, drawFrame, loadImages, reelLength, type RenderDraft, type RenderProfile } from '@/lib/reel/render';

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
        await loadImages(o.draft.doc);

        const clip = clipLength(o.draft, video);
        const total = reelLength(o.draft, clip);
        const stream = canvas.captureStream(30);
        disposers.push(() => stream.getTracks().forEach((t) => t.stop()));

        let withSound = false;
        if (video && o.audio) {
            try {
                const node = o.audio.createMediaElementSource(video);
                const dest = o.audio.createMediaStreamDestination();
                node.connect(dest);
                dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
                disposers.push(() => node.disconnect());
                await o.audio.resume();
                withSound = true;
            } catch {
                withSound = false;
            }
        }
        if (video && !withSound) video.muted = true;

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
                } else {
                    if (recorder.state === 'paused') recorder.resume();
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
                    withSound = false;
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

/** Uploads the export to reel-exports/{uid}/{id}.{ext}, replacing the last one, and returns its path. */
export async function uploadExport(uid: string, reelId: string, r: Rendered): Promise<string> {
    const supabase = createClient();
    const path = `${uid}/${reelId}.${r.format.ext}`;
    const { error } = await supabase.storage.from('reel-exports').upload(path, r.blob, { upsert: true, contentType: r.format.type, cacheControl: '60' });
    if (error) throw new Error(`Couldn’t save the reel: ${error.message}`);
    // An earlier export in the other format would linger otherwise.
    const other = `${uid}/${reelId}.${r.format.ext === 'mp4' ? 'webm' : 'mp4'}`;
    await supabase.storage.from('reel-exports').remove([other]).catch(() => null);
    return path;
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
