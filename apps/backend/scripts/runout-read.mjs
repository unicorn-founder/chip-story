#!/usr/bin/env node
// scripts/runout-read.mjs
//
// Run /api/runout/read on videos you already have, exactly as the app will:
// sample frames, tile them into one mosaic, upload it to chip-photos, call the
// route, print what came back.
//
//   npm run runout:read -- ~/Downloads/allin.mp4 [more.mp4 ...]
//   npm run runout:read -- ~/Videos/runouts/ --labels ~/Videos/runouts/labels.json
//
// Options:
//   --fps 6          sampling rate (default 6; lowered automatically past 300 frames)
//   --width 720      max frame width in the mosaic (default 720; never upscales)
//   --base URL       server (default http://localhost:3001, the "backend" launch config)
//   --model ID       gateway model for this run (default: the server's RUNOUT_MODEL)
//   --overview-model ID / --zoom-model ID   a different model for just that pass
//   --no-zoom        skip the board-zoom pass, to A/B it
//   --verify-crops   verify on crops of the board and hands, not whole frames
//   --effort LEVEL   low | medium | high for every call (default: the model's own)
//   --labels FILE    JSON { "<file name>": { "near": "Ah 5c", "far": "As 9c",
//                    "board": "2s 7c 5d Ts 8d", "times": [8.0, 11.27, 14.33] } }
//                    to score each read against what is really in the video.
//
// Needs ffmpeg/ffprobe on PATH and the dev server running (npm run dev).
// Mosaics go to chip-photos/dev/runouts/, results to <tmp>/runout-read/.

import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, rmSync } from 'node:fs';
import { dirname, resolve, basename, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Same dotenv-compatible loader as eval-run.mjs — including keeping an
 *  unbalanced leading quote in the value, because the server does too. */
function loadEnvFiles() {
    for (const name of ['.env.local', '.env']) {
        const path = resolve(BACKEND_DIR, name);
        if (!existsSync(path)) continue;
        for (const line of readFileSync(path, 'utf8').split('\n')) {
            const m = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*?)\s*$/);
            if (!m || line.trimStart().startsWith('#')) continue;
            const [, key, rawValue] = m;
            if (process.env[key] !== undefined) continue;
            let value = rawValue;
            const q = value[0];
            if ((q === '"' || q === "'") && value.length > 1 && value.endsWith(q)) {
                value = value.slice(1, -1);
                if (q === '"') value = value.replace(/\\n/g, '\n');
            }
            process.env[key] = value;
        }
    }
}
loadEnvFiles();

const argv = process.argv.slice(2);
function flag(name, fallback = null) {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
}
const VALUE_FLAGS = new Set(['fps', 'width', 'base', 'labels', 'model', 'overview-model', 'zoom-model', 'effort']);
const inputs = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && VALUE_FLAGS.has(argv[i - 1].replace(/^--/, ''))));

const FPS = Number(flag('fps', '6'));
const WIDTH = Number(flag('width', '720'));
const BASE = flag('base', 'http://localhost:3001').replace(/\/$/, '');
const MODEL = flag('model');
const OVERVIEW_MODEL = flag('overview-model');
const ZOOM_MODEL = flag('zoom-model');
const EFFORT = flag('effort');
const ZOOM = !argv.includes('--no-zoom');
const VERIFY_CROPS = argv.includes('--verify-crops') || undefined;
const COLS = 10;
const MAX_FRAMES = 300;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EVAL_KEY = process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm']);
// List price per million tokens, by model; only for the printed estimate.
const PRICES = { 'anthropic/claude-sonnet-5.5': { in: 2, out: 10 }, 'anthropic/claude-opus-5.5': { in: 4, out: 20 }, 'anthropic/claude-haiku-5.5': { in: 0.1, out: 0.5 }, 'google/gemini-3.8-flash': { in: 0.75, out: 3.75 }, 'google/gemini-3.5-flash-lite': { in: 0.3, out: 2.5 } };

if (!inputs.length) {
    console.error('Usage: npm run runout:read -- <video or folder> [...] [--labels labels.json] [--fps 6] [--base URL]');
    process.exit(1);
}
for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, 'EVAL_SECRET or REVIEW_SECRET': EVAL_KEY })) {
    if (!v) { console.error(`Missing ${k} (apps/backend/.env.local).`); process.exit(1); }
}

const labels = flag('labels') ? JSON.parse(readFileSync(flag('labels'), 'utf8')) : {};
const videos = inputs.flatMap((p) => {
    const abs = resolve(p);
    if (statSync(abs).isDirectory()) {
        return readdirSync(abs).filter((f) => VIDEO_EXT.has(extname(f).toLowerCase())).sort().map((f) => join(abs, f));
    }
    return [abs];
});

/** Sample the video and tile the frames row by row, COLS per row. */
async function buildMosaic(video) {
    const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]).toString());
    const fps = Math.min(FPS, Math.floor((MAX_FRAMES / duration) * 100) / 100);
    const dir = mkdtempSync(join(tmpdir(), 'runout-frames-'));
    try {
        // ffmpeg applies the phone's rotation metadata by default, so tiles come out upright.
        execFileSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=${fps},scale='min(iw,${WIDTH})':-2`, '-q:v', '3', join(dir, 'f%04d.jpg')]);
        const files = readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
        const { width: w, height: h } = await sharp(join(dir, files[0])).metadata();
        const rows = Math.ceil(files.length / COLS);
        const mosaic = await sharp({ create: { width: w * COLS, height: h * rows, channels: 3, background: '#000' } })
            .composite(files.map((f, i) => ({ input: join(dir, f), left: (i % COLS) * w, top: Math.floor(i / COLS) * h })))
            .jpeg({ quality: 80 })
            .toBuffer();
        return { mosaic, fps, frameCount: files.length, duration, tile: `${w}x${h}` };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

async function upload(path, buf) {
    // Storage answers 429 "too many connections" in bursts; a few seconds later it takes the upload.
    for (let attempt = 1; ; attempt++) {
        const res = await fetch(`${SUPABASE_URL}/storage/v1/object/chip-photos/${path}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
            body: buf,
        });
        if (res.ok) return `${SUPABASE_URL}/storage/v1/object/public/chip-photos/${path}`;
        const text = await res.text();
        if (attempt >= 4 || !(res.status === 429 || res.status >= 500)) throw new Error(`Upload failed (${res.status}): ${text}`);
        await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
}

async function callRoute(body) {
    const res = await fetch(`${BASE}/api/runout/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-eval-key': EVAL_KEY },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Route returned ${res.status}: ${await res.text()}`);
    let buffered = '', result = null;
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
        buffered += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buffered.indexOf('\n')) >= 0) {
            const line = buffered.slice(0, nl).trim();
            buffered = buffered.slice(nl + 1);
            if (!line) continue;
            const msg = JSON.parse(line);
            if (msg.phase === 'error') throw new Error(msg.error);
            if (msg.phase === 'result') result = msg;
            else console.log(`  · ${msg.phase}${msg.frames ? ` (${msg.frames} frames)` : msg.frameCount ? ` (${msg.frameCount} frames)` : msg.crops ? ` (${msg.crops} crops)` : ''}`);
        }
    }
    if (!result) throw new Error('Stream ended without a result.');
    return result;
}

const show = (cards, sure) => cards.map((c, i) => (c ?? '??') + (sure[i] ? '' : '?')).join(' ');
const norm = (s) => (s ?? '').trim().split(/\s+/).filter(Boolean);

function score(read, label) {
    const out = { cards: 0, cardsTotal: 0, times: [] };
    for (const key of ['near', 'far', 'board']) {
        const want = norm(label[key]);
        // Hole cards are a set; the board is an ordered deal.
        want.forEach((c, i) => {
            out.cardsTotal++;
            if (key === 'board' ? read.board[i] === c : read[key].includes(c)) out.cards++;
        });
    }
    (label.times ?? []).forEach((t, i) => {
        const got = read.reveals[['flop', 'turn', 'river'][i]]?.t;
        out.times.push(got == null ? null : Math.round((got - t) * 100) / 100);
    });
    return out;
}

const outDir = join(tmpdir(), 'runout-read');
mkdirSync(outDir, { recursive: true });
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const summary = [];

for (const video of videos) {
    const name = basename(video);
    console.log(`\n▶ ${name}`);
    try {
        const t0 = Date.now();
        const m = await buildMosaic(video);
        console.log(`  · mosaic: ${m.frameCount} frames at ${m.fps} fps, ${m.tile} each, ${(m.mosaic.byteLength / 1e6).toFixed(1)} MB`);
        const slug = name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-').slice(0, 60);
        const url = await upload(`dev/runouts/${runId}/${slug}.jpg`, m.mosaic);
        const r = await callRoute({ mosaicUrl: url, fps: m.fps, cols: COLS, frameCount: m.frameCount, model: MODEL ?? undefined, overviewModel: OVERVIEW_MODEL ?? undefined, zoomModel: ZOOM_MODEL ?? undefined, zoom: ZOOM, effort: EFFORT ?? undefined, verifyCrops: VERIFY_CROPS });
        const secs = ((Date.now() - t0) / 1000).toFixed(1);
        const cost = Object.entries(r.usage.byModel).reduce((sum, [m, u]) => {
            const price = PRICES[m] ?? PRICES['anthropic/claude-sonnet-5.5'];
            return sum + (u.inputTokens * price.in + u.outputTokens * price.out) / 1e6;
        }, 0);

        console.log(`  near  ${show(r.near, r.sure.near)}`);
        console.log(`  far   ${show(r.far, r.sure.far)}`);
        (r.others ?? []).forEach((x, k) => console.log(`  p${k + 3}    ${show(x.cards, x.sure)}   face up ${x.shown ? x.shown.t + 's' : 'never'}`));
        console.log(`  board ${show(r.board, r.sure.board)}      (? = flagged for the user)`);
        console.log(`  reveals  flop ${r.reveals.flop?.t ?? '—'}s · turn ${r.reveals.turn?.t ?? '—'}s · river ${r.reveals.river?.t ?? '—'}s · clip starts ${r.startStreet}`);
        console.log(`  hands face up  near ${r.shown.near ? r.shown.near.t + 's' : 'never'} · far ${r.shown.far ? r.shown.far.t + 's' : 'never'}`);
        if (r.equity) {
            const others = (s) => (s.others?.length ? '/' + s.others.join('/') : '');
            console.log(`  equity (near / far${r.others?.length ? ' / others' : ''})  ${r.equity.streets.map((s) => `${s.street} ${s.near}/${s.far}${others(s)}`).join(' · ')}`);
            console.log(`  winner ${r.equity.winner}: ${[r.equity.nearHand, r.equity.farHand, ...(r.equity.otherHands ?? [])].join(' vs ')}`);
        }
        for (const f of r.flags) console.log(`  ! ${f}`);
        for (const n of r.notes) console.log(`  note: ${n}`);
        console.log(`  ${r.model} · ${r.usage.calls} calls · ${r.usage.inputTokens} in / ${r.usage.outputTokens} out tokens ≈ $${cost.toFixed(3)} · ${secs}s`);

        const row = { video: name, secs: Number(secs), cost, flags: r.flags.length };
        const label = labels[name];
        if (label) {
            const s = score(r, label);
            row.cards = `${s.cards}/${s.cardsTotal}`;
            row.timeErrors = s.times;
            console.log(`  vs labels: ${row.cards} cards right · reveal error (s) ${s.times.map((x) => x ?? 'missing').join(' / ')}`);
        }
        summary.push(row);
        const file = join(outDir, `${runId}-${slug}.json`);
        writeFileSync(file, JSON.stringify({ video, mosaicUrl: url, ...m, mosaic: undefined, result: r }, null, 2));
        console.log(`  saved ${file}`);
    } catch (e) {
        console.error(`  ✗ ${e instanceof Error ? e.message : e}`);
        summary.push({ video: name, error: String(e instanceof Error ? e.message : e) });
    }
}

if (videos.length > 1) {
    console.log('\nSummary');
    console.table(summary);
}
