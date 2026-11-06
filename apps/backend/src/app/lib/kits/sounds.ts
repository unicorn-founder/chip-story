// app/lib/kits/sounds.ts
//
// A kit's sound pack: its own take on each moment the app puts a sound on (a
// pop, a whoosh, two card reveals, an impact, a riser, a win and a lose sting;
// prompts.ts SOUNDS), in the style the brief describes. Made the way the app's
// built-in sounds are (apps/backend/scripts/make-sfx.mjs): ElevenLabs draws
// three takes, and a model that can hear keeps the one that matches, is clean
// and doesn't sound cheap; two more takes if it likes none.
//
// Vercel has no ffmpeg, so takes come back as WAV (16-bit stereo, 44.1 kHz),
// mixed down to mono, trimmed of silence, levelled alike (−20 dB average, peaks
// under −1 dB) and faded out here, then stored as WAV, which the app's preview and ffmpeg-kit
// both play. A sound that can't be drawn is left out: the app then uses its
// built-in one for that moment.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { SOUNDS, soundPrompt, type Brief, type SoundSpec } from '@/app/lib/kits/prompts';
import type { SoundSlot } from '@/app/lib/kits/types';

const SFX_MODEL = process.env.KIT_SFX_MODEL ?? 'elevenlabs/sound-effects-v2';
const JUDGE_MODEL = process.env.KIT_SFX_JUDGE_MODEL ?? 'google/gemini-3.8-flash';
const RATE = 44100;
const TARGET_RMS = -20;
const PEAK = -1;
const SILENCE = -50;
const FADE = 0.025;
/** Gateway cost per second of sound drawn, when it reports none. */
const PER_SECOND = 0.001;

/** One take: raw 16-bit mono samples, through the AI Gateway's speech endpoint (where sound effects live). */
async function drawTake(prompt: string, seconds: number): Promise<{ pcm: Int16Array; cost: number }> {
    for (let attempt = 1; ; attempt++) {
        const res = await fetch('https://ai-gateway.vercel.sh/v4/ai/speech-model', {
            method: 'POST',
            signal: AbortSignal.timeout(60_000),
            headers: {
                Authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY}`, 'Content-Type': 'application/json',
                'ai-speech-model-specification-version': '4', 'ai-gateway-protocol-version': '0.0.1', 'ai-model-id': SFX_MODEL,
            },
            body: JSON.stringify({ text: prompt, outputFormat: 'wav', providerOptions: { elevenlabs: { durationSeconds: seconds, promptInfluence: 0.6 } } }),
        });
        const j = await res.json().catch(() => ({})) as { audio?: string; providerMetadata?: unknown };
        if (j.audio) {
            const pcm = monoOf(Buffer.from(j.audio, 'base64'));
            return { pcm, cost: gatewayCost(j.providerMetadata) || (pcm.length / RATE) * PER_SECOND };
        }
        // ElevenLabs is "temporarily unavailable" when many takes are drawn at once.
        if (attempt === 3) throw new Error(`Sound effect failed: ${JSON.stringify(j).slice(0, 160)}`);
        await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
}

/**
 * A WAV as 16-bit mono samples at RATE. ElevenLabs sends 16-bit stereo at
 * 44.1 kHz; the header is read rather than assumed, and the channels are mixed
 * down (effects in a reel don't need to be stereo).
 */
function monoOf(file: Buffer): Int16Array {
    if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE') throw new Error('Not a WAV.');
    let channels = 1, rate = RATE, bits = 16, data: Buffer | null = null;
    for (let at = 12; at + 8 <= file.length;) {
        const id = file.toString('latin1', at, at + 4), size = file.readUInt32LE(at + 4);
        if (id === 'fmt ') { channels = file.readUInt16LE(at + 10); rate = file.readUInt32LE(at + 12); bits = file.readUInt16LE(at + 22); }
        if (id === 'data') { data = file.subarray(at + 8, Math.min(file.length, at + 8 + size)); break; }
        at += 8 + size + (size & 1);
    }
    if (!data || bits !== 16 || rate !== RATE) throw new Error(`Unexpected WAV: ${channels} ch, ${rate} Hz, ${bits} bit.`);
    const frames = Math.floor(data.length / (2 * channels));
    const out = new Int16Array(frames);
    for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += data.readInt16LE((i * channels + c) * 2);
        out[i] = Math.round(sum / channels);
    }
    return out;
}

const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));
/** A tail this far under the take's own peak is inaudible in a reel: it's cut. */
const TAIL = 36;
/** Fade where a take is cut short of its own end. */
const CUT_FADE = 0.12;

/** Average level in dB of samples [from, to). */
function rmsDb(pcm: Int16Array, from: number, to: number): number {
    let sum = 0;
    for (let i = from; i < to; i++) sum += pcm[i] * pcm[i];
    return db(Math.sqrt(sum / Math.max(1, to - from)) / 32768);
}

/**
 * Silence trimmed from the start, the faint tail from the end (TAIL under its
 * own peak), cut to `max` seconds (a rising sound from its start, so its peak
 * stays at its end), levelled to TARGET_RMS without peaking past PEAK, and
 * faded. Null when the take is silence, or meant to rise and doesn't: it's
 * drawn again.
 */
export function level(pcm: Int16Array, { max = Infinity, rising = false }: { max?: number; rising?: boolean } = {}): Int16Array | null {
    let peak = 0;
    for (const s of pcm) peak = Math.max(peak, Math.abs(s));
    const floor = 32768 * 10 ** (SILENCE / 20), tail = Math.max(floor, peak * 10 ** (-TAIL / 20));
    let a = 0, b = pcm.length - 1;
    while (a < pcm.length && Math.abs(pcm[a]) < floor) a++;
    while (b > a && Math.abs(pcm[b]) < tail) b--;
    if (b - a < RATE * 0.05) return null;
    let cut = pcm.subarray(a, b + 1);
    const keep = Math.round(max * RATE);
    const short = cut.length > keep;
    if (short) cut = rising ? cut.subarray(cut.length - keep) : cut.subarray(0, keep);
    // A riser gets louder: its last quarter clearly above its first.
    const q = Math.floor(cut.length / 4);
    if (rising && rmsDb(cut, cut.length - q, cut.length) < rmsDb(cut, 0, q) + 3) return null;
    let sum = 0, top = 0;
    for (const s of cut) { sum += s * s; top = Math.max(top, Math.abs(s)); }
    const gain = 10 ** (Math.min(TARGET_RMS - db(Math.sqrt(sum / cut.length) / 32768), PEAK - db(top / 32768)) / 20);
    // Faded in where a rising sound lost its start, out where any sound lost its end.
    const fadeIn = short && rising ? Math.round(CUT_FADE * RATE) : 0;
    const fadeOut = Math.min(Math.round((short && !rising ? CUT_FADE : FADE) * RATE), Math.floor(cut.length / 4));
    const out = new Int16Array(cut.length);
    for (let i = 0; i < cut.length; i++) {
        const env = Math.min(fadeIn ? Math.min(1, i / fadeIn) : 1, cut.length - i <= fadeOut ? (cut.length - i) / fadeOut : 1);
        out[i] = Math.max(-32768, Math.min(32767, Math.round(cut[i] * gain * env)));
    }
    return out;
}

/** 16-bit mono PCM as a WAV file. */
export function wav(pcm: Int16Array): Buffer {
    const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
    head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
    head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

const verdict = z.object({
    takes: z.array(z.object({
        take: z.number().int(),
        matches: z.boolean().describe('It sounds like what is asked for, in the style asked for.'),
        clean: z.boolean().describe('No noise, hiss, clipping, distortion, voices or long silent tail.'),
        cheap: z.boolean().describe('It sounds cheap, generic, tinny or obviously AI-made.'),
    })),
    best: z.number().int().nullable().describe('The take to keep, or null when none is good enough to use in a reel.'),
});

/** The listening pass: which take to keep (1-based), or null. */
async function pick(prompt: string, takes: Buffer[]): Promise<{ best: number | null; fallback: number; cost: number }> {
    const res = await generateText({
        model: JUDGE_MODEL,
        abortSignal: AbortSignal.timeout(60_000),
        output: Output.object({ schema: verdict }),
        messages: [{
            role: 'user',
            content: [
                { type: 'text', text: `You are a sound designer choosing a sound effect for short poker videos on TikTok and Instagram.\n\nThe sound should be: "${prompt}"\n\nListen to each take. Judge whether it matches, whether it is clean, and whether it feels cheap, generic or AI-made. Then pick the single best take, or none if none is good enough.` },
                ...takes.flatMap((t, i) => [{ type: 'text' as const, text: `Take ${i + 1}:` }, { type: 'file' as const, data: t, mediaType: 'audio/wav' }]),
            ],
        }],
    });
    const out = res.output;
    const ok = out.takes.find((t) => t.matches && t.clean && !t.cheap) ?? out.takes.find((t) => t.matches) ?? out.takes[0];
    return { best: out.best, fallback: ok?.take ?? 1, cost: gatewayCost(res.providerMetadata) };
}

/** One of the kit's sounds: the best of three takes (or five), as a WAV and its length. */
async function drawSound(spec: SoundSpec, brief: Pick<Brief, 'name' | 'style' | 'sound'>, spend: (usd: number) => void): Promise<{ wav: Buffer; length: number }> {
    const prompt = soundPrompt(spec, brief);
    const take = async () => {
        for (let i = 0; i < 3; i++) {
            const { pcm, cost } = await drawTake(prompt, spec.seconds);
            spend(cost);
            const levelled = level(spec.reverse ? pcm.slice().reverse() : pcm, spec);
            if (levelled) return levelled;
        }
        throw new Error(`${spec.id}: no usable take (silent, or not rising)`);
    };
    // A take that never came out usable is dropped; the sound goes on with the others.
    const takesOf = async (n: number) => (await Promise.allSettled(Array.from({ length: n }, take)))
        .flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    let takes = await takesOf(3);
    if (!takes.length) throw new Error(`${spec.id}: no usable take (silent, or not rising)`);
    let files = takes.map(wav);
    let judged = await pick(prompt, files);
    spend(judged.cost);
    if (judged.best === null) {
        takes = [...takes, ...(await takesOf(2))];
        files = takes.map(wav);
        judged = await pick(prompt, files);
        spend(judged.cost);
    }
    const i = Math.max(0, Math.min(takes.length - 1, (judged.best ?? judged.fallback) - 1));
    return { wav: files[i], length: Math.round((takes[i].length / RATE) * 100) / 100 };
}

/**
 * The kit's sound pack (or just the `only` sounds), three at a time. `onSound`
 * gets each one as it's ready; a sound that fails is logged and left out.
 */
export async function drawSoundPack(
    brief: Pick<Brief, 'name' | 'style' | 'sound'>, spend: (usd: number) => void,
    onSound: (slot: SoundSlot, sound: { wav: Buffer; length: number }) => Promise<void>,
    only?: SoundSlot[],
): Promise<void> {
    const queue = SOUNDS.filter((s) => !only || only.includes(s.id));
    await Promise.all(Array.from({ length: 3 }, async () => {
        for (let spec = queue.shift(); spec; spec = queue.shift()) {
            try {
                await onSound(spec.id, await drawSound(spec, brief, spend));
            } catch (e) {
                console.warn('[kits] sound left out', spec.id, e instanceof Error ? e.message : e);
            }
        }
    }));
}
