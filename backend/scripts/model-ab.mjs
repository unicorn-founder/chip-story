#!/usr/bin/env node
//
// A/B the model that reads chip faces, over one fixed set of images.
//
//   node scripts/model-ab.mjs
//   node scripts/model-ab.mjs --models anthropic/claude-sonnet-4.6,anthropic/claude-opus-5
//   node scripts/model-ab.mjs --failures 40 --controls 25 --repeats 2
//
// WHY THIS EXISTS. Denomination is ~77% of end-to-end chip loss, and measured
// over the 63 hardest images the misreads are overwhelmingly DIGIT-COUNT
// errors, not failures to see the digits: 9 of 33 were "5,000" read as 500, and
// about two thirds are a factor of ten or five out. That is a perception
// problem, and image resolution is the axis the candidate models differ on most
// (Sonnet 4.6 caps images at 1568px on the long edge; the Claude 5 models take
// 2576px). So the swap is worth measuring rather than reasoning about.
//
// THE SET IS DELIBERATELY MIXED — failures AND controls. Scoring only the cases
// that already fail can show a gain but is structurally incapable of showing a
// regression, and breaking cases that used to pass is exactly how the previous
// attempt at improving this signal lost 1.3pp. `--controls` samples cases whose
// denomination was fully correct in the baseline run; if the new model breaks
// those, this is where it shows up.
//
// SAME CASE IDS THROUGH EVERY ARM. Comparing models over different images would
// confound the model with which photos happened to be included.
//
// REPEATS MATTER HERE, unlike the segmentation sweep. Segmentation is
// deterministic given an image and threshold; the face read is not. A prior
// single-repeat run moved the OCR tier's volume by 15 stacks with no causal
// change, so treat a single repeat as unfalsifiable and use --repeats 2+ before
// believing a small delta.

import { execSync } from 'node:child_process';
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

if (argv.includes('--help')) {
    console.log(`
Usage: node scripts/model-ab.mjs [options]

  --base <url>         Server                    (default http://localhost:3000)
  --key <secret>       Eval key
  --models <csv>       Gateway ids to compare    (default sonnet-4.6 vs sonnet-5)
  --failures <n>       Cases that failed denom   (default 35)
  --controls <n>       Cases that passed denom   (default 25)
  --baseline-run <id>  Run used to classify      (default: latest finished)
  --repeats <n>        Repeats per arm           (default 1 — see header)
  --concurrency <n>    Images in flight          (default 3)
  --out <path>         Write full JSON
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const MODELS = (flag('models') ?? 'anthropic/claude-sonnet-4.6,anthropic/claude-sonnet-5')
    .split(',').map((s) => s.trim()).filter(Boolean);
const N_FAIL = Math.max(0, Number(flag('failures', '35')));
const N_CTRL = Math.max(0, Number(flag('controls', '25')));
const REPEATS = Math.max(1, Number(flag('repeats', '1')));
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '3')));

if (!KEY) { console.error('No eval key. Set EVAL_SECRET / REVIEW_SECRET or pass --key.'); process.exit(1); }
if (MODELS.length < 2) { console.error('Need at least two --models to compare.'); process.exit(1); }

/** Label prefix for runs this script creates, so it never uses one as a baseline. */
const AB_LABEL_PREFIX = 'model A/B · ';

async function api(path, init = {}) {
    const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'x-eval-key': KEY, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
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
        while (true) { const i = next++; if (i >= items.length) return; out[i] = await worker(items[i], i); }
    }));
    return out;
}

const pctf = (r) => (r == null ? '   —  ' : `${(r * 100).toFixed(1)}%`.padStart(6));

/**
 * How a misread is wrong, which is the whole hypothesis. A model with more
 * pixels on the digits should move `x10` and `x5` specifically; a model that is
 * simply better at reading blurred faces moves `other`.
 */
function errorShape(read, truth) {
    if (read == null || truth == null) return 'unreadable';
    if (read === truth) return null;
    if (read === truth * 10 || read * 10 === truth) return 'x10';
    if (read === truth * 5 || read * 5 === truth) return 'x5';
    return 'other';
}

// ---------------------------------------------------------------------------
// Build the fixed, mixed case set from a baseline run's per-case scores.
// ---------------------------------------------------------------------------
const runsResp = await api('/api/eval/runs');
// Exclude this script's own runs. Without that, the second invocation picks the
// first invocation's 4-image arm as its baseline and silently scores 4 images
// while reporting that it honoured --failures/--controls.
const finished = (runsResp.runs ?? [])
    .filter((r) => r.finishedAt)
    .filter((r) => !String(r.label ?? '').startsWith(AB_LABEL_PREFIX));
// Widest recent run wins: classification quality is bounded by how many cases
// the baseline actually scored, and a sweep arm over 60 images is a worse
// classifier than a full run over 258.
const baselineRun = flag('baseline-run')
    ? finished.find((r) => r.id === flag('baseline-run')) ?? { id: flag('baseline-run'), caseCount: null }
    : finished.slice(0, 12).sort((a, b) => (b.caseCount ?? 0) - (a.caseCount ?? 0))[0];
const baselineId = baselineRun?.id;
if (!baselineId) { console.error('No finished eval run to classify cases from. Run `npm run eval` first.'); process.exit(1); }

// NB: /api/eval/results/{id} takes a RESULT id and returns a single row —
// the per-run list lives on the run resource.
const baseline = await api(`/api/eval/runs/${baselineId}`);
const rows = baseline.results ?? [];
if (!rows.length) { console.error(`Baseline run ${baselineId} has no results.`); process.exit(1); }

const denomOf = (r) => {
    const d = r.score?.denomination;
    if (!d) return null;
    const scored = Number(d.stacksScored ?? 0);
    const exact = Number(d.stacksExact ?? 0);
    return scored > 0 ? { scored, exact } : null;
};

const failedIds = [], passedIds = [];
for (const r of rows) {
    if (!r.ok || r.ignored || !r.labeled) continue;
    const d = denomOf(r);
    if (!d) continue;
    (d.exact < d.scored ? failedIds : passedIds).push(r.caseId);
}

// Even stride over id order rather than the head of the list — a spread of the
// whole population, and identical on every invocation.
const strided = (ids, n) => {
    const sorted = [...new Set(ids)].filter(Boolean).sort();
    if (!n || !sorted.length) return [];
    const stride = Math.max(1, Math.floor(sorted.length / Math.min(n, sorted.length)));
    const out = [];
    for (let i = 0; i < sorted.length && out.length < n; i += stride) out.push(sorted[i]);
    return out;
};

const failSet = strided(failedIds, N_FAIL);
const ctrlSet = strided(passedIds, N_CTRL);
const caseIds = [...failSet, ...ctrlSet];
const isControl = new Set(ctrlSet);

if (!caseIds.length) { console.error('Selected no cases — check --failures / --controls.'); process.exit(1); }
// Loud, because silently scoring a handful of images while printing the numbers
// as though the full set ran is the failure mode that wastes a whole run.
if (failSet.length < N_FAIL || ctrlSet.length < N_CTRL) {
    console.warn(
        `  ! asked for ${N_FAIL} failures + ${N_CTRL} controls, got ${failSet.length} + ${ctrlSet.length}.\n` +
        `    Baseline ${baselineId} scored ${rows.length} results (${failedIds.length} fail / ${passedIds.length} pass).\n` +
        `    Pick a wider baseline with --baseline-run, or lower the counts.\n`
    );
}

const allCases = await api('/api/eval/cases?labeled=1');
const byId = new Map((allCases.cases ?? []).map((c) => [c.id, c]));

let sha = null;
try { sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}

console.log(`model A/B → ${BASE}`);
console.log(`  commit    ${sha ? sha.slice(0, 12) : 'unknown'}`);
console.log(`  baseline  ${baselineId} (used only to classify cases)`);
console.log(`  set       ${caseIds.length} images — ${failSet.length} that failed denomination, ${ctrlSet.length} that passed`);
console.log(`            the controls are the half that can show a REGRESSION`);
console.log(`  arms      ${MODELS.join('  vs  ')}`);
console.log(`  repeats   ${REPEATS}${REPEATS === 1 ? '   (single repeat — no stability signal; see header)' : ''}\n`);

/** Score one model over the fixed set. */
async function runModel(model) {
    const { run, cases } = await api('/api/eval/runs', {
        method: 'POST',
        body: JSON.stringify({
            caseIds,
            repeats: REPEATS,
            source: 'cli',
            gitSha: sha,
            label: `${AB_LABEL_PREFIX}${model}`,
            notes: `labelModel=${model} over a fixed ${caseIds.length}-image set (${failSet.length} denom-fail + ${ctrlSet.length} control)`,
        }),
    });

    const shapes = { x10: 0, x5: 0, other: 0, unreadable: 0 };
    let ctrlStacks = 0, ctrlExact = 0, failStacks = 0, failExact = 0;
    let ocrFailed = 0, durationTotal = 0;

    await pool(cases, CONCURRENCY, async (c) => {
        for (let repeat = 0; repeat < REPEATS; repeat++) {
            const started = Date.now();
            try {
                const pr = await fetch(`${BASE}/api/chips/count`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ imageUrl: c.imageUrl, eventId: c.eventId, debug: true, labelModel: model }),
                });
                const raw = await pr.json();
                const durationMs = Date.now() - started;
                durationTotal += durationMs;
                if (!pr.ok) {
                    await api('/api/eval/results', { method: 'POST', body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: repeat, error: raw.error, durationMs }) });
                    continue;
                }
                await api('/api/eval/results', { method: 'POST', body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: repeat, raw, durationMs }) });

                ocrFailed += Number(raw.ocr?.failed ?? 0);

                // Per-stack denomination, aligned the way the scorer aligns:
                // only when the stack counts match, so a framing difference is
                // never scored as a denomination difference.
                const exp = byId.get(c.id)?.expectedStacks ?? [];
                const act = [...(raw.debug ?? [])].sort((x, y) => x.box.x - y.box.x);
                if (exp.length !== act.length) continue;
                exp.forEach((e, i) => {
                    const ok = Number(e.value) === Number(act[i].value);
                    if (isControl.has(c.id)) { ctrlStacks++; if (ok) ctrlExact++; }
                    else { failStacks++; if (ok) failExact++; }
                    if (!ok) {
                        const shape = errorShape(act[i].rawValue ?? null, Number(e.value));
                        if (shape) shapes[shape]++;
                    }
                });
            } catch (e) {
                await api('/api/eval/results', { method: 'POST', body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: repeat, error: String(e.message ?? e) }) }).catch(() => {});
            }
        }
    });

    const { metrics } = await api(`/api/eval/runs/${run.id}?rescore=1`, { method: 'PATCH' });
    return {
        model, runId: run.id, metrics, shapes, ocrFailed,
        avgMs: Math.round(durationTotal / Math.max(1, cases.length * REPEATS)),
        ctrl: ctrlStacks ? ctrlExact / ctrlStacks : null,
        fail: failStacks ? failExact / failStacks : null,
        ctrlStacks, failStacks,
    };
}

const results = [];
for (const model of MODELS) {
    process.stdout.write(`  ${model.padEnd(30)} running ${caseIds.length} images × ${REPEATS}… `);
    const r = await runModel(model);
    results.push(r);
    const chips = r.metrics?.independent?.chips ?? r.metrics?.chips;
    console.log(`denom ${pctf(chips?.denomGivenCounted)}  e2e ${pctf(chips?.endToEnd)}  ${r.avgMs}ms/img`);
    if (r.ocrFailed > 0) console.log(`     ! ${r.ocrFailed} OCR calls FAILED — gateway problem, this arm is not comparable`);
}

console.log(`
──────────────────────────────────────────────────────────────────────────────
  model                          denom   e2e    ctrl    fail   x10  x5  other
──────────────────────────────────────────────────────────────────────────────`);
for (const r of results) {
    const chips = r.metrics?.independent?.chips ?? r.metrics?.chips;
    console.log(
        `  ${r.model.padEnd(29)}` +
        `${pctf(chips?.denomGivenCounted)} ${pctf(chips?.endToEnd)} ` +
        `${pctf(r.ctrl)} ${pctf(r.fail)}  ` +
        `${String(r.shapes.x10).padStart(3)} ${String(r.shapes.x5).padStart(3)} ${String(r.shapes.other).padStart(5)}`
    );
}

const [a, ...rest] = results;
console.log(`
  ctrl = denomination on stacks from images that PASSED in the baseline.
         A drop here is a regression and outweighs a gain in the fail column.
  x10/x5 = misreads off by exactly that factor — the digit-count errors this
         swap is meant to fix. Watch these, not just the headline.`);

for (const r of rest) {
    const ac = a.metrics?.independent?.chips ?? a.metrics?.chips;
    const rc = r.metrics?.independent?.chips ?? r.metrics?.chips;
    const dDenom = (rc?.denomGivenCounted ?? 0) - (ac?.denomGivenCounted ?? 0);
    const dCtrl = (r.ctrl ?? 0) - (a.ctrl ?? 0);
    const dX10 = r.shapes.x10 - a.shapes.x10;
    console.log(`\n  ${r.model} vs ${a.model}:`);
    console.log(`    denomination  ${dDenom >= 0 ? '+' : ''}${(dDenom * 100).toFixed(1)}pp`);
    console.log(`    controls      ${dCtrl >= 0 ? '+' : ''}${(dCtrl * 100).toFixed(1)}pp   ${dCtrl < 0 ? '<-- REGRESSION on cases that used to pass' : ''}`);
    console.log(`    x10 misreads  ${dX10 >= 0 ? '+' : ''}${dX10}`);
    console.log(`    latency       ${a.avgMs}ms -> ${r.avgMs}ms/img`);
}

if (REPEATS === 1) {
    console.log(`
  Single repeat: a prior run moved OCR tier volume by 15 stacks with NO causal
  change, so the noise floor is comparable to the effects here. Re-run with
  --repeats 3 before acting on anything small.`);
}

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({ baselineId, caseIds, failSet, ctrlSet, models: MODELS, repeats: REPEATS, results }, null, 2));
    console.log(`\n  wrote ${out}`);
}
console.log();
