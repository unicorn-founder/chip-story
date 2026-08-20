#!/usr/bin/env node
//
// Does SHOWING the model the event's registered chips fix the denomination?
//
//   node scripts/chip-identity-probe.mjs --mode misread
//   node scripts/chip-identity-probe.mjs --mode abstained --limit 60
//
// THE HYPOTHESIS. Production asks "what number is printed on this chip face",
// having told the model which values are allowed. It still gets 51 stacks wrong,
// and 45 of those are EXACT MULTIPLES of another denomination registered in the
// same event — 100->1000, 500->5000, 1000->500. So the model is not misreading
// digits into noise; it is picking the wrong member of a set it already knows.
// Knowing the set is evidently not enough. SEEING the chips might be.
//
// So this asks a different question: "here are the five chips registered for this
// event, each with its reference photo — which one is this?" Identity, not OCR.
// A chip's identity lives in its whole appearance (rim colour, edge-spot pattern,
// inlay design) and not only in digits that differ by a trailing zero.
//
// WHY PROBE BEFORE TRAINING. The eventual version of this idea is an embedding
// model: embed the crop, match against embeddings of the event's reference
// photos, no VLM in the loop. That is weeks of work plus an API contract change,
// because identity matching needs enrolment — a reference image per denomination
// — where today a caller sends numbers alone. This probe tests the PREMISE with
// the model already in production, for a few dollars. If in-context reference
// photos do not fix these stacks, a trained embedding on the same crops probably
// will not either, and nothing needs building.
//
// It reports `basis`, the model's own account of what resolved the match. If the
// wins come from design and colour rather than the number, that is the signal an
// embedding model would capture; if they come from the number, the gain is
// really just a better prompt and should be shipped as one.
//
// Reads only. Costs one gateway call per probed stack (~4-5 reference images
// each, so roughly 3x a production label read).

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import sharp from 'sharp';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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
            if ((q === '"' || q === "'") && value.length > 1 && value.endsWith(q)) value = value.slice(1, -1);
            process.env[key] = value;
        }
    }
}
loadEnvFiles();

const argv = process.argv.slice(2);
const flag = (n, d = null) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const MODE = flag('mode', 'misread');
const LIMIT = Number(flag('limit', '0')) || Infinity;
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '3')));
const RUN_LABEL = flag('run', 'v52 baseline · colorMatch restored');
const REF_PX = Number(flag('ref-px', '640'));

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
});

// --- production crop, replicated from count-pipeline.ts -------------------
const MAX_DIM = 1600, FACE_HEIGHT_FRAC = 0.85, FACE_PAD_FRAC = 0.06,
      FACE_WIDTH_FRAC = 0.7, FACE_OUT_WIDTH = 384, FACE_DESKEW_MIN = 1.0, FACE_DESKEW_MAX = 2.4;
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

async function normalize(buf) {
    return sharp(buf).rotate()
        .resize({ width: MAX_DIM, height: MAX_DIM, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 90 }).toBuffer();
}
async function cropFace(normalized, box, W, H) {
    const cropW = box.width * FACE_WIDTH_FRAC, padY = box.height * FACE_PAD_FRAC;
    const left = clampInt(box.x - cropW / 2, 0, W - 1);
    const top = clampInt(box.y - box.height / 2 - padY, 0, H - 1);
    const width = clampInt(cropW, 1, W - left);
    const height = clampInt(Math.min(box.height, box.width * FACE_HEIGHT_FRAC) + 2 * padY, 1, H - top);
    const faceMinor = Math.min(box.height, box.width * FACE_HEIGHT_FRAC);
    const stretch = Math.max(FACE_DESKEW_MIN, Math.min(FACE_DESKEW_MAX, faceMinor > 0 ? box.width / faceMinor : 1));
    const outHeight = clampInt(height * (FACE_OUT_WIDTH / width) * stretch, 1, 4096);
    return (await sharp(normalized).extract({ left, top, width, height })
        .resize({ width: FACE_OUT_WIDTH, height: outHeight, fit: 'fill' })
        .sharpen().jpeg({ quality: 85 }).toBuffer()).toString('base64');
}

const fmt = (v) => Number(v).toLocaleString('en-US');
const schema = z.object({
    value: z.number().int().positive().optional(),
    confidence: z.enum(['high', 'medium', 'low']),
    /** What actually settled it. The reason this probe exists: if identity is
     *  carried by design and colour rather than digits, an embedding model can
     *  capture it; if it is the number, this is only a better prompt. */
    basis: z.enum(['printed number', 'chip design', 'colour', 'mixed', 'guess']),
});

async function identify(cropB64, refs) {
    const content = [];
    for (const r of refs) {
        content.push({ type: 'image', image: r.b64, mediaType: 'image/jpeg' });
        content.push({ type: 'text', text: `Reference photo for the ${fmt(r.value)} chip.` });
    }
    content.push({ type: 'image', image: cropB64, mediaType: 'image/jpeg' });
    content.push({
        type: 'text',
        text: `
The last image is a close-up of the printed FACE of one chip, taken from a stack
on a table. The images before it are the reference photos for the ${refs.length}
chip denominations registered for this event: ${refs.map((r) => fmt(r.value)).join(', ')}.

Identify which of those registered chips the close-up is. Return its denomination
as "value", an integer with no commas.

Match on the WHOLE appearance, not the number alone: rim and edge colour, the
pattern and colour of the edge spots, the inlay design, and the printed number
where it is legible. Denominations here often differ only by a trailing zero, so
the number is the least reliable single feature — a chip's colour and edge
pattern usually separate 500 from 5,000 far more clearly than the digits do.

Each reference photo may contain several chips; the one that matters is the one
printed with that photo's stated denomination. Some are photographs of a screen.
The close-up may be rotated, glared or blurred.

Do NOT guess. Omit "value" entirely if the close-up could plausibly be two of the
registered chips, or if it is too obscured to match. A confident wrong
denomination is far worse than no answer.

Return "confidence": "high" if the match is unmistakable, "medium" if arguable,
"low" if close to guessing.

Return "basis": what actually settled it — "printed number", "chip design",
"colour", "mixed", or "guess".
`.trim(),
    });

    const { output } = await generateText({
        model: 'anthropic/claude-sonnet-4.6',
        messages: [{ role: 'user', content }],
        output: Output.object({ schema }),
    });
    return output;
}

// --- gather the stacks to probe ------------------------------------------
const { data: runs } = await db.from('eval_runs').select('id, label, notes, started_at')
    .order('started_at', { ascending: false });
const run = runs.find((r) => r.label === RUN_LABEL);
if (!run) { console.error(`No run labelled "${RUN_LABEL}".`); process.exit(1); }

const { data: results } = await db.from('eval_results').select('case_id, raw, score').eq('run_id', run.id);
const { data: cases } = await db.from('eval_cases').select('id, event_id, label, image_url, expected_stacks');
const caseById = new Map(cases.map((c) => [c.id, c]));
const { data: chips } = await db.from('event_chips').select('event_id, value, photo_url');
const refsByEvent = new Map();
for (const c of chips) {
    if (!c.photo_url) continue;
    const list = refsByEvent.get(c.event_id) ?? [];
    // One reference per denomination; duplicates of the same value add cost and
    // no information.
    if (!list.some((x) => Number(x.value) === Number(c.value))) list.push(c);
    refsByEvent.set(c.event_id, list);
}

const targets = [];
for (const r of results) {
    const c = caseById.get(r.case_id);
    if (!c || !Array.isArray(c.expected_stacks)) continue;
    if (r.score?.framing?.ok !== true) continue;
    const dbg = [...(r.raw?.debug ?? [])].sort((a, b) => (a.box?.x ?? 0) - (b.box?.x ?? 0));
    if (dbg.length !== c.expected_stacks.length) continue;
    dbg.forEach((d, i) => {
        const truth = c.expected_stacks[i]?.value;
        if (truth == null) return;
        const got = d.value == null ? null : Number(d.value);
        const isMisread = d.ocrStatus === 'read' && got !== Number(truth);
        const isAbstain = d.ocrStatus === 'abstained';
        if (MODE === 'misread' && !isMisread) return;
        if (MODE === 'abstained' && !isAbstain) return;
        if (MODE === 'both' && !isMisread && !isAbstain) return;
        const refs = refsByEvent.get(c.event_id) ?? [];
        if (refs.length < 2) return;
        targets.push({ c, box: d.box, truth: Number(truth), got, source: d.source, refs, bucket: isMisread ? 'misread' : 'abstained' });
    });
}
const picked = targets.slice(0, LIMIT);

console.log(`\n  chip-identity probe · mode=${MODE}`);
console.log(`  run ${run.id.slice(0, 8)} "${run.label}"`);
console.log(`  ${picked.length} of ${targets.length} eligible stacks (>=2 registered reference photos)\n`);

// --- probe ---------------------------------------------------------------
const imgCache = new Map(), refCache = new Map();
async function normalizedFor(url) {
    if (!imgCache.has(url)) imgCache.set(url, normalize(Buffer.from(await (await fetch(url)).arrayBuffer())));
    return imgCache.get(url);
}
async function refsFor(eventId, refs) {
    if (!refCache.has(eventId)) {
        refCache.set(eventId, Promise.all(refs.map(async (r) => ({
            value: r.value,
            b64: (await sharp(Buffer.from(await (await fetch(r.photo_url)).arrayBuffer()))
                .rotate().resize({ width: REF_PX, height: REF_PX, fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 82 }).toBuffer()).toString('base64'),
        }))));
    }
    return refCache.get(eventId);
}

const out = [];
let done = 0, failed = 0;
const queue = [...picked];
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length || 1) }, async () => {
    while (queue.length) {
        const t = queue.shift();
        try {
            const norm = await normalizedFor(t.c.image_url);
            const meta = await sharp(norm).metadata();
            const crop = await cropFace(norm, t.box, meta.width, meta.height);
            const refs = await refsFor(t.c.event_id, t.refs);
            const res = await identify(crop, refs);
            out.push({ ...t, said: res.value ?? null, confidence: res.confidence, basis: res.basis });
        } catch (e) {
            failed++;
            console.error(`  ! ${(e.message ?? e).toString().slice(0, 80)}`);
        }
        if (++done % 10 === 0) console.log(`  ${done}/${picked.length}`);
    }
}));

// --- report --------------------------------------------------------------
const mis = out.filter((r) => r.bucket === 'misread');
const abs = out.filter((r) => r.bucket === 'abstained');
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '—');

console.log(`\n  probed ${out.length} stacks (${failed} call failures)\n`);

if (mis.length) {
    const fixed = mis.filter((r) => r.said === r.truth).length;
    const abstained = mis.filter((r) => r.said == null).length;
    const stillWrong = mis.filter((r) => r.said != null && r.said !== r.truth).length;
    const sameWrong = mis.filter((r) => r.said != null && r.said === r.got).length;
    console.log(`  MISREADS — production got all ${mis.length} of these WRONG`);
    console.log(`    identity got it RIGHT          ${String(fixed).padStart(4)}  ${pct(fixed, mis.length)}`);
    console.log(`    identity abstained (safe)      ${String(abstained).padStart(4)}  ${pct(abstained, mis.length)}`);
    console.log(`    identity still wrong           ${String(stillWrong).padStart(4)}  ${pct(stillWrong, mis.length)}`);
    console.log(`      of those, the SAME wrong one ${String(sameWrong).padStart(4)}`);
}

if (abs.length) {
    const answered = abs.filter((r) => r.said != null);
    const right = answered.filter((r) => r.said === r.truth).length;
    const baseline = abs.filter((r) => Number(r.got) === r.truth).length;
    console.log(`\n  ABSTENTIONS — production declined to read; a lower tier answered`);
    console.log(`    what the colour tiers got right ${String(baseline).padStart(4)}  ${pct(baseline, abs.length)}  <- the bar`);
    console.log(`    identity answered               ${String(answered.length).padStart(4)}  ${pct(answered.length, abs.length)}`);
    console.log(`    identity answered CORRECTLY     ${String(right).padStart(4)}  ${pct(right, abs.length)}`);
    if (answered.length) console.log(`    precision when it answers       ${pct(right, answered.length)}`);
}

const byBasis = new Map();
for (const r of out) {
    const k = r.basis ?? '—';
    const v = byBasis.get(k) ?? { n: 0, right: 0 };
    v.n++; if (r.said === r.truth) v.right++;
    byBasis.set(k, v);
}
console.log(`\n  what settled it (the signal an embedding model would capture):`);
for (const [k, v] of [...byBasis.entries()].sort((a, b) => b[1].n - a[1].n)) {
    console.log(`    ${k.padEnd(16)} ${String(v.n).padStart(4)} stacks   correct ${pct(v.right, v.n)}`);
}
console.log();
