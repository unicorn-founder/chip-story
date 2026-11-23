// app/lib/voice.ts
//
// Voice-overs in the creator's own voice, with subtitles. Three steps, all
// through the Vercel AI Gateway (no account of our own with any voice company):
//
//   - The voice: the creator records about fifteen seconds in the studio (a
//     passage that says it's their own voice), and it is kept here, privately,
//     in the `voice-samples` bucket at `{user_id}/sample.wav`, with what they
//     agreed to beside it (`consent.json`). Nothing is trained or stored at a
//     voice provider: Mistral's Voxtral TTS clones the voice from that sample
//     on every request ("refAudio", one-off cloning) and keeps nothing (zero
//     data retention, no training). Deleting the voice deletes both files.
//   - The voice-over: Voxtral speaks the script in that voice. Expressiveness
//     must be set: left out, the clone ignores the sample's voice (a woman's
//     sample came back as a man's in testing). It's 3: on a real voice,
//     recorded in the studio, 2 came out flat and robotic to the person whose
//     voice it was, and 3 didn't. (On clean synthetic test voices a listening
//     model scored 2 closer, 9–10/10 against 6–7 at 3, and called 3
//     theatrical; a real person's ear on their own voice wins.) Mood comes
//     from the sample, which the studio has read in five moods (the clone
//     copies how it's spoken as well as the voice), and from tags in the
//     script — [excited], [happy], [sad], [angry] before a sentence — which
//     Voxtral acts and doesn't say.
//   - The subtitles: ElevenLabs Scribe hears the voice-over back and times
//     every word, so the captions follow what was actually said (a number
//     reads as digits, "66"). The same works for a voice-over the creator
//     recorded themselves.
//
// The script can be written from the hand (writeScript): short, first person,
// as the creator would say it, sized to the reel.
//
// The voice-over goes to chip-photos at `voice/{user_id}/…` with an unlisted
// public link, like the creator's other sounds, so the editor and the MP4
// export can play it. account_storage_paths (supabase/app/migrations
// 20261123120000_voice.sql) takes both folders with the account.

import { generateText, Output } from 'ai';
import { z } from 'zod';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { HAND_CHAT_MODEL } from '@/app/lib/hand-chat';

const GATEWAY = 'https://ai-gateway.vercel.sh/v4/ai';
const VOICE_MODEL = process.env.VOICE_MODEL ?? 'mistral/voxtral-mini-tts-3';
const CAPTION_MODEL = process.env.CAPTION_MODEL ?? 'elevenlabs/scribe-v2';
/** 1–5: higher trades likeness for delivery (2 sounded robotic on a real voice). Unset, the clone drifts from the sample's voice entirely. */
const EXPRESSIVENESS = Number(process.env.VOICE_EXPRESSIVENESS ?? 3);
const SAMPLES = 'voice-samples';
const MEDIA = 'chip-photos';
/** What the voice was given: the per-character price when the gateway reports no cost. */
const PER_CHAR = 0.000016;
const PER_SECOND_HEARD = 0.000061;

export const MAX_SCRIPT = 900;
/** The sample: at least this long to clone from, at most this long kept (a 24 kHz mono WAV). */
export const SAMPLE_MIN_S = 6;
export const SAMPLE_MAX_S = 30;
/** What the creator agreed to, kept with the sample. Change the version when the words change. */
export const CONSENT_VERSION = '2026-11-23';
export const CONSENT_TEXT = 'This is my own voice. Poker Creator may keep this recording to make voice-overs in my voice for my reels, until I delete it.';

/** A word as heard, seconds into the voice-over. */
export interface Word { text: string; from: number; to: number }

export class VoiceError extends Error {
    constructor(message: string, public status = 502) { super(message); }
}

// ── The sample ────────────────────────────────────────────────────────

let bucketReady: Promise<void> | null = null;

/** The private bucket, made the first time it's needed (the migration makes it too). Only the service role reaches it. */
function ensureBucket(): Promise<void> {
    bucketReady ??= (async () => {
        const storage = getSupabaseAdmin().storage;
        const { data } = await storage.getBucket(SAMPLES);
        if (data) return;
        const { error } = await storage.createBucket(SAMPLES, { public: false, fileSizeLimit: 4 * 1024 * 1024, allowedMimeTypes: ['audio/wav', 'application/json'] });
        if (error && !/already exists/i.test(error.message)) { bucketReady = null; throw new VoiceError(`Couldn’t set up voice storage: ${error.message}`); }
    })();
    return bucketReady;
}

/** A 16-bit PCM WAV's length in seconds, or null when it isn't one. */
export function wavSeconds(wav: Buffer): number | null {
    if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null;
    // Walk the chunks for fmt and data: browsers write them in order, but don't rely on it.
    let at = 12, rate = 0, channels = 0, bits = 0, data = 0;
    while (at + 8 <= wav.length) {
        const id = wav.toString('ascii', at, at + 4);
        const size = wav.readUInt32LE(at + 4);
        if (id === 'fmt ') { channels = wav.readUInt16LE(at + 10); rate = wav.readUInt32LE(at + 12); bits = wav.readUInt16LE(at + 22); }
        if (id === 'data') { data = Math.min(size, wav.length - at - 8); break; }
        at += 8 + size + (size % 2);
    }
    if (!rate || !channels || bits !== 16 || !data) return null;
    return data / (rate * channels * 2);
}

export interface VoiceStatus { at: string; seconds: number }

/** Whether the creator has a voice, and when it was made. */
export async function voiceStatus(userId: string): Promise<VoiceStatus | null> {
    await ensureBucket();
    const { data } = await getSupabaseAdmin().storage.from(SAMPLES).download(`${userId}/consent.json`);
    if (!data) return null;
    try {
        const c = JSON.parse(await data.text()) as { at?: string; seconds?: number };
        return c.at ? { at: c.at, seconds: c.seconds ?? 0 } : null;
    } catch { return null; }
}

/** Keeps the creator's sample (a WAV they recorded) with what they agreed to. */
export async function saveVoice(userId: string, wav: Buffer, client: string): Promise<VoiceStatus> {
    const seconds = wavSeconds(wav);
    if (seconds === null) throw new VoiceError('That recording isn’t a WAV the voice can use. Record it again.', 400);
    if (seconds < SAMPLE_MIN_S) throw new VoiceError(`Record at least ${SAMPLE_MIN_S} seconds: read the whole passage.`, 400);
    if (seconds > SAMPLE_MAX_S + 1) throw new VoiceError(`Keep it under ${SAMPLE_MAX_S} seconds.`, 400);
    await ensureBucket();
    const storage = getSupabaseAdmin().storage.from(SAMPLES);
    const status = { at: new Date().toISOString(), seconds: Math.round(seconds * 10) / 10 };
    const consent = { ...status, version: CONSENT_VERSION, text: CONSENT_TEXT, client };
    const up = await storage.upload(`${userId}/sample.wav`, wav, { contentType: 'audio/wav', upsert: true });
    if (up.error) throw new VoiceError(`Couldn’t keep your voice: ${up.error.message}`);
    const ok = await storage.upload(`${userId}/consent.json`, Buffer.from(JSON.stringify(consent)), { contentType: 'application/json', upsert: true });
    if (ok.error) throw new VoiceError(`Couldn’t keep your voice: ${ok.error.message}`);
    return status;
}

/** Deletes the creator's sample and consent. Voice-overs already on reels stay. */
export async function deleteVoice(userId: string): Promise<void> {
    await ensureBucket();
    const { error } = await getSupabaseAdmin().storage.from(SAMPLES).remove([`${userId}/sample.wav`, `${userId}/consent.json`]);
    if (error) throw new VoiceError(`Couldn’t delete your voice: ${error.message}`);
}

async function loadSample(userId: string): Promise<Buffer | null> {
    await ensureBucket();
    const { data } = await getSupabaseAdmin().storage.from(SAMPLES).download(`${userId}/sample.wav`);
    return data ? Buffer.from(await data.arrayBuffer()) : null;
}

// ── Speaking and hearing ──────────────────────────────────────────────

async function gateway(kind: 'speech-model' | 'transcription-model', model: string, body: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
    const res = await fetch(`${GATEWAY}/${kind}`, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
            Authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY}`, 'Content-Type': 'application/json',
            [`ai-${kind}-specification-version`]: '4', 'ai-gateway-protocol-version': '0.0.1', 'ai-model-id': model,
        },
        body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
        const message = (json.error as { message?: string } | undefined)?.message ?? `HTTP ${res.status}`;
        console.error(`[voice] ${model} failed:`, message);
        // The gateway's credit running out looks like any other failure to the user, but not in the logs.
        if (res.status === 402) console.error('[voice] DEGRADED: the AI Gateway is out of credit');
        throw new VoiceError(kind === 'speech-model' ? 'The voice-over couldn’t be made. Try once more.' : 'The subtitles couldn’t be made. Try once more.');
    }
    return json;
}

/** The script spoken in the voice of `sample` (a WAV): an MP3 and what it cost. */
export async function speak(script: string, sample: Buffer): Promise<{ mp3: Buffer; cost: number }> {
    const j = await gateway('speech-model', VOICE_MODEL, {
        text: script, outputFormat: 'mp3',
        providerOptions: { mistral: { refAudio: sample.toString('base64'), expressiveness: EXPRESSIVENESS } },
    }, 90_000);
    if (typeof j.audio !== 'string' || !j.audio) throw new VoiceError('The voice-over came back empty. Try once more.');
    const cost = gatewayCost(j.providerMetadata);
    return { mp3: Buffer.from(j.audio, 'base64'), cost: cost || script.length * PER_CHAR };
}

/** Every word in `audio` with its times, and the voice-over's length. */
export async function hear(audio: Buffer, mediaType: string): Promise<{ words: Word[]; seconds: number; cost: number }> {
    const j = await gateway('transcription-model', CAPTION_MODEL, {
        audio: audio.toString('base64'), mediaType,
        providerOptions: { elevenlabs: { timestampsGranularity: 'word', tagAudioEvents: false } },
    }, 90_000);
    // Scribe answers word by word, with the spaces between as segments of their own.
    const raw = (Array.isArray(j.words) ? j.words : Array.isArray(j.segments) ? j.segments : []) as { text?: string; word?: string; startSecond?: number; endSecond?: number }[];
    const words: Word[] = [];
    for (const s of raw) {
        const text = (s.text ?? s.word ?? '').trim();
        if (!text || typeof s.startSecond !== 'number' || typeof s.endSecond !== 'number') continue;
        // Audio events ("(laughs)") aren't words to show.
        if (/^[([].*[)\]]$/.test(text)) continue;
        words.push({ text, from: round2(s.startSecond), to: round2(Math.max(s.endSecond, s.startSecond + 0.05)) });
    }
    const seconds = typeof j.durationInSeconds === 'number' ? j.durationInSeconds : words.at(-1)?.to ?? 0;
    const cost = gatewayCost(j.providerMetadata);
    return { words, seconds: round2(seconds), cost: cost || seconds * PER_SECOND_HEARD };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** What was said in `audio`, as text: a hand told aloud ("Hold to talk" on the phone's Tell a hand). */
export async function transcribe(audio: Buffer, mediaType: string): Promise<{ text: string; cost: number }> {
    const j = await gateway('transcription-model', CAPTION_MODEL, {
        audio: audio.toString('base64'), mediaType,
        providerOptions: { elevenlabs: { tagAudioEvents: false } },
    }, 60_000);
    const text = (typeof j.text === 'string' ? j.text : '').replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const seconds = typeof j.durationInSeconds === 'number' ? j.durationInSeconds : 0;
    return { text, cost: gatewayCost(j.providerMetadata) || seconds * PER_SECOND_HEARD };
}

/** The script in the creator's voice, stored, with its words timed: everything the reel needs. */
export async function voiceOver(userId: string | null, script: string, sample?: Buffer): Promise<{ url: string; length: number; words: Word[]; cost: number }> {
    const voice = sample ?? (userId ? await loadSample(userId) : null);
    if (!voice) throw new VoiceError('Record your voice first.', 409);
    const spoken = await speak(script, voice);
    const heard = await hear(spoken.mp3, 'audio/mpeg');
    const url = userId ? await storeMedia(userId, spoken.mp3) : `data:audio/mpeg;base64,${spoken.mp3.toString('base64')}`;
    return { url, length: heard.seconds, words: heard.words, cost: spoken.cost + heard.cost };
}

async function storeMedia(userId: string, mp3: Buffer): Promise<string> {
    const path = `voice/${userId}/voiceover-${Date.now().toString(36)}.mp3`;
    const storage = getSupabaseAdmin().storage.from(MEDIA);
    const { error } = await storage.upload(path, mp3, { contentType: 'audio/mpeg', cacheControl: '31536000', upsert: false });
    if (error) throw new VoiceError(`Couldn’t keep the voice-over: ${error.message}`);
    return storage.getPublicUrl(path).data.publicUrl;
}

/** A sound of the creator's own, by its public URL: only our storage, at most 25 MB. */
export async function fetchOurAudio(url: string): Promise<{ audio: Buffer; mediaType: string }> {
    const base = process.env.SUPABASE_URL?.replace(/\/+$/, '');
    if (!base || !url.startsWith(`${base}/storage/v1/object/public/${MEDIA}/`)) throw new VoiceError('Subtitles work on voice-overs made or recorded in the studio.', 400);
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new VoiceError('That voice-over can’t be found any more.', 404);
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length > 25 * 1024 * 1024) throw new VoiceError('That voice-over is too long for subtitles.', 400);
    const mediaType = res.headers.get('content-type')?.split(';')[0] || 'audio/mpeg';
    return { audio, mediaType };
}

// ── The script ────────────────────────────────────────────────────────

const LANG_NAME: Record<string, string> = { en: 'English', de: 'German', es: 'Spanish', it: 'Italian', fr: 'French', pt: 'Portuguese' };

const SCRIPT_RULES = `
You write the voice-over for a short vertical poker video, spoken by the player
who played the hand, in their own voice. First person, the way a player talks
to their followers: plain, punchy, a little personal. Tell the hand in order,
land the key moment, and end on a line that makes people comment or follow.
Spell numbers the way they're said ("sixty-six", "fifteen big blinds") so they
are read aloud well. Mark how it's said: put one of [excited], [happy], [sad]
or [angry] before a sentence where the feeling turns (the flop that hits, the
river that kills it), two to four in the whole script; the voice acts the tag
and never says it. No other tags, emojis, hashtags, stage directions or
quotation marks.
Never invent cards, sizes or results the hand below doesn't give.
`.trim();

/** A script for the hand, about `seconds` long when spoken (about 2.6 words a second). */
export async function writeScript(story: string, seconds: number, lang: string, idea?: string): Promise<{ script: string; cost: number }> {
    const words = Math.max(12, Math.round(Math.min(60, Math.max(5, seconds)) * 2.6));
    const res = await generateText({
        abortSignal: AbortSignal.timeout(45_000),
        model: HAND_CHAT_MODEL,
        system: `${SCRIPT_RULES}\n\nWrite it in ${LANG_NAME[lang] ?? 'English'}, about ${words} words.`,
        messages: [{ role: 'user', content: `The hand:\n${story.slice(0, 4000)}${idea ? `\n\nWhat the player wants: ${idea.slice(0, 300)}` : ''}` }],
        output: Output.object({ schema: z.object({ script: z.string().describe(`The voice-over, about ${words} words.`) }) }),
    });
    return { script: res.output.script.trim().slice(0, MAX_SCRIPT), cost: gatewayCost(res.providerMetadata) };
}
