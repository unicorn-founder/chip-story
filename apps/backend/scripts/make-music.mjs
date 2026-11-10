#!/usr/bin/env node
// scripts/make-music.mjs
//
// The end card's built-in music beds (apps/mobile/assets/music/): short
// instrumental loops an end card plays under the creator's card (2–6 s, so ten
// seconds is plenty). Made like the sound effects (scripts/make-sfx.mjs):
// ElevenLabs draws three takes of each from a description, each is levelled and
// faded out, and a model that can hear keeps the one that matches, is clean and
// doesn't sound cheap; two more takes if it likes none.
//
//   node scripts/make-music.mjs               every bed
//   node scripts/make-music.mjs neon-nights   just these
//   node scripts/make-music.mjs --out dir     candidates and report somewhere else
//
// About $0.001 per second drawn. Needs ffmpeg on PATH and AI_GATEWAY_API_KEY in .env.local.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateText, Output } from 'ai';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const ASSETS = path.join(root, '..', 'mobile', 'assets', 'music');

// .env.local, the way dotenv reads it: a quote pair is stripped only when the value opens and closes with one.
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = /^(['"]).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
}

const SFX_MODEL = 'elevenlabs/sound-effects-v2';
const JUDGE_MODEL = process.env.SFX_JUDGE_MODEL ?? 'google/gemini-3.8-flash';
/** Music sits under the card: a little quieter than the effects. */
const TARGET_RMS = -22;
const PEAK = -1;

const MUSIC = 'Instrumental music only, no vocals, no voices, steady from the first beat.';
const SOUNDS = [
    { id: 'neon-nights', seconds: 10, text: `Upbeat 80s synthwave track, driving bassline, bright arpeggiated synths, punchy drums, about 118 bpm. ${MUSIC}` },
    { id: 'high-roller', seconds: 10, text: `Confident modern trap beat, deep 808 bass, crisp rolling hi-hats, flashy and swaggering. ${MUSIC}` },
    { id: 'felt-smoke', seconds: 10, text: `Smooth lo-fi hip hop groove, warm electric piano chords, soft vinyl crackle, relaxed late-night casino lounge mood. ${MUSIC}` },
    { id: 'jackpot', seconds: 10, text: `Bright celebratory funk with brass stabs and a tight groove, joyful like a big casino win. ${MUSIC}` },
    { id: 'big-stage', seconds: 10, text: `Epic cinematic build, taiko drums and rising strings, tense and dramatic, swelling to a big finish. ${MUSIC}` },
];

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const work = outIdx >= 0 ? args[outIdx + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'music-'));
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const todo = only.length ? SOUNDS.filter((s) => only.includes(s.id)) : SOUNDS;
fs.mkdirSync(work, { recursive: true });

const KEY = process.env.AI_GATEWAY_API_KEY;
let spent = 0;

async function draw(s, take) {
    let j;
    // ElevenLabs answers "temporarily unavailable" when too many takes are drawn at
    // once, and now and then sends back silence: wait and draw again.
    for (let attempt = 1; ; attempt++) {
        const res = await fetch('https://ai-gateway.vercel.sh/v4/ai/speech-model', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json',
                'ai-speech-model-specification-version': '4', 'ai-gateway-protocol-version': '0.0.1', 'ai-model-id': SFX_MODEL,
            },
            body: JSON.stringify({ text: s.text, outputFormat: 'mp3', providerOptions: { elevenlabs: { durationSeconds: s.seconds, promptInfluence: 0.6 } } }),
        });
        j = await res.json();
        if (j.audio) {
            spent += Number(j.providerMetadata?.gateway?.cost ?? 0);
            const raw = path.join(work, `${s.id}-${take}.raw.mp3`);
            fs.writeFileSync(raw, Buffer.from(j.audio, 'base64'));
            const levelled = level(raw, path.join(work, `${s.id}-${take}.m4a`));
            if (levelled) return levelled;
        }
        if (attempt === 4) throw new Error(`${s.id}: ${j.audio ? 'silent every time' : JSON.stringify(j).slice(0, 200)}`);
        await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
}

const ff = (a) => execFileSync('ffmpeg', ['-hide_banner', '-nostats', '-loglevel', 'error', ...a]);

/** Mean and peak level in dB; volumedetect prints them on stderr. */
function measure(file) {
    const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    return { mean: Number(/mean_volume: (-?[\d.]+)/.exec(log)?.[1] ?? -30), max: Number(/max_volume: (-?[\d.]+)/.exec(log)?.[1] ?? -1) };
}

/**
 * Silence trimmed from both ends, a 25 ms fade out, levelled to TARGET_RMS
 * without peaking past PEAK; m4a like the rest of the app's sounds. Null for a
 * take that is silence all through.
 */
function level(src, out) {
    const trimmed = out.replace(/\.m4a$/, '.trim.wav');
    ff(['-y', '-i', src, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse', '-ar', '44100', '-ac', '2', trimmed]);
    const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', trimmed], { encoding: 'utf8' }));
    if (!(dur > 0.05)) { fs.rmSync(trimmed, { force: true }); return null; }
    const { mean, max } = measure(trimmed);
    const gain = Math.min(TARGET_RMS - mean, PEAK - max);
    const fade = Math.min(1.5, dur / 4);
    ff(['-y', '-i', trimmed, '-af', `volume=${gain.toFixed(2)}dB,afade=t=out:st=${Math.max(0, dur - fade).toFixed(3)}:d=${fade.toFixed(3)}`, '-c:a', 'aac', '-b:a', '128k', out]);
    fs.rmSync(trimmed);
    return { file: out, seconds: Math.round(dur * 100) / 100, gain: Math.round(gain * 10) / 10 };
}

const verdict = z.object({
    takes: z.array(z.object({
        take: z.number().int(),
        matches: z.boolean().describe('It sounds like what the description asks for, and is music, not sound effects.'),
        clean: z.boolean().describe('No noise, hiss, clipping, distortion or long silent tail.'),
        cheap: z.boolean().describe('It sounds cheap, generic, tinny or obviously AI-made.'),
        note: z.string().describe('A few words on how it sounds.'),
    })),
    best: z.number().int().nullable().describe('The take to keep, or null when none is good enough to use in a reel.'),
});

/** The listening pass: the model hears each take and picks one, or none. */
async function judge(s, takes) {
    const res = await generateText({
        model: JUDGE_MODEL,
        output: Output.object({ schema: verdict }),
        messages: [{
            role: 'user',
            content: [
                { type: 'text', text: `You are a music supervisor choosing a short music bed for the end card of poker videos on TikTok and Instagram.\n\nThe sound should be: "${s.text}"\n\nListen to each take below. Judge whether it matches, whether it is clean, and whether it feels cheap, generic or AI-made. Then pick the single best take, or none if none is good enough.` },
                ...takes.flatMap((t, i) => [
                    { type: 'text', text: `Take ${i + 1} (${t.seconds} s):` },
                    { type: 'file', data: fs.readFileSync(t.file), mediaType: 'audio/mp4' },
                ]),
            ],
        }],
    });
    spent += Number(res.providerMetadata?.gateway?.cost ?? 0);
    return res.output;
}

/** Runs `fn` over `items`, `n` at a time. */
async function pool(items, n, fn) {
    const queue = [...items];
    await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}

const report = [];
const failed = [];
await pool(todo, 3, (s) => makeOne(s).catch((e) => { failed.push(s.id); console.log(`${s.id.padEnd(13)} FAILED ${e.message.slice(0, 160)}`); }));

async function makeOne(s) {
    let takes = await Promise.all([1, 2, 3].map((n) => draw(s, n)));
    let v = await judge(s, takes);
    if (v.best === null) {
        takes = [...takes, ...(await Promise.all([4, 5].map((n) => draw(s, n))))];
        v = await judge(s, takes);
    }
    // Still none: the cleanest match, never nothing.
    const pick = v.best ?? (v.takes.find((t) => t.matches && t.clean && !t.cheap) ?? v.takes.find((t) => t.matches) ?? v.takes[0]).take;
    const chosen = takes[Math.max(0, Math.min(takes.length - 1, pick - 1))];
    fs.copyFileSync(chosen.file, path.join(ASSETS, `${s.id}.m4a`));
    report.push({ id: s.id, take: pick, seconds: chosen.seconds, judged: v.best !== null, takes: v.takes });
    const t = v.takes.find((x) => x.take === pick);
    console.log(`${s.id.padEnd(13)} take ${pick}/${takes.length}  ${chosen.seconds}s  ${v.best === null ? '(fallback) ' : ''}${t?.note ?? ''}`);
}

report.sort((a, b) => SOUNDS.findIndex((s) => s.id === a.id) - SOUNDS.findIndex((s) => s.id === b.id));
fs.writeFileSync(path.join(work, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\n${todo.length - failed.length} sounds → ${ASSETS}${failed.length ? `\nfailed, run again with: ${failed.join(' ')}` : ''}\ntakes and report: ${work}\n$${spent.toFixed(3)}`);
if (failed.length) process.exitCode = 1;
