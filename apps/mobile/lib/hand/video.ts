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
//                 on top, still moving; subtitles over that, as one timed image
//                 sequence; the clip's sound at its volume, mixed
//                 with the sound layers as lib/hand/mix does it; then, with an
//                 end card, the last frame held, blurred, under it; the card
//                 itself as captured frames, so its animations play
//   analyzeLoudness — the clip's level every 0.1 s, for auto sounds to keep
//                 off the players' reactions
//   extractSound — the sound of a video from Photos, as an m4a to add as a layer
//   encodeForUpload — the 1080p HEVC copy of a clip kept in Storage
//
// Arguments go through executeWithArguments, never a joined string, so a path
// with a space cannot split. Errors a screen shows are in the app's language;
// ffmpeg's own log stays as it is. The export's Cancel stops the composite's
// own ffmpeg sessions (cancelComposite) and nothing else: an upload's encode
// running alongside carries on.

import * as FileSystem from 'expo-file-system/legacy';
import { FFmpegKit, FFprobeKit, ReturnCode, type FFmpegSession } from 'ffmpeg-kit-react-native';
import { timesAway, whenActive } from '@/lib/foreground';
import { mixGraph, type MixSound } from '@/lib/hand/mix';
import { t } from '@/lib/i18n';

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
/**
 * Caps the tiled frame. ffmpeg holds about 3.5 copies of it while tiling and
 * encoding: measured on a Mac with the same tile filter, 80M pixels peaked at
 * ~450 MB and 157M at ~810 MB. 160M lets a clip up to ~30 s keep 720px tiles,
 * which a small third hand at the edge of the frame needs: at 524px the reader
 * missed one twice; at 720 it found it twice. Long clips still shrink.
 */
const MOSAIC_PIXEL_BUDGET = 160e6;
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
    await check(session);
}

async function check(session: FFmpegSession): Promise<void> {
    const code = await session.getReturnCode();
    if (!ReturnCode.isSuccess(code)) {
        const logs = await session.getAllLogsAsString();
        throw new Error(`ffmpeg failed: ${(logs ?? '').slice(-600)}`);
    }
}

/** What a cancelled export throws, so the editor can tell it from a failure and say nothing. */
export class ExportCancelled extends Error {
    constructor() { super('The export was cancelled.'); }
}

/** The composite now running: whether it was cancelled, and its ffmpeg sessions to stop. */
const compositing = { stopped: false, sessions: new Set<number>() };

/** Stops the composite now running (the export's Cancel). Other ffmpeg work carries on. */
export function cancelComposite() {
    compositing.stopped = true;
    for (const id of compositing.sessions) void FFmpegKit.cancel(id);
}

/** Whether the composite last started was cancelled: the export checks before it saves to Photos. */
export const compositeCancelled = () => compositing.stopped;

/** One of the composite's ffmpeg runs, started with its session known so cancelComposite can stop it. */
async function runCancellable(args: string[]): Promise<void> {
    if (compositing.stopped) throw new ExportCancelled();
    const session = await new Promise<FFmpegSession>((resolve, reject) => {
        FFmpegKit.executeWithArgumentsAsync(args, resolve).then((started) => {
            compositing.sessions.add(started.getSessionId());
            if (compositing.stopped) void FFmpegKit.cancel(started.getSessionId());
        }, reject);
    });
    compositing.sessions.delete(session.getSessionId());
    if (compositing.stopped) throw new ExportCancelled();
    await check(session);
}

export async function probeDuration(uri: string): Promise<number> {
    const session = await FFprobeKit.getMediaInformation(toPath(uri));
    const info = session.getMediaInformation();
    const d = Number(info?.getDuration());
    if (!(d > 0)) throw new Error(t.reel.errors.noLength);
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
    if (count < 2) throw new Error(t.reel.errors.tooShort);
    return { fps, count };
}

/**
 * Tile the sampled frames into one JPEG; the last row is padded black.
 *
 * Standard Huffman tables: with the default "optimal" ones ffmpeg's JPEG encoder
 * allocates 6 bytes per pixel up front, 829 MB for a 7200×19200 mosaic, which an
 * iPhone 13 Pro refused ("Error while opening encoder"). Same pixels, ~7% bigger file.
 */
export async function buildMosaic(dir: string, count: number, out: string): Promise<void> {
    const rows = Math.ceil(count / COLS);
    for (const q of [4, 8, 14]) {
        await FileSystem.deleteAsync(out, { idempotent: true });
        await run([
            '-v', 'error', '-framerate', '1', '-i', `${toPath(dir)}f%04d.jpg`,
            '-vf', `tile=${COLS}x${rows}`, '-frames:v', '1', '-q:v', String(q), '-huffman', 'default', '-y', toPath(out),
        ]);
        const info = await FileSystem.getInfoAsync(out);
        if (info.exists && info.size <= MAX_MOSAIC_BYTES) return;
    }
    throw new Error(t.reel.errors.tooLong);
}

export interface OverlayLayer {
    /** file:// URI of a 1080×1920 transparent PNG. */
    uri: string;
    from: number;
    to: number;
    /** One faded element on its own: its whole span and fades, in seconds (its PNGs may cover only part of it). */
    fade?: { from: number; to: number; fadeIn: number; fadeOut: number };
}

/**
 * Whether a faded element's PNG covers part of its fade in or out: only then does it
 * need to loop into a stream to fade. The rest of its span is a still like any other.
 */
const fading = (l: OverlayLayer) => !!l.fade
    && ((l.fade.fadeIn > 0 && l.from < l.fade.from + l.fade.fadeIn) || (l.fade.fadeOut > 0 && l.to > l.fade.to - l.fade.fadeOut));

/** ffmpeg filters that fade a stream's alpha in from `from` and out before `to`. */
function alphaFades(f: { from: number; to: number; fadeIn: number; fadeOut: number }): string {
    return (f.fadeIn > 0 ? `,fade=t=in:st=${f.from.toFixed(3)}:d=${f.fadeIn.toFixed(3)}:alpha=1` : '')
        + (f.fadeOut > 0 ? `,fade=t=out:st=${(f.to - f.fadeOut).toFixed(3)}:d=${f.fadeOut.toFixed(3)}:alpha=1` : '');
}

/** A GIF placed in output pixels: its centre, size and rotation in degrees. */
export interface GifOverlay { uri: string; cx: number; cy: number; w: number; h: number; rotation: number; from: number; to: number; fadeIn: number; fadeOut: number }

/** An added sound: `offset` seconds into the file play from `at` seconds into the reel for `length`. */
/** A sound layer as the export mixes it; `role` as in lib/hand/mix. */
export interface SoundMix { uri: string; at: number; offset: number; length: number; volume: number; role: MixSound['role']; fadeOut?: number }

export interface CompositeExtras {
    /** The clip's length; the reel is cut to it, whatever the sounds run to. */
    duration: number;
    gifs: GifOverlay[];
    sounds: SoundMix[];
    /** The clip's own sound, 0..1. */
    soundVolume: number;
    /**
     * Seconds the clip's last frame is held before `duration`: a table replay's
     * video runs as long as the hand, the reel on while its voice-over finishes.
     */
    clipPad?: number;
    /**
     * An end card after the clip, `hold` seconds over the last frame (blurred if
     * `blur`): 1080×1920 PNGs, each shown from `from` to `to` seconds into the
     * card — one where nothing moves, one per captured frame where something does
     * (lib/hand/end-card-design endCardFrames).
     */
    outro?: {
        frames: { uri: string; from: number; to: number }[]; hold: number; blur: boolean;
        /** The background brought to life (lib/hand/end-card-design CardBg.video): looped under the captured card, which leaves it out. */
        clip?: string;
    };
    /**
     * Subtitles (lib/hand/captions.ts): transparent 1080×1920 PNGs back to back
     * from the clip's start, each shown from `from` to `to` seconds, blank ones
     * between lines. One input, as the end card's frames are: a capture per
     * spoken word, each an input of its own, would be more than ffmpeg takes.
     */
    captions?: { uri: string; from: number; to: number }[];
}

/** Timed frames (the end card's, the subtitles) as an ffconcat list: each shown for its stretch, the last listed twice, as the demuxer wants. */
function endCardList(frames: { uri: string; from: number; to: number }[]): string {
    const file = (uri: string) => `file '${toPath(uri).replace(/'/g, "'\\''")}'`;
    const lines = ['ffconcat version 1.0'];
    for (const f of frames) lines.push(file(f.uri), `duration ${Math.max(0.001, f.to - f.from).toFixed(4)}`);
    const last = frames[frames.length - 1];
    if (last) lines.push(file(last.uri));
    return `${lines.join('\n')}\n`;
}

/** The clip's sound fades out over its last moment when an end card follows, rather than cutting off. */
const SOUND_TAIL = 0.8;

async function hasSound(uri: string): Promise<boolean> {
    const session = await FFprobeKit.getMediaInformation(toPath(uri));
    const streams = session.getMediaInformation()?.getStreams() ?? [];
    return streams.some((s) => s.getType() === 'audio');
}

/** The sound of a video as AAC in an m4a; its length in seconds. */
export async function extractSound(videoUri: string, out: string): Promise<number> {
    if (!(await hasSound(videoUri))) throw new Error(t.reel.errors.noSound);
    await run(['-y', '-i', toPath(videoUri), '-vn', '-c:a', 'aac', '-b:a', '192k', toPath(out)]);
    return probeDuration(out);
}

/**
 * Composite the reel. Hardware H.264 first; ffmpeg-kit "min" has no libx264,
 * so where VideoToolbox is missing (Android, simulator quirks) fall back to the
 * MPEG-4 encoder snapshot-detail already ships with.
 */
export async function composite(clipUri: string, layers: OverlayLayer[], out: string, extras: CompositeExtras): Promise<void> {
    compositing.stopped = false;
    compositing.sessions.clear();
    const { gifs, sounds, soundVolume, duration, outro } = extras;
    // The end card's frames as one timed image sequence (an ffconcat list), not an input each:
    // a background that moves the whole time is ~150 frames, more inputs than ffmpeg takes.
    const sequence = outro ? toUri(`${toPath(out)}.endcard.ffconcat`) : null;
    if (outro && sequence) await FileSystem.writeAsStringAsync(sequence, endCardList(outro.frames));
    const subtitles = extras.captions?.length ? toUri(`${toPath(out)}.captions.ffconcat`) : null;
    if (subtitles && extras.captions) await FileSystem.writeAsStringAsync(subtitles, endCardList(extras.captions));
    // With an end card, nothing on the clip runs into it.
    const stop = outro ? duration : Infinity;
    const between = (from: number, to: number) => `enable='between(t,${Math.max(0, from).toFixed(3)},${Math.min(to, stop).toFixed(3)})'`;
    const inputs = [
        // A faded element's PNG loops into a stream (its alpha changes over time); the rest are stills.
        ...layers.flatMap((l) => (fading(l) ? ['-loop', '1', '-framerate', '30', '-t', l.to.toFixed(3), '-i', toPath(l.uri)] : ['-i', toPath(l.uri)])),
        // GIFs loop for as long as they show.
        ...gifs.flatMap((g) => ['-ignore_loop', '0', '-i', toPath(g.uri)]),
        ...sounds.flatMap((s) => ['-i', toPath(s.uri)]),
        ...(sequence ? ['-f', 'concat', '-safe', '0', '-i', toPath(sequence)] : []),
        ...(outro?.clip ? ['-stream_loop', '-1', '-i', toPath(outro.clip)] : []),
        // Last, so the inputs above keep their numbers.
        ...(subtitles ? ['-f', 'concat', '-safe', '0', '-i', toPath(subtitles)] : []),
    ];
    // The end card's hold: the last frame cloned for `hold` seconds and blurred from the clip's end.
    // And before it, the clip's last frame held up to `duration` (a replay's voice running on).
    const held = Math.max(0, extras.clipPad ?? 0) + (outro?.hold ?? 0);
    const hold = held > 0 ? `tpad=stop_mode=clone:stop_duration=${held.toFixed(3)},` : '';
    // gblur, not boxblur: ffmpeg-kit "min" is the LGPL build, which has no boxblur.
    const blur = outro?.blur ? `,gblur=sigma=28:enable='gte(t,${duration.toFixed(3)})'` : '';
    const chain = [`[0:v]${hold}scale=${REEL_W}:${REEL_H}:force_original_aspect_ratio=increase,crop=${REEL_W}:${REEL_H},setsar=1${blur}[v0]`];
    let v = 0;
    layers.forEach((l, i) => {
        // Scaled in case the capture came out at another size (device pixel ratio).
        chain.push(`[${i + 1}:v]scale=${REEL_W}:${REEL_H}${fading(l) && l.fade ? `,format=rgba${alphaFades(l.fade)}` : ''}[o${i + 1}]`);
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
        chain.push(`[${input}:v]scale=${Math.round(g.w)}:${Math.round(g.h)},format=rgba${alphaFades(g)}${turn}[g${j}]`);
        chain.push(`[v${v}][g${j}]overlay=${Math.round(g.cx - bw / 2)}:${Math.round(g.cy - bh / 2)}:${between(g.from, g.to)}[v${v + 1}]`);
        v++;
    });
    if (subtitles) {
        // Over everything on the clip, GIFs included, as the web draws them; never into the end card.
        const input = 1 + layers.length + gifs.length + sounds.length + (sequence ? 1 : 0) + (outro?.clip ? 1 : 0);
        chain.push(`[${input}:v]setpts=PTS-STARTPTS,scale=${REEL_W}:${REEL_H},format=rgba[subs]`);
        chain.push(`[v${v}][subs]overlay=0:0:eof_action=pass:${between(0, duration)}[v${v + 1}]`);
        v++;
    }
    if (outro?.clip) {
        // The animated background, from the clip's end for the hold, over the held last frame and under the card.
        const input = 1 + layers.length + gifs.length + sounds.length + 1;
        chain.push(`[${input}:v]trim=duration=${outro.hold.toFixed(3)},setpts=PTS-STARTPTS+${duration.toFixed(3)}/TB,scale=${REEL_W}:${REEL_H}:force_original_aspect_ratio=increase,crop=${REEL_W}:${REEL_H},setsar=1,fps=30[bgclip]`);
        chain.push(`[v${v}][bgclip]overlay=0:0:eof_action=pass:enable='gte(t,${duration.toFixed(3)})'[v${v + 1}]`);
        v++;
    }
    if (outro) {
        // The card's captured frames from the clip's end, each for its stretch, the last held; its own fade in is in the captures.
        const input = 1 + layers.length + gifs.length + sounds.length;
        chain.push(`[${input}:v]setpts=PTS-STARTPTS+${duration.toFixed(3)}/TB,scale=${REEL_W}:${REEL_H},format=rgba[endseq]`);
        chain.push(`[v${v}][endseq]overlay=0:0:eof_action=repeat:enable='gte(t,${duration.toFixed(3)})'[v${v + 1}]`);
        v++;
    }
    chain.push(`[v${v}]format=yuv420p[out]`);

    // Sound: the clip's own as it is, unless its volume changed, sounds were added
    // or an end card follows; then mixed as lib/hand/mix describes (effects under
    // voices, silence under the end card, evened out to the platforms' loudness).
    let audioMap = ['-map', '0:a?'];
    if (sounds.length || soundVolume !== 1 || outro) {
        const first = 1 + layers.length + gifs.length;
        const { chain: audio, out } = mixGraph({
            clip: soundVolume > 0 && await hasSound(clipUri), clipVolume: soundVolume,
            sounds: sounds.map((s, j) => ({ ...s, input: first + j })),
            duration, tail: outro ? SOUND_TAIL : null,
        });
        chain.push(...audio);
        audioMap = out ? ['-map', out] : ['-an'];
    }
    const total = duration + (outro?.hold ?? 0);
    const common = ['-y', '-i', toPath(clipUri), ...inputs, '-filter_complex', chain.join(';'), '-map', '[out]', ...audioMap, '-t', total.toFixed(3)];
    const tail = ['-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', toPath(out)];
    try {
        // iOS takes the hardware encoder from an app in the background: a run the app left during
        // goes again in H.264 once it's back (lib/foreground). Only one that failed in front falls back.
        for (;;) {
            await whenActive();
            const away = timesAway();
            try {
                await runCancellable([...common, '-c:v', 'h264_videotoolbox', '-b:v', '10M', '-profile:v', 'high', ...tail]);
                break;
            } catch (e) {
                // Cancelled, not failed: no second try with the other encoder.
                if (e instanceof ExportCancelled) throw e;
                if (timesAway() !== away) continue;
                await runCancellable([...common, '-c:v', 'mpeg4', '-q:v', '3', ...tail]);
                break;
            }
        }
    } finally {
        if (sequence) await FileSystem.deleteAsync(sequence, { idempotent: true });
        if (subtitles) await FileSystem.deleteAsync(subtitles, { idempotent: true });
    }
}

/**
 * The clip's loudness every 0.1 s, in dB RMS: on these clips, its loud moments
 * are the players and the rail reacting, which auto sounds keep clear of
 * (lib/hand/autosound). Empty for a clip without sound. `scratch` is a file
 * ffmpeg writes the levels to.
 */
export async function analyzeLoudness(uri: string, scratch: string): Promise<number[]> {
    if (!(await hasSound(uri))) return [];
    await FileSystem.deleteAsync(scratch, { idempotent: true });
    await run([
        '-v', 'error', '-i', toPath(uri), '-vn',
        '-af', `aresample=8000,asetnsamples=n=800:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file='${toPath(scratch)}'`,
        '-f', 'null', '-',
    ]);
    const text = await FileSystem.readAsStringAsync(scratch);
    await FileSystem.deleteAsync(scratch, { idempotent: true });
    return text.split('\n').filter((l) => l.startsWith('lavfi.')).map((l) => {
        const v = Number(l.split('=')[1]);
        return Number.isFinite(v) ? Math.round(v) : -90;
    });
}

/** A clip at or under this whole-file bitrate (and 1080p) is uploaded as it is: 8 Mb/s of video plus sound. */
const UPLOAD_COPY_MAX_BITRATE = 9e6;

/**
 * The copy of a clip kept in Storage (lib/hand/clip-upload): the short side at
 * most 1080 px, HEVC at 8 Mb/s from the hardware encoder, with the clip's own
 * sound. About 60 MB a minute, where a 4K original is several hundred. Tagged
 * hvc1 so QuickTime and browsers play it. A clip that is already that small,
 * in codecs mp4 holds, is only rewrapped as mp4: encoding it would make it bigger.
 */
export async function encodeForUpload(uri: string, out: string): Promise<void> {
    const info = (await FFprobeKit.getMediaInformation(toPath(uri))).getMediaInformation();
    const streams = info?.getStreams() ?? [];
    const video = streams.find((s) => s.getType() === 'video');
    const audio = streams.find((s) => s.getType() === 'audio');
    const bitrate = Number(info?.getBitrate());
    const small = !!video && Math.min(video.getWidth(), video.getHeight()) <= 1080 && bitrate > 0 && bitrate <= UPLOAD_COPY_MAX_BITRATE;
    if (small && ['h264', 'hevc'].includes(video.getCodec()) && (!audio || audio.getCodec() === 'aac')) {
        try {
            await run(['-v', 'error', '-y', '-i', toPath(uri), '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy',
                ...(video.getCodec() === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-movflags', '+faststart', toPath(out)]);
            return;
        } catch {
            // Encoded below instead.
        }
    }
    const scale = "scale='if(gt(iw,ih),-2,min(iw,1080))':'if(gt(iw,ih),min(ih,1080),-2)',format=yuv420p";
    const common = ['-v', 'error', '-y', '-i', toPath(uri), '-map', '0:v:0', '-map', '0:a:0?', '-vf', scale];
    const tail = ['-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', toPath(out)];
    try {
        await run([...common, '-c:v', 'hevc_videotoolbox', '-b:v', '8M', '-tag:v', 'hvc1', ...tail]);
    } catch {
        try {
            await run([...common, '-c:v', 'h264_videotoolbox', '-b:v', '10M', '-profile:v', 'high', ...tail]);
        } catch {
            await run([...common, '-c:v', 'mpeg4', '-q:v', '3', ...tail]);
        }
    }
}

/** One JPEG from the exported reel, for the "Ready to post" sheet. */
export async function posterFrame(video: string, at: number, out: string): Promise<void> {
    await run(['-y', '-ss', at.toFixed(2), '-i', toPath(video), '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '4', toPath(out)]);
}
