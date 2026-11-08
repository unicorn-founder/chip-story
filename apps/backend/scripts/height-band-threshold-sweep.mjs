#!/usr/bin/env node
//
// Sweep a PER-BAND segmentation confidence — lower threshold only inside tall
// framing boxes — entirely offline, against an EXISTING probe cache. Zero new
// inferences if `data/hybrid-probe-cache.json` already covers the images.
//
//   npm run eval:probe:heightband -- --height-cutoff 180 --tall-conf 0.5,0.45
//
// WHY THIS EXISTS. Lowering STACK_SEG_CONFIDENCE globally was measured and
// ruled out (docs/pipeline.md): the extra recall it buys shows up as
// overcounting elsewhere, net negative on money. But that was a single global
// value tested across every stack in every photo. The apparent-size problem is
// concentrated in TALL boxes specifically — 11-20 stacks have a median
// framing-box height of ~205px in a 1600px frame, the exact regime the
// confidence sweep never isolated. This asks a narrower question: what if the
// threshold only drops inside boxes tall enough to plausibly be in that band,
// leaving every other stack at the current 0.6 optimum untouched?
//
// Box height, not the stack's own resolved count, is the conditioning
// variable — deliberately. In production you would have to decide the
// threshold BEFORE segmenting, so you cannot condition on a count you do not
// have yet. Box height comes for free from the framing pass, before any
// counting happens at all, which is why it is the only causally valid proxy
// to sweep here.
//
// Reuses the exact probe shape `scripts/hybrid-probe-sweep.mjs` introduced:
// one full-image segmentation at a low confidence (0.25), every detection
// returned with its own confidence and stack assignment, so ANY confidence —
// uniform or per-band — is a client-side filter over the same cached pass.
// Counting only: no OCR, no gateway, ground-truth denominations from
// `eval_cases` for the money weighting.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
Usage: node scripts/height-band-threshold-sweep.mjs [options]

  --base <url>         Server (only used if the cache is incomplete)
  --key <secret>       Eval key
  --cache <path>       Probe cache to read      (default data/hybrid-probe-cache.json)
  --probe-conf <n>     Floor the cache was probed at (default 0.25)
  --base-conf <n>      Confidence for NON-tall boxes (default 0.6, STACK_SEG_CONFIDENCE)
  --height-cutoffs <csv>  Box-height cutoffs in px to try (default 160,180,200,220)
  --tall-confs <csv>   Confidences to try inside tall boxes (default 0.55,0.5,0.45,0.4)
  --out <path>         Write the full result JSON

Pure offline analysis if the cache already covers the images — no inference,
no gateway. Re-running with different cutoffs/confidences is always free.
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const CACHE = resolve(BACKEND_DIR, flag('cache') ?? 'data/hybrid-probe-cache.json');
const PROBE_CONF = Number(flag('probe-conf', '0.25'));
const BASE_CONF = Number(flag('base-conf', '0.6'));
const HEIGHT_CUTOFFS = (flag('height-cutoffs') ?? '160,180,200,220').split(',').map(Number);
const TALL_CONFS = (flag('tall-confs') ?? '0.55,0.5,0.45,0.4').split(',').map(Number);

if (!KEY) { console.error('No eval key. Set EVAL_SECRET / REVIEW_SECRET or pass --key.'); process.exit(1); }
if (!existsSync(CACHE)) {
    console.error(`No cache at ${CACHE} — run scripts/hybrid-probe-sweep.mjs first to build one (same probe shape).`);
    process.exit(1);
}
if (Math.min(...TALL_CONFS, BASE_CONF) < PROBE_CONF) {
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

const cache = JSON.parse(readFileSync(CACHE, 'utf8'));
const cacheKey = (id) => `${id}@${PROBE_CONF}`;

const all = await api('/api/eval/cases?labeled=1');
const eligible = (all.cases ?? [])
    .filter((c) => !c.ignored && (c.expectedStacks?.length ?? 0) > 0)
    .filter((c) => c.expectedStacks.every((s) => s.value != null))
    .filter((c) => cache[cacheKey(c.id)]);

console.log(`height-band threshold sweep (offline, reading ${CACHE})`);
console.log(`  images        ${eligible.length} (cached at probe conf ${PROBE_CONF})`);
console.log(`  base conf     ${BASE_CONF}  (non-tall boxes, unchanged)`);
console.log(`  height cutoffs  ${HEIGHT_CUTOFFS.join(', ')} px`);
console.log(`  tall confs      ${TALL_CONFS.join(', ')}\n`);

// Pair boxes to ground truth left-to-right by x — same rule as the other probe
// scripts and eval-scoring.ts's alignStacks. A stack-count mismatch against the
// label is a framing error with no honest correspondence, so the image is
// skipped for per-stack metrics rather than guessed.
function pairs(probe, expected) {
    const order = probe.boxes.map((b, i) => i).sort((a, b) => probe.boxes[a].x - probe.boxes[b].x);
    if (order.length !== expected.length) return null;
    return order.map((si, k) => ({ si, exp: expected[k].count, value: Number(expected[k].value), boxHeight: probe.boxes[si].height }));
}

function countAt(detections, si, t) {
    return detections.filter((d) => d.stack === si && d.confidence >= t).length;
}

const BANDS = [[1, 2], [3, 5], [6, 10], [11, 20], [21, Infinity]];
const bandName = (i) => (BANDS[i][1] === Infinity ? '21+' : `${BANDS[i][0]}-${BANDS[i][1]}`);
const bandOf = (n) => BANDS.findIndex(([lo, hi]) => n >= lo && n <= hi);

/** One rule: boxes >= heightCutoff use tallConf; everything else uses BASE_CONF.
 *  heightCutoff = null means "uniform BASE_CONF everywhere" — the baseline. */
function scoreRule(heightCutoff, tallConf) {
    const band = BANDS.map(() => ({ stacks: 0, exact: 0, expChips: 0, matched: 0 }));
    let stacks = 0, exact = 0, within1 = 0, expChips = 0, over = 0, under = 0;
    let valueExp = 0, valueErr = 0, valueSigned = 0;
    let images = 0, framingSkipped = 0, imagesExact = 0, tallCount = 0;

    for (const c of eligible) {
        const probe = cache[cacheKey(c.id)];
        const paired = pairs(probe, c.expectedStacks);
        if (!paired) { framingSkipped++; continue; }
        images++;
        let imgOk = true;
        for (const { si, exp, value, boxHeight } of paired) {
            const isTall = heightCutoff != null && boxHeight >= heightCutoff;
            const t = isTall ? tallConf : BASE_CONF;
            if (isTall) tallCount++;
            const act = countAt(probe.detections, si, t);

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
        heightCutoff, tallConf, stacks, images, framingSkipped, tallCount,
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

const rows = [
    { label: `uniform ${BASE_CONF} (current default)`, ...scoreRule(null, BASE_CONF) },
    ...HEIGHT_CUTOFFS.flatMap((hc) =>
        TALL_CONFS.map((tc) => ({ label: `>=${hc}px -> ${tc}`, ...scoreRule(hc, tc) }))
    ),
];

const pct = (r) => `${(r * 100).toFixed(1)}%`.padStart(7);
const best = [...rows].sort((a, b) => a.valueErrRate - b.valueErrRate)[0];

console.log(`scored ${rows[0].images} images · ${rows[0].stacks} stacks` +
    (rows[0].framingSkipped ? ` · ${rows[0].framingSkipped} images skipped (stack count != label)` : ''));
console.log('\n  rule                    tall   stacks exact  img exact   recall    under   over   VALUE err   bias');
for (const r of rows) {
    console.log(
        `  ${r.label.padEnd(22)}  ${String(r.tallCount).padStart(5)}  ${pct(r.stackExact)}     ${pct(r.imageExact)}  ${pct(r.recall)} ` +
        `${String(r.under).padStart(8)} ${String(r.over).padStart(6)}   ${pct(r.valueErrRate)} ` +
        `${(r.valueBias >= 0 ? '+' : '') + (r.valueBias * 100).toFixed(1)}%`.padStart(8) +
        (r === best ? '   <- best on money' : '')
    );
}

console.log('\nstack-exact by height');
console.log('  rule                    ' + BANDS.map((_, i) => bandName(i).padStart(8)).join(''));
for (const r of rows) {
    console.log(`  ${r.label.padEnd(22)}  ` + r.band.map((b) =>
        (b.stacks ? `${((b.exact / b.stacks) * 100).toFixed(1)}%` : '—').padStart(8)).join(''));
}

console.log(`\nRanked on VALUE error (ground-truth denominations), not chip error.` +
    `\nBest: ${best.label} at ${(best.valueErrRate * 100).toFixed(1)}% value error.` +
    `\nRoboflow-only counting, client-side confidence filter — the probe's own caveat` +
    `\napplies: filtering at conf X offline is not guaranteed identical to requesting X` +
    `\nfrom Roboflow directly (server-side NMS runs over a larger candidate set at 0.25).` +
    `\nConfirm the winner with a real per-band implementation before shipping.`);

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({ probeConf: PROBE_CONF, baseConf: BASE_CONF, images: eligible.map((c) => c.id), rows }, null, 2));
    console.log(`\nwrote ${out}`);
}
