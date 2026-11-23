// lib/hand/voice.ts
//
// Voice-overs in the creator's own voice, with subtitles, on the phone — the
// web studio's lib/reel/voice.ts; the backend's app/lib/voice.ts does the work.
// Once, the creator reads five short lines aloud, each in its mood (the first
// says it's their own voice), and keeps that recording as their voice. After
// that a script — written from the hand ("Write it for me", one Ask) or typed,
// with mood tags the voice acts and never says — is spoken in their voice (one
// drawing) and comes back as an MP3 with every word timed, which the editor
// puts on the reel as a voice layer drawn with subtitles (lib/hand/captions.ts).
// A voice-over they recorded themselves can be heard for its words too.
//
// The recording becomes what the voice is cloned from here: ffmpeg turns it
// into raw 24 kHz mono samples, and lib/hand/wav.ts trims, caps and levels
// them into a WAV exactly as the web does. The recorder runs in the plain
// audio session mode, never voice chat: call processing smooths a voice in
// ways a clone copies.
//
// Errors are in the app's language; the server's own words are English only.

import * as FileSystem from 'expo-file-system/legacy';
import { AudioQuality, IOSOutputFormat, type RecordingOptions } from 'expo-audio';
import { FFmpegKit, ReturnCode } from 'ffmpeg-kit-react-native';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { toRemote } from '@/lib/sync/media';
import { formatChips, type ActionType, type Street } from '@/lib/hand/hand';
import { buildStates, madeHand } from '@/lib/hand/timeline';
import { layersOf, type HandDraft } from '@/lib/hand/store';
import { SAMPLE_MIN_S, fromBase64, samplesOf, toBase64, trimSample, wavBytes } from '@/lib/hand/wav';
import { toPath } from '@/lib/hand/video';
import type { CaptionWord } from '@/lib/hand/captions';
import { lang, t } from '@/lib/i18n';

export interface VoiceStatus { at: string; seconds: number }
export interface VoiceOver { url: string; length: number; words: CaptionWord[] }

/**
 * The lines read aloud once, in order, each in its mood; their words are in
 * the app's language (t.hand.ownVoice.lines). The clone copies how the sample
 * is spoken as well as the voice, so a flat reading gives flat voice-overs;
 * acting these out gives a script's [excited], [sad] and [angry] range to draw
 * on. About 20–25 s acted, under the 30 s kept.
 */
export const VOICE_TONES = ['calm', 'hyped', 'gutted', 'annoyed', 'calm'] as const;
export type VoiceTone = (typeof VOICE_TONES)[number];

/** The moods a script can ask for, as tags before a sentence: Voxtral acts them; they aren't spoken or shown. Never translated. */
export const MOOD_TAGS = ['excited', 'happy', 'sad', 'angry'] as const;
const TAG = /\[(?:excited|happy|sad|angry)\]\s*/gi;
/** The backend's longest script (app/lib/voice.ts MAX_SCRIPT). */
export const MAX_SCRIPT = 900;
/** How fast a voice-over speaks, for "about 12 s". */
export const WORDS_PER_SECOND = 2.6;
/** A take stops by itself after this long; only 30 s of it are kept. */
export const MAX_TAKE_S = 45;

/** About how long a script takes to say, seconds; tags aren't said. */
export const spokenSeconds = (script: string) =>
    Math.round((script.replace(TAG, '').trim().split(/\s+/).filter(Boolean).length / WORDS_PER_SECOND) * 10) / 10;

// ── The API ───────────────────────────────────────────────────────────

/** What a voice call throws: words to show, and whether going Pro would lift it (a Free plan's limit). */
export class VoiceCallError extends Error {
    constructor(message: string, public upgrade = false) { super(message); }
}

type Use = 'drawing' | 'ask' | null;

async function call<T>(path: string, body: unknown, fallback: string, use: Use = null): Promise<T> {
    const { data: { session } } = await supabase.auth.getSession();
    let res: Response;
    try {
        res = await fetch(`${API_BASE_URL}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
            body: JSON.stringify(body),
        });
    } catch {
        throw new VoiceCallError(t.hand.ownVoice.offline);
    }
    const L = t.hand.ownVoice;
    if (res.status === 401) throw new VoiceCallError(L.signIn);
    const json = await res.json().catch(() => null) as (Record<string, unknown> & { limit?: unknown; plan?: unknown; upgrade?: unknown }) | null;
    if (res.status === 429 && use) {
        // The plan's drawings or Ask messages are used (backend app/lib/usage.ts); said here from its numbers.
        const limit = typeof json?.limit === 'number' ? json.limit : 0;
        const free = json?.upgrade === true || json?.plan === 'free';
        const text = use === 'drawing' ? (free ? L.freeDrawingsUsed(limit) : L.drawingsUsed(limit)) : (free ? L.freeAsksUsed(limit) : L.asksUsed(limit));
        throw new VoiceCallError(text, free);
    }
    if (res.status === 409 && path === '/api/voice/speak') throw new VoiceCallError(L.noVoice);
    if (res.status === 422 && path === '/api/voice/captions') throw new VoiceCallError(L.noWords);
    if (!res.ok || !json) throw new VoiceCallError(fallback);
    return json as T;
}

/** Whether the creator has a voice yet. */
export const getVoice = () => call<{ voice: VoiceStatus | null }>('/api/voice', {}, t.hand.ownVoice.checkFailed);
/** Keeps a recording (a base64 WAV from sampleFrom) as their voice; they ticked "This is my own voice". */
export const keepVoice = (sample: string) => call<{ voice: VoiceStatus }>('/api/voice', { sample, consent: true }, t.hand.ownVoice.keepFailed);
export const deleteVoice = () => call<{ voice: null }>('/api/voice', { delete: true }, t.hand.ownVoice.deleteFailed);
/** The script spoken in their voice: a public MP3 and its words. One drawing. */
export const makeVoiceOver = (script: string) => call<VoiceOver>('/api/voice/speak', { script }, t.hand.ownVoice.speakFailed, 'drawing');
/** A script for the hand, about `seconds` long, in the app's language. One Ask message. */
export const writeVoiceScript = (story: string, seconds: number) =>
    call<{ script: string }>('/api/voice/script', { story, seconds: Math.round(seconds), lang }, t.hand.ownVoice.writeFailed, 'ask');

/**
 * Every word of a sound on the reel, timed. The backend hears only files in our
 * Storage, so a file on the phone goes up first, as sync would put it there
 * (lib/sync/media toRemote: once, then remembered). One Ask message.
 */
export async function subtitlesFor(uri: string): Promise<CaptionWord[]> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user.id) throw new VoiceCallError(t.hand.ownVoice.signIn);
    let url: string;
    try { url = await toRemote(uri, 'reels', session.user.id); } catch { throw new VoiceCallError(t.hand.ownVoice.offline); }
    const { words } = await call<{ words: CaptionWord[] }>('/api/voice/captions', { url }, t.hand.ownVoice.subtitlesFailed, 'ask');
    return words;
}

// ── The recording ─────────────────────────────────────────────────────

/** The recorder's settings for the voice: one channel, AAC at a high rate, so little is lost before ffmpeg makes the WAV. */
export const SAMPLE_RECORDING: RecordingOptions = {
    extension: '.m4a',
    sampleRate: 48000,
    numberOfChannels: 1,
    bitRate: 192000,
    android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
    ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MAX, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
    web: { mimeType: 'audio/webm', bitsPerSecond: 192000 },
};

/**
 * A recording as the voice's sample: base64 of a 16-bit mono 24 kHz WAV, also
 * written to `out` (a file:// path) to play back, and how long it is. Throws
 * a VoiceCallError with words to show.
 */
export async function sampleFrom(recording: string, out: string): Promise<{ base64: string; seconds: number; uri: string }> {
    const raw = `${out}.pcm`;
    try {
        // Raw samples, at most a minute and a half of them: the trim keeps 30 s.
        const session = await FFmpegKit.executeWithArguments(['-y', '-i', toPath(recording), '-vn', '-ac', '1', '-ar', '24000', '-t', '90', '-f', 's16le', '-c:a', 'pcm_s16le', toPath(raw)]);
        if (!ReturnCode.isSuccess(await session.getReturnCode())) throw new Error('ffmpeg');
        const pcm = samplesOf(fromBase64(await FileSystem.readAsStringAsync(raw, { encoding: FileSystem.EncodingType.Base64 })));
        const kept = trimSample(pcm);
        if (kept.seconds < SAMPLE_MIN_S) throw new VoiceCallError(t.hand.ownVoice.tooShort(Math.round(kept.seconds), SAMPLE_MIN_S));
        const base64 = toBase64(wavBytes(kept.pcm));
        await FileSystem.writeAsStringAsync(out, base64, { encoding: FileSystem.EncodingType.Base64 });
        return { base64, seconds: Math.round(kept.seconds * 10) / 10, uri: out };
    } catch (e) {
        if (e instanceof VoiceCallError) throw e;
        throw new VoiceCallError(t.hand.ownVoice.unreadable);
    } finally {
        void FileSystem.deleteAsync(raw, { idempotent: true }).catch(() => {});
    }
}

// ── The hand, for the script ──────────────────────────────────────────

// The story is for the script writer, not shown: plain English, as the web tells it.
const STREET_NAME: Record<Street, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const DOES: Record<ActionType, string> = { post: 'posts', check: 'checks', bet: 'bets', call: 'calls', raise: 'raises to', allin: 'goes all-in', fold: 'folds' };
const I_DO: Record<ActionType, string> = { post: 'post', check: 'check', bet: 'bet', call: 'call', raise: 'raise to', allin: 'go all-in', fold: 'fold' };
const STAMP_TEXT: Record<string, string> = {
    win: 'WIN', eliminated: 'ELIMINATED', 'win-eliminated': 'WIN + ELIMINATED', doubled: 'DOUBLED UP', 'bad-beat': 'BAD BEAT', cooler: 'COOLER',
};
/** Where each street's cards are on the board. */
const DEALT: Record<Street, [number, number]> = { preflop: [0, 0], flop: [0, 3], turn: [3, 4], river: [4, 5] };

/** The reel's hand in a few plain lines, for writing its voice-over: who held what, the board, the betting, how it ended. */
export function storyOf(d: HandDraft): string {
    const lines: string[] = [];
    const hook = layersOf(d).find((l) => l.kind === 'text' && !l.bubble);
    if (hook?.kind === 'text' && hook.text.trim()) lines.push(`The video's opening line: "${hook.text.trim()}"`);
    if (d.event?.name) lines.push(`Filmed at ${d.event.name}${d.event.location ? `, ${d.event.location}` : ''}.`);
    lines.push(d.kind === 'allin' ? 'An all-in: the hands are face up and the board runs out.' : 'A hand played street by street, shown down at the end.');
    const { smallBlind: sb, bigBlind: bb, ante } = d.blinds;
    if (bb) lines.push(`Blinds ${sb ? `${formatChips(sb)}/` : ''}${formatChips(bb)}${ante ? `, ante ${formatChips(ante)}` : ''}.`);

    // Told in the first person, as the creator will say it.
    const who = (i: number) => (d.players[i]?.me ? 'I' : d.players[i]?.name || `Player ${i + 1}`);
    const does = (i: number, a: ActionType) => `${who(i)} ${d.players[i]?.me ? I_DO[a] : DOES[a]}`;
    d.players.forEach((p, i) => {
        const cards = p.unknown ? 'cards not shown' : p.cards.filter(Boolean).join(' ') || 'cards unknown';
        lines.push(`${p.me ? 'Me (the player telling it)' : who(i)}: ${cards}${p.stack ? `, ${formatChips(p.stack)} chips` : ''}`);
    });

    for (const street of ['preflop', 'flop', 'turn', 'river'] as Street[]) {
        const [a, b] = DEALT[street];
        const cards = d.board.slice(a, b).filter(Boolean).join(' ');
        if (street !== 'preflop' && !cards) continue;
        if (street === 'preflop' && d.clipStartsOnFlop && !d.actions.some((x) => x.street === 'preflop')) continue;
        const acts = d.actions.filter((x) => x.street === street && x.type !== 'post')
            .map((x) => `${does(x.seat, x.type)}${(x.type === 'bet' || x.type === 'raise') && x.to ? ` ${formatChips(x.to)}` : ''}`);
        if (street === 'preflop' && !acts.length) continue;
        lines.push(`${STREET_NAME[street]}${cards ? ` [${cards}]` : ''}: ${acts.join('; ') || 'no betting'}`);
    }

    // How it ended: the last moment's equities (100 is the winner once the board is out).
    const last = buildStates(d).at(-1);
    const rows = last?.rows.filter((r) => r.equity !== null && !r.folded) ?? [];
    if (last && last.boardShown === 5 && rows.length) {
        const best = Math.max(...rows.map((r) => r.equity ?? 0));
        const top = rows.filter((r) => r.equity === best);
        lines.push(top.length > 1 ? 'The pot is split.' : `${who(top[0].seat)} ${top[0].me ? 'win' : 'wins'} the pot.`);
    }
    const made = madeHand(d);
    if (made) lines.push(`My hand at the end: ${made}.`);
    const stamp = STAMP_TEXT[d.stamp];
    if (stamp) lines.push(`Result: ${stamp}`);
    return lines.join('\n');
}
