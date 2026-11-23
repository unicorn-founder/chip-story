// src/lib/reel/voice.ts
//
// Voice-overs in the creator's own voice, with subtitles, from the browser
// (the backend's app/lib/voice.ts does the work): the voice they recorded
// once, a script written from the hand or by them, the voice-over spoken in
// their voice with its words timed, and subtitles for a voice-over they
// recorded themselves. Everything goes through the studio's backend proxy.
//
// The recording is turned into what the voice is cloned from here: decoded,
// mixed to mono, resampled to 24 kHz, trimmed of the silence at both ends, at
// most 30 s, and written as a 16-bit WAV, so every browser's recorder (WebM,
// MP4) gives the backend the same thing.

import { callBackend } from '@/lib/backend';
import { seats } from './hand';
import { describeHand } from './replay';
import type { ReadResult, ReelDoc } from './types';

export interface VoiceStatus { at: string; seconds: number }
export interface Word { text: string; from: number; to: number }
export interface VoiceOver { url: string; length: number; words: Word[] }

/**
 * What the creator reads aloud, once, line by line, each in its mood: the
 * first says whose voice it is. The clone copies how the sample is spoken as
 * well as the voice, so a flat reading gives flat voice-overs; acting out
 * these moods gives the [excited], [sad] and [angry] lines of a script range
 * to draw on. About 20–25 s acted, under SAMPLE_MAX_S.
 */
export const VOICE_LINES: { mood: string; cue: string; text: string }[] = [
    { mood: 'Calm', cue: 'like you’re talking to a friend', text: 'This is my own voice, and I’m recording it so Poker Creator can make my voice-overs.' },
    { mood: 'Hyped', cue: 'big energy, almost shouting', text: 'Let’s go! Runner-runner, and I just won the whole tournament!' },
    { mood: 'Gutted', cue: 'slow, deflated', text: 'Ugh. One outer on the river. Six hours, gone.' },
    { mood: 'Annoyed', cue: 'fed up', text: 'Seriously? He called with seven deuce? Every single time.' },
    { mood: 'Calm', cue: 'back to normal', text: 'Anyway, here’s how it went.' },
];
export const VOICE_PASSAGE = VOICE_LINES.map((l) => l.text).join(' ');

/** The moods a script can ask for, as tags before a sentence (Voxtral acts them; they aren't spoken or shown). */
export const MOOD_TAGS = ['excited', 'happy', 'sad', 'angry'] as const;
const TAG = /\[(?:excited|happy|sad|angry)\]\s*/gi;
export const SAMPLE_MIN_S = 6;
export const SAMPLE_MAX_S = 30;
export const MAX_SCRIPT = 900;
/** How fast a voice-over speaks, for "about 12 s". */
export const WORDS_PER_SECOND = 2.6;

export const getVoice = () => callBackend<{ voice: VoiceStatus | null; consent: string }>('voice', {});
export const deleteVoice = () => callBackend<{ voice: null }>('voice', { delete: true });
export const keepVoice = (sample: string) => callBackend<{ voice: VoiceStatus }>('voice', { sample, consent: true });
export const makeVoiceOver = (script: string) => callBackend<VoiceOver>('voice/speak', { script });
export const captionsFor = (url: string) => callBackend<{ words: Word[]; length: number }>('voice/captions', { url });
export const writeVoiceScript = (story: string, seconds: number, idea?: string) =>
    callBackend<{ script: string }>('voice/script', { story, seconds: Math.round(seconds), lang: 'en', ...(idea ? { idea } : {}) });

/** About how long a script takes to say, seconds. */
export const spokenSeconds = (script: string) => Math.round((script.replace(TAG, '').trim().split(/\s+/).filter(Boolean).length / WORDS_PER_SECOND) * 10) / 10;

// ── The recording ─────────────────────────────────────────────────────

const RATE = 24000;
const SILENCE = 0.02;

/** A recording as the voice's sample: a base64 16-bit mono 24 kHz WAV, and how long it is. Throws with words to show. */
export async function sampleFrom(blob: Blob): Promise<{ base64: string; seconds: number }> {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) throw new Error('This browser can’t prepare the recording. Try Chrome, Safari or Firefox.');
    const ac = new Ctx();
    let decoded: AudioBuffer;
    try { decoded = await ac.decodeAudioData(await blob.arrayBuffer()); }
    catch { throw new Error('The recording couldn’t be read. Record it again.'); }
    finally { void ac.close(); }

    // Mixed to mono and resampled in one offline pass.
    const frames = Math.max(1, Math.ceil(decoded.duration * RATE));
    const off = new OfflineAudioContext(1, frames, RATE);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);

    // The silence before the first word and after the last goes.
    let a = 0, b = pcm.length;
    while (a < b && Math.abs(pcm[a]) < SILENCE) a++;
    while (b > a && Math.abs(pcm[b - 1]) < SILENCE) b--;
    a = Math.max(0, a - RATE * 0.15);
    b = Math.min(pcm.length, b + RATE * 0.25, a + RATE * SAMPLE_MAX_S);
    const seconds = (b - a) / RATE;
    if (seconds < SAMPLE_MIN_S) throw new Error(`That was ${seconds.toFixed(0)} seconds. Read the whole passage, at least ${SAMPLE_MIN_S} seconds.`);

    // Levelled so a quiet microphone still gives the voice something to go on.
    let peak = 0;
    for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(pcm[i]));
    const gain = peak > 0 ? Math.min(4, 0.89 / peak) : 1;
    return { base64: wavBase64(pcm.subarray(a, b), gain), seconds: Math.round(seconds * 10) / 10 };
}

function wavBase64(pcm: Float32Array, gain: number): string {
    const data = pcm.length * 2;
    const buf = new ArrayBuffer(44 + data);
    const v = new DataView(buf);
    const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + data, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, data, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i] * gain)) * 32767), true);
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

// ── The hand, for the script ──────────────────────────────────────────

/** The reel's hand in a few plain lines, for writing its voice-over: a replay's hand and coach notes, or what the read saw. */
export function storyOf(doc: ReelDoc, read: ReadResult | null): string {
    const lines: string[] = [];
    const hook = doc.layers.find((l) => l.id === doc.hookId)?.text;
    if (hook) lines.push(`The video's opening line: "${hook}"`);
    const r = doc.replay;
    if (r) {
        lines.push(`${r.hand.title}. As the player told it: ${r.told.text}`);
        for (const st of describeHand(r.hand)) {
            lines.push(`${st.street}${st.board.length ? ` [${st.board.filter(Boolean).join(' ')}]` : ''}: ${st.lines.join('; ') || 'no betting'}`);
        }
        const notes = r.coach?.streets.filter((s) => s.on && s.verdict !== 'none') ?? [];
        if (notes.length) lines.push(`Coach: ${notes.map((s) => `${s.street} ${s.label}: ${s.note}`).join(' ')} Lesson: ${r.coach!.lesson}`);
    } else if (read) {
        for (const s of seats(read, doc.players)) {
            const cards = s.cards.filter(Boolean).join(' ');
            if (cards) lines.push(`${s.label}: ${cards}`);
        }
        const board = read.board.filter(Boolean).join(' ');
        if (board) lines.push(`Board: ${board}`);
        const e = read.equity;
        if (e) {
            const who = e.winner === 'split' ? 'The pot is split' : `${e.winner === 'near' ? seats(read, doc.players)[0].label : e.winner === 'far' ? seats(read, doc.players)[1].label : 'Another player'} wins`;
            lines.push(`${who}${e.nearHand && e.farHand ? ` (${e.nearHand} against ${e.farHand})` : ''}.`);
        }
    }
    const stamp = doc.layers.find((l) => l.kind === 'stamp')?.text;
    if (stamp) lines.push(`Result: ${stamp}`);
    return lines.join('\n');
}
