#!/usr/bin/env node
// scripts/make-sfx.mjs
//
// The hand reel's sound effects (apps/mobile/assets/sfx/), made the way a sound
// designer would pick them: ElevenLabs draws three takes of each sound from a
// short, specific description; each take is trimmed of silence, faded and
// levelled; then a model that can hear (Gemini, through the AI Gateway) listens
// to the three and keeps the one that matches the description, is clean, and
// doesn't sound cheap or generic. When it likes none of them, two more takes
// are drawn and judged once more.
//
//   node scripts/make-sfx.mjs                 every sound
//   node scripts/make-sfx.mjs card-flip boom  just these
//   node scripts/make-sfx.mjs --out dir       candidates and report somewhere else
//
// About $0.001 per second of sound drawn: a full run is well under a dollar.
// Writes m4a files over the bundled ones and prints why each take won. Needs
// ffmpeg on PATH and AI_GATEWAY_API_KEY in .env.local.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateText, Output } from 'ai';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const ASSETS = path.join(root, '..', 'mobile', 'assets', 'sfx');

// .env.local, the way dotenv reads it: a quote pair is stripped only when the value opens and closes with one.
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = /^(['"]).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
}

const SFX_MODEL = 'elevenlabs/sound-effects-v2';
const JUDGE_MODEL = process.env.SFX_JUDGE_MODEL ?? 'google/gemini-3.8-flash';
/** Average loudness every effect is levelled to (dB RMS over its sounding part), peaks kept under -1 dBFS. */
const TARGET_RMS = -20;
const PEAK = -1;

const DRY = 'No music, no voices, no reverb tail.';
/** id → what it is. `seconds` is what ElevenLabs is asked for; silence is trimmed after. */
const SOUNDS = [
    { id: 'pop', seconds: 0.5, text: `A single soft, round bubble pop, like a caption popping onto the screen. Short and clean. ${DRY}` },
    { id: 'pop-2', seconds: 0.5, text: `A quick bright UI pop with a tiny upward pitch, for text appearing. ${DRY}` },
    { id: 'pop-3', seconds: 0.5, text: `A short wooden tock pop, light and snappy, for a sticker appearing. ${DRY}` },
    { id: 'whoosh', seconds: 1, text: `A fast clean air whoosh passing by, for a quick transition. ${DRY}` },
    { id: 'whoosh-2', seconds: 1, text: `A short airy swish sweep from left to right, soft and modern. ${DRY}` },
    { id: 'whoosh-3', seconds: 1.2, text: `A deep cinematic whoosh rushing past, with a little low end. ${DRY}` },
    { id: 'card-flip', seconds: 0.6, text: `A single playing card flipped face up onto a felt poker table: a crisp paper snap. ${DRY}` },
    { id: 'card-flip-2', seconds: 0.6, text: `A dealer slapping one playing card down on a felt casino table, quick and close. ${DRY}` },
    { id: 'card-flip-3', seconds: 0.8, text: `Three playing cards spread face up on felt in one quick sweep, crisp card snaps. ${DRY}` },
    { id: 'chips', seconds: 1.4, text: `A big stack of clay poker chips pushed onto a felt table for an all-in, chips clattering. ${DRY}` },
    { id: 'riser', seconds: 2.6, text: `A tense rising swell, noise and synth sweeping upward and getting louder, stopping sharply at the peak. ${DRY}` },
    { id: 'heartbeat', seconds: 3, text: `A deep, close heartbeat, steady thump-thump, tense. ${DRY}` },
    { id: 'tick-tock', seconds: 3, text: `A clock ticking, dry and close, tense countdown. ${DRY}` },
    { id: 'suspense', seconds: 4, text: 'A quiet dark suspense drone with a low string swell, tense, slowly building. No voices.' },
    { id: 'drum-roll', seconds: 2.6, text: 'A snare drum roll building up and ending on one cymbal crash. No other instruments.' },
    { id: 'boom', seconds: 1.6, text: `A deep cinematic impact boom, punchy sub bass hit with a short tail. ${DRY}` },
    { id: 'impact-2', seconds: 1.4, text: `A punchy trailer hit: a hard thud with a short metallic ring. ${DRY}` },
    { id: 'impact-3', seconds: 1.6, text: `A heavy slam impact with a rumble, like a door slamming in a movie trailer. ${DRY}` },
    { id: 'bass-drop', seconds: 2, text: 'A heavy bass drop: a falling sub boom, trap style. No vocals.' },
    { id: 'ding', seconds: 1.2, text: `A bright single bell ding, clean notification chime. ${DRY}` },
    { id: 'win-jingle', seconds: 1.6, text: 'A short triumphant win sting: bright brass and synth, a game victory jingle. No vocals.' },
    { id: 'crowd-cheer', seconds: 2, text: 'A small crowd at a poker table cheering and clapping, a short excited burst, then it stops.' },
    { id: 'crowd-ooh', seconds: 1.6, text: 'A small crowd gasping "ooh" in shock at once, short, no words.' },
    { id: 'sad-trombone', seconds: 2.4, text: 'A sad trombone: wah wah wah wahhh, comedic fail. No other instruments.' },
    { id: 'fail', seconds: 1.4, text: 'A short descending synth game-over sting, deflating. No vocals.' },

    // Cards and chips
    { id: 'card-shuffle', seconds: 1.6, text: `A deck of playing cards riffle-shuffled by a dealer, crisp and close. ${DRY}` },
    { id: 'card-peel', seconds: 1.4, text: `A player slowly squeezing up the corner of a playing card on felt: a slow, tense paper peel. ${DRY}` },
    { id: 'chip-riffle', seconds: 1.4, text: `Clay poker chips riffled between the fingers of one hand, a quick clicking shuffle. ${DRY}` },
    { id: 'chip-splash', seconds: 1.2, text: `A handful of clay poker chips tossed into the pot, scattering and clattering on felt. ${DRY}` },
    { id: 'table-knock', seconds: 0.6, text: `Two quick knuckle knocks on a padded poker table, a player checking. ${DRY}` },
    // Transitions
    { id: 'zoom-whoosh', seconds: 1, text: `A fast whoosh rising in pitch, like the camera zooming in. ${DRY}` },
    { id: 'glitch', seconds: 0.8, text: `A short digital glitch: stuttering electronic noise and a quick data crackle. ${DRY}` },
    { id: 'tape-stop', seconds: 1.2, text: 'A tape stop: a sound winding down in pitch until it stops. No vocals.' },
    { id: 'record-scratch', seconds: 0.8, text: `A single vinyl record scratch, a sudden stop moment. ${DRY}` },
    { id: 'shutter', seconds: 0.5, text: `A camera shutter click, a crisp single photo snap. ${DRY}` },
    // Hits
    { id: 'braam', seconds: 2.4, text: `A huge deep cinematic brass braam, like a movie trailer hit. ${DRY}` },
    { id: 'punch', seconds: 0.6, text: `A single heavy punch hit, a meaty thump with a whoosh before it. ${DRY}` },
    { id: 'meme-boom', seconds: 1.4, text: `A deep reverberant bass boom, the dramatic meme boom used in comedy edits. ${DRY}` },
    { id: 'thunder', seconds: 2.4, text: 'A close, sharp thunder crack rolling into a rumble. No rain, no voices.' },
    { id: 'clang', seconds: 1.2, text: `A heavy metal clang, like a steel door hit with a hammer, ringing out briefly. ${DRY}` },
    // Tension
    { id: 'riser-2', seconds: 2.4, text: `A shimmering cinematic riser: strings and noise building up fast, cutting off at the top. ${DRY}` },
    { id: 'reverse-swell', seconds: 2, text: `A reversed cymbal swell rising into a sudden stop. ${DRY}` },
    { id: 'tension-strings', seconds: 3, text: 'Short tense string tremolo, nervous and building, ending abruptly. No vocals.' },
    { id: 'dramatic-sting', seconds: 1.8, text: 'A dramatic orchestral sting: dun, dun, DUNNN, low brass and timpani. No vocals.' },
    // Win and lose
    { id: 'fanfare', seconds: 2.2, text: 'A short royal trumpet fanfare, triumphant and bright, a big win. No vocals.' },
    { id: 'cha-ching', seconds: 1.2, text: `An old cash register cha-ching with the drawer bell. ${DRY}` },
    { id: 'coins', seconds: 1.6, text: `A shower of gold coins falling onto a pile, jingling. ${DRY}` },
    { id: 'jackpot', seconds: 2.4, text: 'A slot machine jackpot: ringing bells and a cascade of coins. No vocals.' },
    { id: 'level-up', seconds: 1.4, text: 'A bright video game level-up chime, rising arpeggio. No vocals.' },
    { id: 'buzzer', seconds: 1, text: `A game show wrong-answer buzzer, a short harsh buzz. ${DRY}` },
    { id: 'sad-violin', seconds: 2.6, text: 'A short sad solo violin phrase, melancholic and comedic. No other instruments.' },
    // Crowd and memes
    { id: 'applause', seconds: 2.4, text: 'A small room of people applauding, a short warm burst of clapping. No cheering words.' },
    { id: 'crowd-aww', seconds: 1.6, text: 'A small crowd going "awww" in disappointment at once, short, no words.' },
    { id: 'laugh', seconds: 2, text: 'A small group of people bursting out laughing together, short. No words.' },
    { id: 'gasp', seconds: 0.8, text: 'One person gasping in shock, a sharp intake of breath. No words.' },
    { id: 'crickets', seconds: 2.4, text: 'Crickets chirping in an awkward silence. Nothing else.' },
    { id: 'airhorn', seconds: 1.4, text: `A loud airhorn blast, three quick honks, like at a party. ${DRY}` },
];

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const work = outIdx >= 0 ? args[outIdx + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'sfx-'));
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
    const fade = Math.min(0.025, dur / 4);
    ff(['-y', '-i', trimmed, '-af', `volume=${gain.toFixed(2)}dB,afade=t=out:st=${Math.max(0, dur - fade).toFixed(3)}:d=${fade.toFixed(3)}`, '-c:a', 'aac', '-b:a', '128k', out]);
    fs.rmSync(trimmed);
    return { file: out, seconds: Math.round(dur * 100) / 100, gain: Math.round(gain * 10) / 10 };
}

const verdict = z.object({
    takes: z.array(z.object({
        take: z.number().int(),
        matches: z.boolean().describe('It sounds like what the description asks for (a pop sounds like a pop).'),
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
                { type: 'text', text: `You are a sound designer choosing a sound effect for short poker videos on TikTok and Instagram.\n\nThe sound should be: "${s.text}"\n\nListen to each take below. Judge whether it matches, whether it is clean, and whether it feels cheap, generic or AI-made. Then pick the single best take, or none if none is good enough.` },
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
