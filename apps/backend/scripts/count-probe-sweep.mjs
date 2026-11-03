#!/usr/bin/env node
//
// Sweep the counting confidence threshold WITHOUT spending gateway credits.
//
//   npm run eval:probe -- --count-mode fullImage --images 60
//
// WHY THIS EXISTS. `eval:sweep` runs the whole pipeline once per threshold. Six
// thresholds over 60 images is 360 full counts, ~1,350 Claude label reads, and
// not one of them is read by a COUNTING verdict. Worse, it is hostage to the AI
// Gateway: three of four full runs on 2026-08-14 were poisoned by it, and the
// full-image run on 2026-08-15 lost 181 of 957 stacks the same way.
//
// This is the Roboflow-only alternative from docs/pipeline.md "Step 1". Each
// image is probed ONCE at a low confidence (default 0.25) via
// /api/eval/count-probe, every detection comes back with its confidence, and
// every threshold at or above the probe floor is then a filter applied offline.
// 60 images costs 120 inferences instead of 720, spends nothing on the gateway,
// and the probe is CACHED — re-sweeping new thresholds afterwards is free.
//
// RANKED ON MONEY, NOT CHIPS. The lesson the 0.75 sweep taught (docs/pipeline.md)
// is that chip error and value error disagree: ranking on chips recommended
// 0.65, ranking on what the product returns recommended 0.75. Chip error counts
// a missed 100 the same as an invented 25,000. This scores each stack's count
// error against its GROUND-TRUTH denomination from `eval_cases`, so the money
// ranking needs no OCR and cannot be degraded by a gateway outage.
//
// WHAT IT CANNOT TELL YOU. Denomination accuracy, and therefore true end-to-end
// value — those need a real run with healthy OCR. This answers "how many chips,
// and how much is the miscount worth", nothing else.
//
// CAVEAT. Filtering at 0.75 offline is not guaranteed identical to ASKING
// Roboflow for 0.75: server-side NMS runs over a larger candidate set when you
// request 0.25. Spot-checked identical on the images tried so far, but confirm
// the winning threshold with one real run before moving a constant.

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// dotenv's quote rule, replicated deliberately: REVIEW_SECRET in .env.local
// opens with a quote it never closes, so the quote is part of the value. See
// the root CLAUDE.md — a "fix" in one place only breaks the other.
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
const flag = (n, d = null) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const has = (n) => argv.includes(`--${n}`);

if (has('help')) {
    console.log(`
Usage: node scripts/count-probe-sweep.mjs [options]

  --base <url>        Server                    (default http://localhost:3000)
  --key <secret>      Eval key
  --images <n>        Subset size               (default 60, 0 = every labelled image)
  --concurrency <n>   Images in flight          (default 3)
  --probe-conf <n>    Floor to probe at         (default 0.25 — cannot sweep below it)
  --max-dim <n>       Normalise to this long edge (default: the pipeline's MAX_DIM)
  --autofit <n>       Pad so the median framing box is n px wide (default: off)
  --thresholds <csv>  Thresholds to score       (default 0.75,0.70,0.65,0.60,0.55,0.50)
  --cache <path>      Probe cache               (default data/count-probe-cache.json)
  --refresh           Re-probe even if cached   (costs inferences again)
  --out <path>        Write the full result JSON

Probing is the only step that costs anything. Re-running with different
--thresholds against an existing cache is free.
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const N_IMAGES = Number(flag('images', '60'));
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '3')));
const PROBE_CONF = Number(flag('probe-conf', '0.25'));
const THRESHOLDS = (flag('thresholds') ?? '0.75,0.70,0.65,0.60,0.55,0.50')
    .split(',').map(Number).filter((n) => n > 0 && n <= 1).sort((a, b) => b - a);
const CACHE = resolve(BACKEND_DIR, flag('cache') ?? 'data/count-probe-cache.json');
// Longest edge to normalise to. Unset means the pipeline's own MAX_DIM, so an
// unflagged sweep still measures the incumbent.
const AUTOFIT = flag('autofit') != null ? Number(flag('autofit')) : null;
if (AUTOFIT != null && !(AUTOFIT >= 40 && AUTOFIT <= 800)) {
    console.error(`--autofit must be between 40 and 800 px (got "${flag('autofit')}").`);
    process.exit(1);
}
const MAX_DIM = flag('max-dim') != null ? Number(flag('max-dim')) : null;
if (MAX_DIM != null && !(MAX_DIM >= 600 && MAX_DIM <= 4096)) {
    console.error(`--max-dim must be between 600 and 4096 (got "${flag('max-dim')}").`);
    process.exit(1);
}

if (!KEY) { console.error('No eval key. Set EVAL_SECRET / REVIEW_SECRET or pass --key.'); process.exit(1); }
if (THRESHOLDS.some((t) => t < PROBE_CONF)) {
    console.error(`Cannot score below the probe floor (${PROBE_CONF}) — those detections were never returned.`);
    process.exit(1);
}

async function api(path, init = {}) {
    const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'x-eval-key': KEY, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const text = await res.text();
    let body; try { body = text ? JSON.parse(text) : {}; } catch { body = { error: text.slice(0, 300) }; }
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status} on ${path}`);
    return body;
}

async function pool(items, limit, worker) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        for (let i = next++; i < items.length; i = next++) out[i] = await worker(items[i], i);
    }));
    return out;
}

// ---------------------------------------------------------------------------
// Subset: deterministic even stride over id order, so it is the same images on
// every invocation and comparable with threshold-sweep.mjs's subset rule.
// ---------------------------------------------------------------------------
const all = await api('/api/eval/cases?labeled=1');
const eligible = (all.cases ?? [])
    .filter((c) => !c.ignored && (c.expectedStacks?.length ?? 0) > 0)
    // Money ranking needs a denomination per labelled stack; a case without one
    // can still be counted but cannot be weighted, so it is left out entirely
    // rather than silently weighted as zero.
    .filter((c) => c.expectedStacks.every((s) => s.value != null))
    .sort((a, b) => (a.id < b.id ? -1 : 1));

if (eligible.length < 5) { console.error(`Only ${eligible.length} usable labelled cases.`); process.exit(1); }

const want = N_IMAGES > 0 ? Math.min(N_IMAGES, eligible.length) : eligible.length;
const stride = Math.max(1, Math.floor(eligible.length / want));
const subset = [];
for (let i = 0; i < eligible.length && subset.length < want; i += stride) subset.push(eligible[i]);

let sha = null;
try { sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}

console.log(`count probe sweep → ${BASE}`);
console.log(`  commit      ${sha ? sha.slice(0, 12) : 'unknown'}`);
console.log(`  subset      ${subset.length} of ${eligible.length} labelled images with per-stack values`);
console.log(`  probe at    ${PROBE_CONF}   (one segmentation per image; thresholds filtered offline)`);
console.log(`  maxDim      ${MAX_DIM ?? 'pipeline default (1600)'}`);
console.log(`  autoFit     ${AUTOFIT ?? 'off'}`);
console.log(`  thresholds  ${THRESHOLDS.join(', ')}`);

// ---------------------------------------------------------------------------
// Probe (the only step that spends anything), with a cache.
// ---------------------------------------------------------------------------
let cache = {};
if (existsSync(CACHE) && !has('refresh')) {
    try { cache = JSON.parse(readFileSync(CACHE, 'utf8')); } catch { cache = {}; }
}
const cacheKey = (c) =>
    `${c.id}@${PROBE_CONF}${MAX_DIM != null ? `@dim${MAX_DIM}` : ''}${AUTOFIT != null ? `@fit${AUTOFIT}` : ''}`;
const todo = subset.filter((c) => !cache[cacheKey(c)]);
console.log(`  cached      ${subset.length - todo.length} · to probe ${todo.length}` +
    `  (~${todo.length * 2} inferences, 0 gateway calls)\n`);

let done = 0, failed = 0;
await pool(todo, CONCURRENCY, async (c) => {
    try {
        const p = await api('/api/eval/count-probe', {
            method: 'POST',
            body: JSON.stringify({
                imageUrl: c.imageUrl,
                confidence: PROBE_CONF,
                ...(MAX_DIM != null ? { maxDim: MAX_DIM } : {}),
                ...(AUTOFIT != null ? { autoFitTarget: AUTOFIT } : {}),
            }),
        });
        cache[cacheKey(c)] = {
            boxes: p.boxes, detections: p.detections, droppedAtProbe: p.droppedAtProbe,
        };
    } catch (e) {
        failed++;
        console.log(`  probe FAILED ${(c.label ?? c.id.slice(0, 8))} — ${String(e.message ?? e).slice(0, 80)}`);
    }
    if (++done % 10 === 0 || done === todo.length) console.log(`  probed ${done}/${todo.length}`);
});
if (todo.length) {
    mkdirSync(dirname(CACHE), { recursive: true });
    writeFileSync(CACHE, JSON.stringify(cache));
    console.log(`  cache → ${CACHE}${failed ? ` (${failed} failed)` : ''}`);
}

// ---------------------------------------------------------------------------
// Score offline. One pass per threshold over cached detections.
// ---------------------------------------------------------------------------
const BANDS = [[1, 2], [3, 5], [6, 10], [11, 20], [21, Infinity]];
const bandName = (i) => (BANDS[i][1] === Infinity ? '21+' : `${BANDS[i][0]}-${BANDS[i][1]}`);
const bandOf = (n) => BANDS.findIndex(([lo, hi]) => n >= lo && n <= hi);

/** Pair a probe's stacks with ground truth. Labels are stored left-to-right, so
 *  boxes are sorted by x; an image whose stack COUNT disagrees with the label is
 *  a framing error and has no honest stack correspondence, so it is skipped for
 *  per-stack metrics (and counted, so the drop is never silent). */
function pairs(probe, expected) {
    const order = probe.boxes.map((b, i) => i).sort((a, b) => probe.boxes[a].x - probe.boxes[b].x);
    if (order.length !== expected.length) return null;
    return order.map((si, k) => ({ si, exp: expected[k].count, value: Number(expected[k].value) }));
}

const rows = THRESHOLDS.map((t) => {
    const band = BANDS.map(() => ({ stacks: 0, exact: 0, expChips: 0, matched: 0 }));
    let stacks = 0, exact = 0, within1 = 0, expChips = 0, over = 0, under = 0;
    let valueExp = 0, valueErr = 0, valueSigned = 0;
    let images = 0, framingSkipped = 0, imagesExact = 0;

    for (const c of subset) {
        const probe = cache[cacheKey(c)];
        if (!probe) continue;
        const paired = pairs(probe, c.expectedStacks);
        if (!paired) { framingSkipped++; continue; }
        images++;
        let imgOk = true;
        for (const { si, exp, value } of paired) {
            const act = probe.detections.filter((d) => d.stack === si && d.confidence >= t).length;
            stacks++;
            expChips += exp;
            if (act === exp) exact++; else imgOk = false;
            if (Math.abs(act - exp) <= 1) within1++;
            if (act > exp) over += act - exp; else under += exp - act;
            valueExp += exp * value;
            valueErr += Math.abs(act - exp) * value;
            valueSigned += (act - exp) * value;
            const b = bandOf(exp);
            if (b >= 0) {
                band[b].stacks++;
                if (act === exp) band[b].exact++;
                band[b].expChips += exp;
                band[b].matched += Math.min(exp, act);
            }
        }
        if (imgOk) imagesExact++;
    }
    return {
        t, stacks, images, framingSkipped,
        stackExact: exact / stacks,
        stackWithin1: within1 / stacks,
        imageExact: imagesExact / images,
        recall: (expChips - under) / expChips,
        over, under,
        valueErrRate: valueErr / valueExp,
        valueBias: valueSigned / valueExp,
        band,
    };
});

const pct = (r) => `${(r * 100).toFixed(1)}%`.padStart(7);
const best = [...rows].sort((a, b) => a.valueErrRate - b.valueErrRate)[0];

console.log(`\nscored ${rows[0].images} images · ${rows[0].stacks} stacks` +
    (rows[0].framingSkipped ? ` · ${rows[0].framingSkipped} images skipped (stack count != label)` : ''));
console.log('\n  conf   stacks exact  img exact   recall    under   over   VALUE err   bias');
for (const r of rows) {
    console.log(
        `  ${r.t.toFixed(2)}  ${pct(r.stackExact)}     ${pct(r.imageExact)}  ${pct(r.recall)} ` +
        `${String(r.under).padStart(8)} ${String(r.over).padStart(6)}   ${pct(r.valueErrRate)} ` +
        `${(r.valueBias >= 0 ? '+' : '') + (r.valueBias * 100).toFixed(1)}%`.padStart(8) +
        (r === best ? '   <- best on money' : '')
    );
}

console.log('\nstack-exact by height');
console.log('  conf   ' + BANDS.map((_, i) => bandName(i).padStart(8)).join(''));
for (const r of rows) {
    console.log(`  ${r.t.toFixed(2)}  ` + r.band.map((b) =>
        (b.stacks ? `${((b.exact / b.stacks) * 100).toFixed(1)}%` : '—').padStart(8)).join(''));
}

console.log(`\nRanked on VALUE error (ground-truth denominations), not chip error.` +
    `\nBest: ${best.t.toFixed(2)} at ${(best.valueErrRate * 100).toFixed(1)}% value error.` +
    `\nConfirm with one real run at that confidence before moving STACK_SEG_CONFIDENCE —` +
    `\noffline filtering is not guaranteed identical to requesting that confidence.`);

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({ sha, probeConf: PROBE_CONF, images: subset.map((c) => c.id), rows }, null, 2));
    console.log(`\nwrote ${out}`);
}
