// lib/hand/wav.ts
//
// The creator's recorded voice made into what the voice-over voice is cloned
// from (lib/hand/voice.ts sampleFrom), the way the web studio makes it
// (apps/web lib/reel/voice.ts sampleFrom), so both apps give the backend the
// same thing: 16-bit mono PCM at 24 kHz with the silence before the first word
// and after the last cut off (a little kept), at most 30 s, levelled so a
// quiet microphone still gives the voice something to go on, as a WAV file in
// base64. ffmpeg has already turned the recording into raw samples; this part
// is pure, so it can be checked off the phone.

export const RATE = 24000;
/** The backend's bounds on a sample (app/lib/voice.ts SAMPLE_MIN_S, SAMPLE_MAX_S). */
export const SAMPLE_MIN_S = 6;
export const SAMPLE_MAX_S = 30;
/** Quieter than this (of full scale) is silence. */
const SILENCE = 0.02;
/** Kept of the silence before the first word and after the last, seconds. */
const LEAD = 0.15;
const TAIL = 0.25;
/** The loudest sample is brought up to this, at most four times louder. */
const PEAK = 0.89;
const MAX_GAIN = 4;

/** Raw samples trimmed, capped and levelled: what's kept, how long it is, and the gain applied. */
export function trimSample(pcm: Int16Array): { pcm: Int16Array; seconds: number } {
    const quiet = SILENCE * 32768;
    let a = 0, b = pcm.length;
    while (a < b && Math.abs(pcm[a]) < quiet) a++;
    while (b > a && Math.abs(pcm[b - 1]) < quiet) b--;
    a = Math.max(0, a - Math.round(RATE * LEAD));
    b = Math.min(pcm.length, b + Math.round(RATE * TAIL), a + RATE * SAMPLE_MAX_S);
    let peak = 0;
    for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(pcm[i]));
    const gain = peak > 0 ? Math.min(MAX_GAIN, (PEAK * 32767) / peak) : 1;
    const out = new Int16Array(Math.max(0, b - a));
    for (let i = 0; i < out.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(pcm[a + i] * gain)));
    return { pcm: out, seconds: out.length / RATE };
}

/** Samples as a 16-bit mono WAV file at RATE. */
export function wavBytes(pcm: Int16Array): Uint8Array {
    const data = pcm.length * 2;
    const bytes = new Uint8Array(44 + data);
    const v = new DataView(bytes.buffer);
    const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + data, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, data, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true);
    return bytes;
}

// ── Base64, without relying on the engine having atob/btoa ─────────────

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
    const t = new Uint8Array(128).fill(255);
    for (let i = 0; i < ALPHABET.length; i++) t[ALPHABET.charCodeAt(i)] = i;
    return t;
})();

export function fromBase64(s: string): Uint8Array {
    const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
    const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let o = 0;
    for (let i = 0; i + 1 < clean.length; i += 4) {
        const a = LOOKUP[clean.charCodeAt(i)], b = LOOKUP[clean.charCodeAt(i + 1)];
        const c = i + 2 < clean.length ? LOOKUP[clean.charCodeAt(i + 2)] : 0;
        const d = i + 3 < clean.length ? LOOKUP[clean.charCodeAt(i + 3)] : 0;
        const n = (a << 18) | (b << 12) | (c << 6) | d;
        out[o++] = (n >> 16) & 255;
        if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
        if (i + 3 < clean.length) out[o++] = n & 255;
    }
    return out.subarray(0, o);
}

export function toBase64(bytes: Uint8Array): string {
    const parts: string[] = [];
    // In chunks: one string per few kilobytes rather than one concatenation per byte.
    for (let start = 0; start < bytes.length; start += 3 * 4096) {
        const end = Math.min(bytes.length, start + 3 * 4096);
        let chunk = '';
        for (let i = start; i < end; i += 3) {
            const a = bytes[i], b = i + 1 < end ? bytes[i + 1] : 0, c = i + 2 < end ? bytes[i + 2] : 0;
            const n = (a << 16) | (b << 8) | c;
            chunk += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63]
                + (i + 1 < end ? ALPHABET[(n >> 6) & 63] : '=') + (i + 2 < end ? ALPHABET[n & 63] : '=');
        }
        parts.push(chunk);
    }
    return parts.join('');
}

/** Little-endian 16-bit samples from raw bytes (ffmpeg's s16le). */
export function samplesOf(bytes: Uint8Array): Int16Array {
    const n = Math.floor(bytes.length / 2);
    const out = new Int16Array(n);
    const v = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
    for (let i = 0; i < n; i++) out[i] = v.getInt16(i * 2, true);
    return out;
}
