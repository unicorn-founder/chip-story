// lib/hand/video.ts
//
// Everything the hand reel does to video, on-device with ffmpeg-kit:
//
//   probe       — duration of a clip
//   sampleClip  — frames at a fixed rate, the same way scripts/runout-read.mjs
//                 samples them (rotation applied, never upscaled); they feed the
//                 mosaic and, kept on disk, the editor's preview and timeline
//   buildMosaic — those frames tiled row by row, COLS per row, into one JPEG
//   composite   — the exported reel: the clip cropped to 1080×1920 with one
//                 transparent overlay PNG per stretch of time in which nothing
//                 changes, each switched on with enable='between(t,a,b)'; GIFs
//                 on top, still moving; the clip's sound at its volume, mixed
//                 with any added sounds
//   extractSound — the sound of a video from Photos, as an m4a to add as a layer
//
// Arguments go through executeWithArguments, never a joined string, so a path
// with a space cannot split.

import * as FileSystem from 'expo-file-system/legacy';
import { FFmpegKit, FFprobeKit, ReturnCode } from 'ffmpeg-kit-react-native';

export const COLS = 10;
const MAX_FRAMES = 300;
const MAX_FPS = 6;
/**
 * Same cap as scripts/runout-read.mjs (--width 720), which the reader's accuracy
 * was measured with; at 480 one clip came back with the board reversed. The
 * pixel budget below still shrinks tiles for long clips.
 */
const MAX_TILE_WIDTH = 720;
const MIN_TILE_WIDTH = 320;
/** Keeps the tiled frame ffmpeg holds in memory around 120 MB (yuv420). */
const MOSAIC_PIXEL_BUDGET = 80e6;
/** The route refuses mosaics past 20 MB. */
const MAX_MOSAIC_BYTES = 18 * 1024 * 1024;

export const REEL_W = 1080;
export const REEL_H = 1920;

/**
 * ffmpeg wants a path, not a file:// URL. Photo library URLs on iOS end in a
 * `#…` fragment (an asset token), which ffmpeg would read as part of the name.
 */
export function toPath(uri: string): string {
    const bare = uri.replace(/[#?].*$/, '');
    return bare.startsWith('file://') ? decodeURI(bare.slice('file://'.length)) : bare;
}

export function toUri(path: string): string {
    return path.startsWith('file://') ? path : `file://${path}`;
}

async function run(args: string[]): Promise<void> {
    const session = await FFmpegKit.executeWithArguments(args);
    const code = await session.getReturnCode();
    if (!ReturnCode.isSuccess(code)) {
        const logs = await session.getAllLogsAsString();
        throw new Error(`ffmpeg failed: ${(logs ?? '').slice(-600)}`);
    }
}

export async function probeDuration(uri: string): Promise<number> {
    const session = await FFprobeKit.getMediaInformation(toPath(uri));
    const info = session.getMediaInformation();
    const d = Number(info?.getDuration());
    if (!(d > 0)) throw new Error('Could not read the clip’s length.');
    return d;
}

export function frameUri(dir: string, index: number): string {
    return `${dir}f${String(index + 1).padStart(4, '0')}.jpg`;
}

/** Same rate rule as the CLI: 6 fps, lowered so the clip never passes 300 frames. */
export function samplingFps(duration: number): number {
    return Math.min(MAX_FPS, Math.floor((MAX_FRAMES / duration) * 100) / 100);
}

export async function sampleClip(uri: string, duration: number, dir: string): Promise<{ fps: number; count: number }> {
    const fps = samplingFps(duration);
    const frames = Math.min(MAX_FRAMES, Math.ceil(duration * fps));
    // Worst case a portrait 9:16 tile; shrink the tile so the mosaic stays in budget.
    const fit = Math.sqrt(MOSAIC_PIXEL_BUDGET / (frames * (16 / 9)));
    const width = Math.max(MIN_TILE_WIDTH, Math.min(MAX_TILE_WIDTH, Math.floor(fit / 2) * 2));
    await FileSystem.deleteAsync(dir, { idempotent: true });
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    await run([
        '-v', 'error', '-i', toPath(uri),
        '-vf', `fps=${fps},scale='min(iw,${width})':-2`,
        '-frames:v', String(MAX_FRAMES), '-q:v', '3',
        `${toPath(dir)}f%04d.jpg`,
    ]);
    const count = (await FileSystem.readDirectoryAsync(dir)).filter((f) => /^f\d{4}\.jpg$/.test(f)).length;
    if (count < 2) throw new Error('The clip is too short to read.');
    return { fps, count };
}

/** Tile the sampled frames into one JPEG; the last row is padded black. */
export async function buildMosaic(dir: string, count: number, out: string): Promise<void> {
    const rows = Math.ceil(count / COLS);
    for (const q of [4, 8, 14]) {
        await FileSystem.deleteAsync(out, { idempotent: true });
        await run([
            '-v', 'error', '-framerate', '1', '-i', `${toPath(dir)}f%04d.jpg`,
            '-vf', `tile=${COLS}x${rows}`, '-frames:v', '1', '-q:v', String(q), '-y', toPath(out),
        ]);
        const info = await FileSystem.getInfoAsync(out);
        if (info.exists && info.size <= MAX_MOSAIC_BYTES) return;
    }
    throw new Error('The clip is too long to read in one go. Trim it to the hand.');
}

export interface OverlayLayer {
    /** file:// URI of a 1080×1920 transparent PNG. */
    uri: string;
    from: number;
    to: number;
}

/** A GIF placed in output pixels: its centre, size and rotation in degrees. */
export interface GifOverlay { uri: string; cx: number; cy: number; w: number; h: number; rotation: number; from: number; to: number }

/** An added sound: `offset` seconds into the file play from `at` seconds into the reel for `length`. */
export interface SoundMix { uri: string; at: number; offset: number; length: number; volume: number }

export interface CompositeExtras {
    /** The clip's length; the reel is cut to it, whatever the sounds run to. */
    duration: number;
    gifs: GifOverlay[];
    sounds: SoundMix[];
    /** The clip's own sound, 0..1. */
    soundVolume: number;
}

async function hasSound(uri: string): Promise<boolean> {
    const session = await FFprobeKit.getMediaInformation(toPath(uri));
    const streams = session.getMediaInformation()?.getStreams() ?? [];
    return streams.some((s) => s.getType() === 'audio');
}

/** The sound of a video as AAC in an m4a; its length in seconds. */
export async function extractSound(videoUri: string, out: string): Promise<number> {
    if (!(await hasSound(videoUri))) throw new Error('That video has no sound.');
    await run(['-y', '-i', toPath(videoUri), '-vn', '-c:a', 'aac', '-b:a', '192k', toPath(out)]);
    return probeDuration(out);
}

/**
 * Composite the reel. Hardware H.264 first; ffmpeg-kit "min" has no libx264,
 * so where VideoToolbox is missing (Android, simulator quirks) fall back to the
 * MPEG-4 encoder snapshot-detail already ships with.
 */
export async function composite(clipUri: string, layers: OverlayLayer[], out: string, extras: CompositeExtras): Promise<void> {
    const { gifs, sounds, soundVolume, duration } = extras;
    const between = (from: number, to: number) => `enable='between(t,${Math.max(0, from).toFixed(3)},${to.toFixed(3)})'`;
    const inputs = [
        ...layers.flatMap((l) => ['-i', toPath(l.uri)]),
        // GIFs loop for as long as they show.
        ...gifs.flatMap((g) => ['-ignore_loop', '0', '-i', toPath(g.uri)]),
        ...sounds.flatMap((s) => ['-i', toPath(s.uri)]),
    ];
    const chain = [`[0:v]scale=${REEL_W}:${REEL_H}:force_original_aspect_ratio=increase,crop=${REEL_W}:${REEL_H},setsar=1[v0]`];
    let v = 0;
    layers.forEach((l, i) => {
        // Scaled in case the capture came out at another size (device pixel ratio).
        chain.push(`[${i + 1}:v]scale=${REEL_W}:${REEL_H}[o${i + 1}]`);
        chain.push(`[v${v}][o${i + 1}]overlay=0:0:${between(l.from, l.to)}[v${v + 1}]`);
        v++;
    });
    gifs.forEach((g, j) => {
        const input = 1 + layers.length + j;
        const a = (g.rotation * Math.PI) / 180;
        // Rotated, the GIF grows to its bounding box; it is placed by that box's corner.
        const bw = Math.abs(g.w * Math.cos(a)) + Math.abs(g.h * Math.sin(a));
        const bh = Math.abs(g.w * Math.sin(a)) + Math.abs(g.h * Math.cos(a));
        const turn = a ? `,rotate=${a.toFixed(4)}:c=none:ow=rotw(${a.toFixed(4)}):oh=roth(${a.toFixed(4)})` : '';
        chain.push(`[${input}:v]scale=${Math.round(g.w)}:${Math.round(g.h)},format=rgba${turn}[g${j}]`);
        chain.push(`[v${v}][g${j}]overlay=${Math.round(g.cx - bw / 2)}:${Math.round(g.cy - bh / 2)}:${between(g.from, g.to)}[v${v + 1}]`);
        v++;
    });
    chain.push(`[v${v}]format=yuv420p[out]`);

    // Sound: the clip's own as it is, unless its volume changed or sounds were added.
    let audioMap = ['-map', '0:a?'];
    if (sounds.length || soundVolume !== 1) {
        const parts: string[] = [];
        if (soundVolume > 0 && await hasSound(clipUri)) {
            chain.push(`[0:a]volume=${soundVolume.toFixed(2)}[a0]`);
            parts.push('[a0]');
        }
        sounds.forEach((s, j) => {
            const input = 1 + layers.length + gifs.length + j;
            const ms = Math.round(Math.max(0, s.at) * 1000);
            chain.push(`[${input}:a]atrim=start=${s.offset.toFixed(3)}:end=${(s.offset + s.length).toFixed(3)},asetpts=PTS-STARTPTS,volume=${s.volume.toFixed(2)},adelay=delays=${ms}:all=1[s${j}]`);
            parts.push(`[s${j}]`);
        });
        if (parts.length > 1) {
            chain.push(`${parts.join('')}amix=inputs=${parts.length}:duration=longest:dropout_transition=0:normalize=0[aout]`);
            audioMap = ['-map', '[aout]'];
        } else {
            audioMap = parts.length ? ['-map', parts[0]] : ['-an'];
        }
    }
    const common = ['-y', '-i', toPath(clipUri), ...inputs, '-filter_complex', chain.join(';'), '-map', '[out]', ...audioMap, '-t', duration.toFixed(3)];
    const tail = ['-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', toPath(out)];
    try {
        await run([...common, '-c:v', 'h264_videotoolbox', '-b:v', '10M', '-profile:v', 'high', ...tail]);
    } catch {
        await run([...common, '-c:v', 'mpeg4', '-q:v', '3', ...tail]);
    }
}

/** One JPEG from the exported reel, for the "Ready to post" sheet. */
export async function posterFrame(video: string, at: number, out: string): Promise<void> {
    await run(['-y', '-ss', at.toFixed(2), '-i', toPath(video), '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '4', toPath(out)]);
}
