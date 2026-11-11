// src/lib/reel/loudness.ts
//
// How loud the clip is, every tenth of a second: what the auto sounds read to
// keep clear of the players' reactions and to sit at the right level next to
// them (lib/reel/autosound.ts, ReelDoc.loudness). The phone measures it with
// ffmpeg's astats (RMS level over 0.1 s windows, apps/mobile lib/hand/video.ts
// analyzeLoudness); here the browser decodes the clip's sound with Web Audio
// and does the same sums. Measured once per reel, in the editor.
//
// Browser only (fetch, OfflineAudioContext). Not synced to the backend.

/** Seconds per measurement. */
const STEP = 0.1;
/** What a silent window reads as, dB: the phone's floor. */
const FLOOR = -90;
/** Decoded at a low rate: the level is all that's needed, and an hour of 44.1 kHz stereo floats is a lot of memory. */
const RATES = [8000, 22050, 44100];

/**
 * The clip's RMS level in dB (full scale, over all channels) for every 0.1 s,
 * rounded; null when the clip has no sound or this browser can't decode it.
 */
export async function measureLoudness(clipUrl: string, signal?: AbortSignal): Promise<number[] | null> {
    if (typeof window === 'undefined') return null;
    const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!Offline) return null;
    let data: ArrayBuffer;
    try {
        const res = await fetch(clipUrl, { signal });
        if (!res.ok) return null;
        data = await res.arrayBuffer();
    } catch {
        return null;
    }
    let buffer: AudioBuffer | null = null;
    for (const rate of RATES) {
        if (signal?.aborted) return null;
        try {
            const ctx = new Offline(1, 1, rate);
            // decodeAudioData detaches the bytes it's given: a copy each try.
            buffer = await ctx.decodeAudioData(data.slice(0));
            break;
        } catch {
            // This rate isn't allowed here, or the clip has no sound it can decode; the next rate tells which.
        }
    }
    if (!buffer || !buffer.length || !buffer.numberOfChannels) return null;
    return levels(buffer);
}

/** RMS per window, in dB. */
function levels(buffer: AudioBuffer): number[] {
    const win = Math.max(1, Math.round(buffer.sampleRate * STEP));
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    const out: number[] = [];
    for (let start = 0; start < buffer.length; start += win) {
        const end = Math.min(buffer.length, start + win);
        let sum = 0;
        for (const ch of channels) {
            for (let i = start; i < end; i++) sum += ch[i] * ch[i];
        }
        const mean = sum / ((end - start) * channels.length);
        const db = mean > 0 ? 10 * Math.log10(mean) : FLOOR;
        out.push(Math.max(FLOOR, Math.round(db)));
    }
    return out;
}
