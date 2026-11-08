#!/usr/bin/env node
//
// Sweep the `hybrid` count-mode trigger WITHOUT spending gateway credits, and
// without paying for one real per-stack re-scan per candidate window.
//
//   npm run eval:probe:hybrid -- --max-counts inf,20,15
//
// WHY THIS EXISTS. docs/pipeline.md, Open work #6: `hybrid` (full-image, then a
// per-stack re-scan of every stack the full-image pass counted at >= 11) was
// measured on a real eval run. It helps 11-20 (+5.0pp) and hurts 21+ (-5.6pp),
// so the untested next step is capping the trigger — re-scan 11-20 only, leave
// 21+ on full-image. That needs `hybridMaxCount`, which now exists on
// `runChipCount`, but confirming a cap actually recovers 21+ without losing the
// 11-20 gain by running the real pipeline means paying for OCR on every
// candidate window, and being hostage to the gateway while doing it — the same
// trap `count-probe-sweep.mjs` exists to avoid for the confidence threshold.
//
// So: probe every image ONCE — one full-image segmentation AND one per-stack
// staged-crop re-scan of every box (`/api/eval/count-probe` with
// `rescanStacks: true`), both at a low confidence — and try every
// (minCount, maxCount) window OFFLINE against the cached detections. Counting
// only: no OCR, no denominations, no value beyond the ground-truth weighting
// `eval_cases` already gives us for free. Confirm the winner with one real
// `--count-mode hybrid --hybrid-min-count N --hybrid-max-count M` run before
// moving the shipped default.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Same dotenv quote handling as scripts/eval-run.mjs — REVIEW_SECRET in
// .env.local opens with a quote it never closes, so the quote is part of the
// value. See the root CLAUDE.md before "fixing" this.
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
Usage: node scripts/hybrid-probe-sweep.mjs [options]

  --base <url>        Server                          (default http://localhost:3000)
  --key <secret>      Eval key
  --images <n>        Subset size                     (default 60, 0 = every labelled image)
  --concurrency <n>   Images in flight                (default 3)
  --probe-conf <n>    Floor to probe at                (default 0.25)
  --confidence <n>    Confidence to score windows at   (default 0.6, the shipped default)
  --min-count <n>     Trigger floor                    (default 11, HYBRID_MIN_STACK_COUNT)
  --max-counts <csv>  Trigger ceilings to compare, "inf" = uncapped (default inf,20,15)
  --max-dim <n>       Normalise to this long edge      (default: pipeline MAX_DIM)
  --cache <path>      Probe cache                      (default data/hybrid-probe-cache.json)
  --refresh           Re-probe even if cached          (costs inferences again)
  --out <path>        Write the full result JSON

Probing is the only step that costs anything (Roboflow, not the gateway — see
the header comment). Re-running with different --confidence / --min-count /
--max-counts against an existing cache is free.
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const N_IMAGES = Number(flag('images', '60'));
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '3')));
const PROBE_CONF = Number(flag('probe-conf', '0.25'));
const CONFIDENCE = Number(flag('confidence', '0.6'));
const MIN_COUNT = Number(flag('min-count', '11'));
const MAX_COUNTS = (flag('max-counts') ?? 'inf,20,15')
    .split(',').map((s) => (s.trim().toLowerCase() === 'inf' ? Infinity : Number(s)));
const CACHE = resolve(BACKEND_DIR, flag('cache') ?? 'data/hybrid-probe-cache.json');
const MAX_DIM = flag('max-dim') != null ? Number(flag('max-dim')) : null;
if (MAX_DIM != null && !(MAX_DIM >= 600 && MAX_DIM <= 4096)) {
    console.error(`--max-dim must be between 600 and 4096 (got "${flag('max-dim')}").`);
    process.exit(1);
}

if (!KEY) { console.error('No eval key. Set EVAL_SECRET / REVIEW_SECRET or pass --key.'); process.exit(1); }
if (CONFIDENCE < PROBE_CONF) {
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
// Subset: deterministic even stride over id order, same rule as
// count-probe-sweep.mjs so the two are comparable.
// ---------------------------------------------------------------------------
const all = await api('/api/eval/cases?labeled=1');
const eligible = (all.cases ?? [])
    .filter((c) => !c.ignored && (c.expectedStacks?.length ?? 0) > 0)
    .filter((c) => c.expectedStacks.every((s) => s.value != null))
    .sort((a, b) => (a.id < b.id ? -1 : 1));

if (eligible.length < 5) { console.error(`Only ${eligible.length} usable labelled cases.`); process.exit(1); }

const want = N_IMAGES > 0 ? Math.min(N_IMAGES, eligible.length) : eligible.length;
const stride = Math.max(1, Math.floor(eligible.length / want));
const subset = [];
for (let i = 0; i < eligible.length && subset.length < want; i += stride) subset.push(eligible[i]);

let sha = null;
try { sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}

console.log(`hybrid probe sweep → ${BASE}`);
console.log(`  commit        ${sha ? sha.slice(0, 12) : 'unknown'}`);
console.log(`  subset        ${subset.length} of ${eligible.length} labelled images with per-stack values`);
console.log(`  probe at      ${PROBE_CONF}  (full-image + per-stack rescan of every box, offline from there)`);
console.log(`  score at      ${CONFIDENCE}  (STACK_SEG_CONFIDENCE default)`);
console.log(`  min count     ${MIN_COUNT}`);
console.log(`  max counts    ${MAX_COUNTS.map((m) => (m === Infinity ? 'inf' : m)).join(', ')}`);
console.log(`  maxDim        ${MAX_DIM ?? 'pipeline default (1600)'}`);

// ---------------------------------------------------------------------------
// Probe (the only step that spends anything — Roboflow, not the gateway).
// ---------------------------------------------------------------------------
let cache = {};
if (existsSync(CACHE) && !has('refresh')) {
    try { cache = JSON.parse(readFileSync(CACHE, 'utf8')); } catch { cache = {}; }
}
const cacheKey = (c) => `${c.id}@${PROBE_CONF}${MAX_DIM != null ? `@dim${MAX_DIM}` : ''}`;
const todo = subset.filter((c) => !cache[cacheKey(c)]);
console.log(`  cached        ${subset.length - todo.length} · to probe ${todo.length}` +
    `  (~2x inferences per image, 0 gateway calls)\n`);

let done = 0, failed = 0;
await pool(todo, CONCURRENCY, async (c) => {
    try {
        const p = await api('/api/eval/count-probe', {
            method: 'POST',
            body: JSON.stringify({
                imageUrl: c.imageUrl,
                confidence: PROBE_CONF,
                rescanStacks: true,
                ...(MAX_DIM != null ? { maxDim: MAX_DIM } : {}),
            }),
        });
        cache[cacheKey(c)] = {
            boxes: p.boxes, detections: p.detections, perStackDetections: p.perStackDetections ?? [],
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
// Score offline. One pass per (minCount, maxCount) window over cached probes.
// ---------------------------------------------------------------------------
const BANDS = [[1, 2], [3, 5], [6, 10], [11, 20], [21, Infinity]];
const bandName = (i) => (BANDS[i][1] === Infinity ? '21+' : `${BANDS[i][0]}-${BANDS[i][1]}`);
const bandOf = (n) => BANDS.findIndex(([lo, hi]) => n >= lo && n <= hi);

/** Pair a probe's stacks with ground truth, left-to-right by box x — same rule
 *  as count-probe-sweep.mjs and eval-scoring.ts's alignStacks. A stack-count
 *  mismatch against the label is a framing error with no honest correspondence,
 *  so the image is skipped for per-stack metrics rather than guessed. */
function pairs(probe, expected) {
    const order = probe.boxes.map((b, i) => i).sort((a, b) => probe.boxes[a].x - probe.boxes[b].x);
    if (order.length !== expected.length) return null;
    return order.map((si, k) => ({ si, exp: expected[k].count, value: Number(expected[k].value) }));
}

function countAt(detections, si, t) {
    return detections.filter((d) => d.stack === si && d.confidence >= t).length;
}

/** One window: for each stack, full-image count unless it falls in
 *  [minCount, maxCount] at the scoring confidence, in which case the per-stack
 *  rescan count replaces it — same "replace, never merge" rule countHybrid
 *  uses in production. */
function scoreWindow(minCount, maxCount) {
    const band = BANDS.map(() => ({ stacks: 0, exact: 0, expChips: 0, matched: 0 }));
    let stacks = 0, exact = 0, within1 = 0, expChips = 0, over = 0, under = 0;
    let valueExp = 0, valueErr = 0, valueSigned = 0;
    let images = 0, framingSkipped = 0, imagesExact = 0, escalations = 0;

    for (const c of subset) {
        const probe = cache[cacheKey(c)];
        if (!probe) continue;
        const paired = pairs(probe, c.expectedStacks);
        if (!paired) { framingSkipped++; continue; }
        images++;
        let imgOk = true;
        for (const { si, exp, value } of paired) {
            const fullCount = countAt(probe.detections, si, CONFIDENCE);
            const triggered = fullCount >= minCount && fullCount <= maxCount;
            const act = triggered ? countAt(probe.perStackDetections, si, CONFIDENCE) : fullCount;
            if (triggered) escalations++;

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
        minCount, maxCount, stacks, images, framingSkipped, escalations,
        stackExact: exact / stacks,
        stackWithin1: within1 / stacks,
        imageExact: imagesExact / images,
        recall: (expChips - under) / expChips,
        over, under,
        valueErrRate: valueErr / valueExp,
        valueBias: valueSigned / valueExp,
        band,
    };
}

const windows = [
    { label: 'fullImage (no escalation)', minCount: Infinity, maxCount: -Infinity },
    ...MAX_COUNTS.map((maxCount) => ({
        label: `hybrid  min=${MIN_COUNT} max=${maxCount === Infinity ? 'inf' : maxCount}`,
        minCount: MIN_COUNT, maxCount,
    })),
];

const rows = windows.map((w) => ({ ...w, ...scoreWindow(w.minCount, w.maxCount) }));

const pct = (r) => `${(r * 100).toFixed(1)}%`.padStart(7);
const best = [...rows].sort((a, b) => a.valueErrRate - b.valueErrRate)[0];

console.log(`\nscored ${rows[0].images} images · ${rows[0].stacks} stacks` +
    (rows[0].framingSkipped ? ` · ${rows[0].framingSkipped} images skipped (stack count != label)` : ''));
console.log('\n  window                        escal  stacks exact  img exact   recall    under   over   VALUE err   bias');
for (const r of rows) {
    console.log(
        `  ${r.label.padEnd(28)}  ${String(r.escalations).padStart(5)}  ${pct(r.stackExact)}     ${pct(r.imageExact)}  ${pct(r.recall)} ` +
        `${String(r.under).padStart(8)} ${String(r.over).padStart(6)}   ${pct(r.valueErrRate)} ` +
        `${(r.valueBias >= 0 ? '+' : '') + (r.valueBias * 100).toFixed(1)}%`.padStart(8) +
        (r === best ? '   <- best on money' : '')
    );
}

console.log('\nstack-exact by height');
console.log('  window                        ' + BANDS.map((_, i) => bandName(i).padStart(8)).join(''));
for (const r of rows) {
    console.log(`  ${r.label.padEnd(28)}  ` + r.band.map((b) =>
        (b.stacks ? `${((b.exact / b.stacks) * 100).toFixed(1)}%` : '—').padStart(8)).join(''));
}

console.log(`\nRanked on VALUE error (ground-truth denominations), not chip error.` +
    `\nBest: ${best.label} at ${(best.valueErrRate * 100).toFixed(1)}% value error.` +
    `\nThis is Roboflow-only counting — confirm the winner with one real` +
    `\n\`npm run eval -- --count-mode hybrid --hybrid-min-count ${MIN_COUNT} --hybrid-max-count <n>\`` +
    `\nbefore moving the shipped default: OCR and gateway health are not modelled here.`);

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({ sha, probeConf: PROBE_CONF, confidence: CONFIDENCE, images: subset.map((c) => c.id), rows }, null, 2));
    console.log(`\nwrote ${out}`);
}
