// app/lib/reel-export.ts
//
// Rendering a hand reel to MP4 on the server, so every export is H.264/AAC
// whatever browser asked for it (a browser's own recorder gives WebM in
// Firefox, and Instagram won't take WebM). The frames are drawn by the web
// app's own renderer (reel-render/, a synced copy of apps/web lib/reel) on a
// Skia canvas (@napi-rs/canvas), so the export matches the editor's preview.
//
//   clip ─ ffmpeg decode (cover-cropped to 1080×1920, 30 fps, raw RGBA) ┐
//   drawFrame(t) for every frame: the clip, then the end card           ├─ ffmpeg encode → MP4
//   the clip's sound + the reel's sound layers + the card's (cardAudio) ┘
//
// The card's animated background is a second decode, looping, fed to the
// renderer frame by frame (provideClipSource). Pictures, the clip and the
// sounds must be ours: our Supabase Storage, or the web app's /audio files.
// Rendering runs faster than real time and doesn't care whether the tab that
// asked is in front. The result goes where the browser's export went:
// reel-exports/{uid}/{reelId}.mp4 (the web app records it with markExported).

import { spawn, type ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { access, chmod, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, ImageData, loadImage, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { FRAME_H, FRAME_W, cardDesign, drawFrame, picturesFor, provideClipSource, providePicture, reelLength, type RenderDraft, type RenderProfile } from './reel-render/render';
import { cardAudio } from './reel-render/end-card';
import { presentSounds, roleOf, soundLevelOf } from './reel-render/autosound';

const W = FRAME_W, H = FRAME_H, FPS = 30;
const FRAME_BYTES = W * H * 4;
/** The longest reel rendered, clip and card together, in seconds: past this a request would outlive the function. */
export const MAX_SECONDS = 180;
/** Where the web app serves its built-in music and sounds (/audio/…). */
const WEB_ORIGIN = (process.env.WEB_ORIGIN ?? 'https://app.pokercreator.ai').replace(/\/+$/, '');

export type ExportStage = 'prepare' | 'encode' | 'save';
/** Where a render is, for the route's heartbeat: a render killed outright (out of memory, out of time) can't say so itself. */
export interface ExportStatus { step: string; frame: number; frames: number }
export class ExportRefused extends Error {}
/** A step of the render that failed, named, so the dialog and the logs say which (`step: detail`). */
export class ExportFailed extends Error {
    constructor(readonly step: string, detail: string) { super(`${step}: ${detail.trim().split('\n').slice(-2).join(' ').slice(0, 240)}`); }
}

// ── Tools ─────────────────────────────────────────────────────────────

let fontsReady = false;
/** The web app's two faces, from @fontsource, under the names the renderer asks for when there's no page; and the card suits, which neither face has and a server has no system font for. */
function registerFonts() {
    if (fontsReady) return;
    const dir = (pkg: string) => join(process.cwd(), 'node_modules/@fontsource', pkg, 'files');
    for (const subset of ['latin', 'latin-ext']) {
        for (const w of [400, 500, 600, 700, 800]) {
            GlobalFonts.registerFromPath(join(dir('schibsted-grotesk'), `schibsted-grotesk-${subset}-${w}-normal.woff2`), 'Schibsted Grotesk');
            GlobalFonts.registerFromPath(join(dir('geist-mono'), `geist-mono-${subset}-${w}-normal.woff2`), 'Geist Mono');
        }
    }
    GlobalFonts.registerFromPath(join(dir('noto-sans-symbols-2'), 'noto-sans-symbols-2-symbols-400-normal.woff2'), 'Noto Sans Symbols 2');
    fontsReady = true;
}

/**
 * The ffmpeg binary. Its package marks it executable in an install script,
 * which a locked-down install may skip, and the function's own files are
 * read-only: then a copy in /tmp is made executable instead.
 */
let checkedBin: string | null = null;
async function ffmpegBin(): Promise<string> {
    if (checkedBin) return checkedBin;
    const shipped = ffmpegInstaller.path;
    let bin = shipped;
    try { await access(shipped, constants.X_OK); } catch {
        bin = join(tmpdir(), 'ffmpeg-reel');
        try { await access(bin, constants.X_OK); } catch {
            await copyFile(shipped, bin).catch((e: unknown) => { throw new ExportFailed('ffmpeg missing', `${shipped}: ${e}`); });
            await chmod(bin, 0o755);
        }
    }
    // Once per instance: a binary that's there but won't run fails here, by name, not halfway through a render.
    const { code, stderr } = await ffmpegOnce(bin, ['-hide_banner', '-version']);
    if (code !== 0) throw new ExportFailed('ffmpeg won’t run', `${bin} (${process.arch}): ${stderr || `exit ${code}`}`);
    checkedBin = bin;
    return bin;
}

/** Runs ffmpeg to the end; its stderr, for the duration and errors. */
function ffmpegOnce(bin: string, args: string[]): Promise<{ code: number | null; stderr: string }> {
    return new Promise((resolve) => {
        const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let stderr = '';
        p.stderr.on('data', (d) => { stderr += d; });
        p.on('close', (code) => resolve({ code, stderr }));
        p.on('error', (e) => resolve({ code: -1, stderr: String(e) }));
    });
}

/** How long a media file runs and whether it has sound, from ffmpeg's own report (the package ships no ffprobe). */
async function probe(bin: string, file: string): Promise<{ seconds: number | null; audio: boolean }> {
    const { stderr } = await ffmpegOnce(bin, ['-hide_banner', '-i', file]);
    const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
    return { seconds: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null, audio: /Stream #\S+.*: Audio:/.test(stderr) };
}

// ── Where things may come from ────────────────────────────────────────

const storageBase = () => (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');

/** A file in our Supabase Storage (public or signed), or one of the web app's built-in sounds; null for anything else. */
export function ourUrl(src: string): string | null {
    if (src.startsWith('/audio/')) return `${WEB_ORIGIN}${src}`;
    const base = storageBase();
    return base && src.startsWith(`${base}/storage/v1/object/`) ? src : null;
}

async function download(url: string, to: string, signal: AbortSignal): Promise<string> {
    // No redirects: a signed-out page that bounces to /login would otherwise come back as the file.
    const res = await fetch(url, { signal, redirect: 'manual' });
    if (!res.ok) throw new Error(`${res.status} for ${url.split('?')[0]}`);
    if (/text\/html/i.test(res.headers.get('content-type') ?? '')) throw new Error(`a web page, not a file, at ${url.split('?')[0]}`);
    await writeFile(to, Buffer.from(await res.arrayBuffer()));
    return to;
}

// ── Decoding ──────────────────────────────────────────────────────────

/** A video decoded by ffmpeg to raw 1080×1920 RGBA frames, read one at a time as the render needs them. */
class FrameReader {
    readonly canvas: Canvas & { readyState: number; videoWidth: number; videoHeight: number };
    private ctx: SKRSContext2D;
    private proc: ChildProcess;
    private queue: Buffer[] = [];
    private cur = Buffer.allocUnsafe(FRAME_BYTES);
    private off = 0;
    private ended = false;
    private wake: (() => void) | null = null;
    /** Frames handed to the canvas so far. */
    shown = 0;
    /** Why the decoder couldn't start, if it couldn't. */
    error: string | null = null;

    constructor(bin: string, file: string, loop: boolean) {
        const c = createCanvas(W, H) as FrameReader['canvas'];
        // What the renderer reads of a <video> (drawClip, drawCover).
        c.readyState = 0;
        c.videoWidth = W;
        c.videoHeight = H;
        this.canvas = c;
        this.ctx = c.getContext('2d');
        this.proc = spawn(bin, [
            '-v', 'error', '-threads', '2', ...(loop ? ['-stream_loop', '-1'] : []), '-i', file, '-an',
            '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS}`,
            '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
        ], { stdio: ['ignore', 'pipe', 'ignore'] });
        const out = this.proc.stdout!;
        out.on('data', (chunk: Buffer) => {
            for (let i = 0; i < chunk.length;) {
                const n = Math.min(FRAME_BYTES - this.off, chunk.length - i);
                chunk.copy(this.cur, this.off, i, i + n);
                this.off += n;
                i += n;
                if (this.off === FRAME_BYTES) { this.queue.push(this.cur); this.cur = Buffer.allocUnsafe(FRAME_BYTES); this.off = 0; }
            }
            // A few frames ahead is enough; holding more only costs memory.
            if (this.queue.length > 4) out.pause();
            this.wake?.();
        });
        const end = () => { this.ended = true; this.wake?.(); };
        out.on('end', end);
        this.proc.on('error', (e) => { this.error = String(e); end(); });
    }

    /** Puts frame `index` on the canvas, reading forward to it; past the end the last frame stays. */
    async showFrame(index: number): Promise<void> {
        while (this.shown <= index) {
            while (!this.queue.length && !this.ended) {
                this.proc.stdout!.resume();
                await new Promise<void>((r) => { this.wake = r; });
                this.wake = null;
            }
            const f = this.queue.shift();
            if (this.queue.length <= 2) this.proc.stdout!.resume();
            if (!f) return;
            if (this.shown === index) {
                this.ctx.putImageData(new ImageData(new Uint8ClampedArray(f.buffer, f.byteOffset, f.length), W, H), 0, 0);
                this.canvas.readyState = 4;
            }
            this.shown++;
        }
    }

    stop() { this.proc.kill('SIGKILL'); }
}

// ── Sound ─────────────────────────────────────────────────────────────

/** A sound file on the reel's clock: from `at` s into the reel for `dur` s, starting `offset` s into the file. */
interface Part { file: string; role: 'fx' | 'voice' | 'music' | 'card'; at: number; offset: number; dur: number; volume: number; fadeOut: number | null }

/**
 * Effects back off a little once the voices pass about −20 dB: a safety net, as
 * auto sounds are already set against the clip around them (reel-render/autosound).
 */
const DUCK_FX = 'threshold=0.1:ratio=1.6:attack=5:release=350';
/** The clip dips a few dB under each effect, so a hit lands. */
const DIP_CLIP = 'threshold=0.06:ratio=3:attack=5:release=300';
/** What Instagram and TikTok normalise to, give or take. */
const LOUDNESS = 'loudnorm=I=-14:TP=-1.5:LRA=11';
/** With an end card, the clip and what was added fade out over the clip's last this many seconds; effects run on into the card. */
const SOUND_TAIL = 0.8;
const FORMAT = 'aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';

/**
 * The sound track as ffmpeg filters, mixed the way an editor would (the
 * phone's apps/mobile lib/hand/mix.ts):
 *
 *   - effects back off a little whenever someone speaks or shouts: the clip's
 *     sound and any voice-over drive a compressor on the effects (sidechain)
 *   - the clip dips a little under each effect, so a hit still lands
 *   - music sits underneath, as it was added
 *   - with an end card, the clip, voices and music fade out over the clip's
 *     last moment; effects run on into the card (its whoosh)
 *   - the card's own music and sounds as they were, on top
 *   - the whole reel evened out to the loudness the platforms play at (−14
 *     LUFS, peaks under −1.5 dB)
 *
 * Written for ffmpeg 4.1, which the Linux package ships: every part is padded
 * to the whole reel, so the compressors' two inputs end together and amix keeps
 * a constant scale, which `volume` then undoes (4.1's amix has no `normalize`).
 */
function soundGraph(o: { clipInput: number | null; clipVolume: number; clip: number; total: number; parts: (Part & { input: number })[]; endCard: boolean }): string | null {
    const T = o.total.toFixed(3);
    const chain: string[] = [];
    const mix = (inputs: string[], out: string) => {
        chain.push(inputs.length === 1 ? `${inputs[0]}anull[${out}]` : `${inputs.join('')}amix=inputs=${inputs.length}:duration=longest:dropout_transition=0,volume=${inputs.length}[${out}]`);
        return `[${out}]`;
    };
    const split = (from: string, a: string, b: string): [string, string] => {
        chain.push(`${from}asplit=2[${a}][${b}]`);
        return [`[${a}]`, `[${b}]`];
    };

    let clip: string | null = null;
    if (o.clipInput !== null) {
        chain.push(`[${o.clipInput}:a]atrim=0:${o.clip.toFixed(3)},asetpts=PTS-STARTPTS,${FORMAT},volume=${o.clipVolume.toFixed(3)},apad,atrim=0:${T}[clip]`);
        clip = '[clip]';
    }
    const labels: Record<Part['role'], string[]> = { fx: [], voice: [], music: [], card: [] };
    o.parts.forEach((p, k) => {
        const ms = Math.round(Math.max(0, p.at) * 1000);
        const fade = p.fadeOut ? `,afade=t=out:st=${Math.max(0, p.dur - p.fadeOut).toFixed(3)}:d=${Math.min(p.fadeOut, p.dur).toFixed(3)}` : '';
        chain.push(`[${p.input}:a]atrim=start=${p.offset.toFixed(3)}:duration=${p.dur.toFixed(3)},asetpts=PTS-STARTPTS,${FORMAT},volume=${p.volume.toFixed(3)}${fade},adelay=${ms}|${ms},apad,atrim=0:${T}[p${k}]`);
        labels[p.role].push(`[p${k}]`);
    });
    let voices = labels.voice;

    // The effects, backing off under whoever speaks; the clip dipping under them.
    let fx = labels.fx.length ? mix(labels.fx, 'fxbus') : null;
    const speakers = [...(clip ? [clip] : []), ...voices];
    if (fx && speakers.length) {
        const pairs = speakers.map((sp, i) => split(sp, `sp${i}`, `spk${i}`));
        const mains = pairs.map(([m]) => m);
        if (clip) clip = mains[0];
        voices = mains.slice(clip ? 1 : 0);
        const key = mix(pairs.map(([, k]) => k), 'voicekey');
        chain.push(`${fx}${key}sidechaincompress=${DUCK_FX}[fxduck]`);
        fx = '[fxduck]';
        if (clip) {
            const [main, fxKey] = split(fx, 'fxmain', 'fxkey');
            chain.push(`${clip}${fxKey}sidechaincompress=${DIP_CLIP}[clipdip]`);
            clip = '[clipdip]';
            fx = main;
        }
    }

    // The clip, voices and music; faded out as the end card comes in.
    const bedParts = [...(clip ? [clip] : []), ...voices, ...labels.music];
    let bed = bedParts.length ? mix(bedParts, 'bed') : null;
    if (bed && o.endCard) {
        const t = Math.min(SOUND_TAIL, o.clip / 2);
        chain.push(`${bed}afade=t=out:st=${(o.clip - t).toFixed(3)}:d=${t.toFixed(3)}[bedout]`);
        bed = '[bedout]';
    }
    const all = [...(bed ? [bed] : []), ...(fx ? [fx] : []), ...labels.card];
    if (!all.length) return null;
    const out = mix(all, 'all');
    chain.push(`${out}${LOUDNESS},${FORMAT}[aout]`);
    return chain.join(';');
}

// ── The render ────────────────────────────────────────────────────────

export interface ExportInput {
    userId: string;
    reelId: string;
    draft: RenderDraft;
    profile: RenderProfile;
    clipUrl: string | null;
    /** Where in reel-exports the MP4 goes, when not {uid}/{reelId}.mp4 (a job's video, app/lib/render-jobs). */
    path?: string;
}

/** The background clips the renderer is drawing right now, by URL (provideClipSource is module-wide). */
const liveClips = new Map<string, FrameReader>();
provideClipSource((uri) => {
    const r = liveClips.get(uri);
    return r && r.canvas.readyState >= 2 ? (r.canvas as unknown as HTMLVideoElement) : null;
});

/**
 * Renders the reel to MP4 and stores it in reel-exports/{uid}/{reelId}.mp4
 * (or `path`), replacing an earlier export in either format. `onStage` and `onProgress`
 * (0–1 over the frames) say how far it is; `signal` stops it.
 */
export async function exportReel(o: ExportInput, onStage: (s: ExportStage) => void, onProgress: (f: number) => void, signal: AbortSignal, status?: ExportStatus): Promise<{ path: string; seconds: number; bytes: number }> {
    const dir = await mkdtemp(join(tmpdir(), 'reel-'));
    try {
        const { file, seconds } = await renderReel(o, dir, onStage, onProgress, signal, status);
        onStage('save');
        if (status) status.step = 'upload';
        const body = await readFile(file);
        const path = o.path ?? `${o.userId}/${o.reelId}.mp4`;
        const storage = getSupabaseAdmin().storage.from('reel-exports');
        const { error } = await storage.upload(path, body, { upsert: true, contentType: 'video/mp4', cacheControl: '60' });
        if (error) throw new Error(`Couldn’t save the reel: ${error.message}`);
        // An earlier export from a browser that could only record WebM would linger otherwise.
        if (!o.path) await storage.remove([`${o.userId}/${o.reelId}.webm`]).catch(() => null);
        return { path, seconds, bytes: body.length };
    } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

/** Renders the reel to `dir`/reel.mp4, using `dir` for the files it downloads; the file and how long the reel runs. */
export async function renderReel(o: Omit<ExportInput, 'userId' | 'reelId'>, dir: string, onStage: (s: ExportStage) => void, onProgress: (f: number) => void, signal: AbortSignal, status: ExportStatus = { step: '', frame: 0, frames: 0 }): Promise<{ file: string; seconds: number }> {
    onStage('prepare');
    status.step = 'ffmpeg check';
    registerFonts();
    const bin = await ffmpegBin();
    const procs: (ChildProcess | FrameReader)[] = [];
    const myClips: string[] = [];
    const stopAll = () => procs.forEach((p) => (p instanceof FrameReader ? p.stop() : p.kill('SIGKILL')));
    signal.addEventListener('abort', stopAll, { once: true });
    try {
        // The clip, whole, before anything else: decoding a file is steadier than a stream.
        let clipFile: string | null = null;
        let clipInfo = { seconds: null as number | null, audio: false };
        if (o.clipUrl) {
            const url = ourUrl(o.clipUrl);
            if (!url) throw new ExportRefused('The clip has to be one of ours.');
            clipFile = await download(url, join(dir, 'clip'), signal);
            status.step = 'clip probe';
            clipInfo = await probe(bin, clipFile);
            if (clipInfo.seconds == null && !o.draft.clipDuration) throw new ExportFailed('clip unreadable', 'ffmpeg found no duration in it');
        }
        const clip = o.draft.clipDuration ?? clipInfo.seconds ?? 20;
        const total = reelLength(o.draft, clip, o.profile);
        if (total > MAX_SECONDS) throw new ExportRefused(`Reels up to ${MAX_SECONDS / 60} minutes export for now; this one runs ${Math.round(total)} s.`);

        // Every picture, loaded and handed to the renderer; one that isn't ours or won't load is left out, as in the editor.
        await Promise.all(picturesFor(o.draft.doc, o.profile).map(async (src) => {
            const url = ourUrl(src);
            if (!url) return;
            const res = await fetch(url, { signal }).catch(() => null);
            if (!res?.ok) return;
            const img = await loadImage(Buffer.from(await res.arrayBuffer())).catch(() => null);
            if (img) providePicture(src, img as unknown as HTMLImageElement);
        }));

        // The reel's sound layers (the auto sounds its Sounds level keeps) and the card's
        // music and sounds, each file downloaded once; one that isn't ours or won't load is left out.
        const design = o.draft.doc.endCard ? cardDesign(o.draft.doc, o.profile) : null;
        const files = new Map<string, Promise<string | null>>();
        const fileOf = (src: string): Promise<string | null> => {
            let f = files.get(src);
            if (!f) {
                const url = ourUrl(src);
                const to = join(dir, `sound-${files.size}`);
                f = !url ? Promise.resolve(null) : download(url, to, signal)
                    // One ffmpeg can't read would stop the whole encode; it's left out instead.
                    .then(async (file) => ((await probe(bin, file)).audio ? file : (console.warn('[reel-export] sound left out: no audio in', src), null)))
                    .catch((e: unknown) => { console.warn('[reel-export] sound left out:', String(e)); return null; });
                files.set(src, f);
            }
            return f;
        };
        const level = soundLevelOf(o.draft.doc, o.profile.sounds);
        const wanted: (Omit<Part, 'file'> & { src: string })[] = [];
        for (const l of presentSounds(o.draft.doc.layers, level)) {
            if (l.kind !== 'audio' || !l.sound?.src) continue;
            // Auto sounds may run on into the end card (its whoosh); what the creator added stops with the clip.
            const at = Math.max(0, l.from);
            const until = Math.min(total, l.sound.auto ? l.until : Math.min(l.until, clip));
            wanted.push({ src: l.sound.src, role: roleOf(l), at, offset: Math.max(0, l.sound.offset), dur: until - at, volume: Math.max(0, l.sound.volume), fadeOut: null });
        }
        if (design) {
            for (const c of cardAudio(design)) {
                // One under the clip's last seconds starts part-way in when the clip is shorter than its lead.
                const from = clip + c.at, stop = clip + c.until;
                const skip = Math.max(0, -from);
                wanted.push({ src: c.src, role: 'card', at: from + skip, offset: skip, dur: stop - from - skip, volume: c.volume, fadeOut: c.fadeOut });
            }
        }
        const parts: Part[] = [];
        await Promise.all(wanted.filter((w) => w.dur > 0.01 && w.at < total).map(async ({ src, ...w }) => {
            const file = await fileOf(src);
            if (file) parts.push({ ...w, file });
        }));
        // Mixed in a fixed order whatever finished downloading first.
        parts.sort((a, b) => a.at - b.at || a.role.localeCompare(b.role));
        const bgUrl = design?.bg.video?.uri ? ourUrl(design.bg.video.uri) : null;
        const bgFile = bgUrl ? await download(bgUrl, join(dir, 'bg'), signal).catch(() => null) : null;
        if (signal.aborted) throw new Error('Cancelled');

        // The encoder: frames on stdin, the sound from the files. A clip volume of 0 leaves the clip's sound out.
        const clipVolume = Math.max(0, o.draft.doc.clipVolume ?? 1);
        const clipAudio = !!clipFile && clipInfo.audio && clipVolume > 0;
        const firstPart = clipAudio ? 2 : 1;
        const graph = soundGraph({ clipInput: clipAudio ? 1 : null, clipVolume, clip, total, parts: parts.map((p, k) => ({ ...p, input: firstPart + k })), endCard: !!design });
        const outFile = join(dir, 'reel.mp4');
        const enc = spawn(bin, [
            '-v', 'error', '-y',
            '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
            ...(clipAudio ? ['-i', clipFile!] : []),
            ...parts.flatMap((p) => ['-i', p.file]),
            ...(graph ? ['-filter_complex', graph, '-map', '0:v', '-map', '[aout]', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'] : ['-map', '0:v']),
            // Two threads and a short lookahead: a function has a couple of CPUs, and each thread holds frames in memory.
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-threads', '2', '-x264-params', 'rc-lookahead=10',
            '-t', total.toFixed(3), '-movflags', '+faststart', outFile,
        ], { stdio: ['pipe', 'ignore', 'pipe'] });
        procs.push(enc);
        let encErr = '';
        enc.stderr!.on('data', (d) => { encErr += d; });
        // Without a listener a failed start would take the whole function down, and the stream would just stop.
        enc.on('error', (e) => { encErr += `\n${e}`; });
        let exited: number | null | undefined;
        const encoded = new Promise<number | null>((resolve) => enc.on('close', (code) => { exited = code; resolve(code); }));
        enc.stdin!.on('error', () => { /* the encoder stopped; its exit code says why */ });

        const video = clipFile ? new FrameReader(bin, clipFile, false) : null;
        if (video) procs.push(video);
        const canvas = createCanvas(W, H);
        const ctx = canvas.getContext('2d');
        const frames = Math.round(total * FPS);
        status.frames = frames;
        status.step = 'first frame';
        onStage('encode');
        let bg: FrameReader | null = null;
        let reported = -1;
        for (let i = 0; i < frames; i++) {
            if (signal.aborted) throw new Error('Cancelled');
            status.frame = i;
            if (i === 1) status.step = 'frames';
            const t = i / FPS;
            if (video && t < clip) {
                await video.showFrame(i);
                if (i === 0 && video.error) throw new ExportFailed('clip decode', video.error);
            }
            if (bgFile && design?.bg.video && t >= clip - 1) {
                // A second ahead, so the card opens on it.
                if (!bg) { bg = new FrameReader(bin, bgFile, true); procs.push(bg); liveClips.set(design.bg.video.uri, bg); myClips.push(design.bg.video.uri); }
                if (t >= clip) await bg.showFrame(Math.floor((t - clip) * FPS + 1e-6));
            }
            drawFrame(ctx as unknown as CanvasRenderingContext2D, { draft: o.draft, profile: o.profile, t, video: (video?.canvas ?? null) as unknown as HTMLVideoElement | null, scale: 1, duration: clip });
            // A copy: the canvas's own pixels change with the next frame, maybe before this one is written.
            if (exited !== undefined) throw new ExportFailed('encode', `exit ${exited}: ${encErr}`);
            // Waits for the encoder to take more — or to have stopped, which a bare 'drain' would wait for forever.
            if (!enc.stdin!.write(Buffer.from(canvas.data()))) await Promise.race([new Promise((r) => enc.stdin!.once('drain', r)), encoded]);
            const pct = Math.floor((i / frames) * 100);
            if (pct !== reported) { reported = pct; onProgress(i / frames); }
        }
        enc.stdin!.end();
        status.step = 'finishing the file';
        const code = await encoded;
        if (signal.aborted) throw new Error('Cancelled');
        if (code !== 0) throw new ExportFailed('encode', `exit ${code}: ${encErr}`);
        onProgress(1);
        return { file: outFile, seconds: total };
    } finally {
        signal.removeEventListener('abort', stopAll);
        stopAll();
        for (const uri of myClips) liveClips.delete(uri);
    }
}
