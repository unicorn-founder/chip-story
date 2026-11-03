#!/usr/bin/env node
//
// Sweep the per-chip segmentation confidence threshold against ground truth.
//
//   npm run eval:sweep
//
// WHY THIS EXISTS. Count recall (94.7%) sits well below count precision
// (98.2%). That asymmetry is the signature of a detection threshold set too
// high: the model is being asked for near-certainty, so it declines on faint
// chips and misses them. There is precision headroom to trade for recall, and
// the only way to know the exchange rate is to measure it.
//
// EIGHT RUNS, EIGHT THRESHOLDS, NO REPEATS. Per-chip segmentation is
// deterministic given the same image and threshold — measured earlier on
// self-labelled cases, which reproduced their counts exactly across runs while
// denomination (Claude) did not. So repeats buy nothing for a counting sweep,
// and every run is better spent on another threshold.
//
// ONE FIXED SUBSET. The same case ids go through all eight runs. Comparing
// thresholds across different image sets would confound the thing being
// measured with which photos happened to be included.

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
Usage: node scripts/threshold-sweep.mjs [options]

  --base <url>        Server                 (default http://localhost:3000)
  --key <secret>      Eval key
  --images <n>        Subset size            (default 60)
  --concurrency <n>   Images in flight       (default 3)
  --thresholds <csv>  Override the 8 values
  --count-mode <mode> perStack | fullImage    (default: the pipeline's own)
  --out <path>        Write full JSON

The threshold and the counting mode are NOT independent: 0.75 was swept under
per-stack crops and does not transfer. Sweeping full-image mode is a separate
sweep, not a comparison against the numbers in docs/pipeline.md.
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const N_IMAGES = Math.max(5, Number(flag('images', '60')));
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '3')));
// 0.75 is the incumbent and sits in the middle; 0.85 is included to confirm the
// direction rather than assume it.
const THRESHOLDS = (flag('thresholds') ?? '0.85,0.75,0.65,0.55,0.50,0.45,0.40,0.35')
    .split(',').map(Number).filter((n) => n > 0 && n <= 1);

// Which counting path each run uses. Unset means the pipeline default, so an
// unflagged sweep keeps measuring the incumbent exactly as it always has.
const COUNT_MODE = flag('count-mode');
if (COUNT_MODE && !['perStack', 'fullImage'].includes(COUNT_MODE)) {
    console.error(`--count-mode must be perStack or fullImage (got "${COUNT_MODE}").`);
    process.exit(1);
}

if (!KEY) { console.error('No eval key. Set EVAL_SECRET / REVIEW_SECRET or pass --key.'); process.exit(1); }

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

// ---------------------------------------------------------------------------
// Subset: deterministic, so the sweep is reproducible and reviewable.
// ---------------------------------------------------------------------------
const all = await api('/api/eval/cases?labeled=1');
const eligible = (all.cases ?? [])
    .filter((c) => !c.ignored && (c.expectedStacks?.length ?? 0) > 0)
    .sort((a, b) => (a.id < b.id ? -1 : 1));

if (eligible.length < 5) { console.error(`Only ${eligible.length} usable labelled cases.`); process.exit(1); }

// Even stride over id order — a spread of the whole set rather than the most
// recently labelled, and identical on every invocation.
const stride = Math.max(1, Math.floor(eligible.length / Math.min(N_IMAGES, eligible.length)));
const subset = [];
for (let i = 0; i < eligible.length && subset.length < N_IMAGES; i += stride) subset.push(eligible[i]);

const expChips = subset.reduce((t, c) => t + (c.expectedTotalChips ?? 0), 0);
const shortStacks = subset.reduce((t, c) => t + (c.expectedStacks ?? []).filter((s) => s.count <= 2).length, 0);
const tallStacks = subset.reduce((t, c) => t + (c.expectedStacks ?? []).filter((s) => s.count >= 25).length, 0);
const allStacks = subset.reduce((t, c) => t + (c.expectedStacks ?? []).length, 0);

let sha = null;
try { sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}

console.log(`threshold sweep → ${BASE}`);
console.log(`  commit    ${sha ? sha.slice(0, 12) : 'unknown'}`);
console.log(`  subset    ${subset.length} of ${eligible.length} labelled images · ${expChips} chips · ${allStacks} stacks`);
console.log(`            ${shortStacks} stacks of <=2 chips · ${tallStacks} of >=25 — the two slices carrying the loss`);
console.log(`  mode      ${COUNT_MODE ?? 'pipeline default'}`);
console.log(`  runs      ${THRESHOLDS.length}: ${THRESHOLDS.join(', ')}\n`);

/** Score one threshold over the fixed subset. */
async function runThreshold(conf) {
    const { run, cases } = await api('/api/eval/runs', {
        method: 'POST',
        body: JSON.stringify({
            caseIds: subset.map((c) => c.id),
            repeats: 1,
            source: 'cli',
            gitSha: sha,
            label: `sweep conf=${conf}${COUNT_MODE ? ` ${COUNT_MODE}` : ''}`,
            notes:
                `segmentation confidence ${conf} over a fixed ${subset.length}-image subset` +
                (COUNT_MODE ? ` · countMode=${COUNT_MODE}` : ''),
        }),
    });

    // Slice tallies the aggregate does not break out, computed here from the
    // same alignment the scorer uses (equal lengths => index order).
    let shortExp = 0, shortMatched = 0, tallExp = 0, tallMatched = 0, zeroCount = 0;

    await pool(cases, CONCURRENCY, async (c) => {
        const started = Date.now();
        try {
            const pr = await fetch(`${BASE}/api/chips/count`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    imageUrl: c.imageUrl,
                    eventId: c.eventId,
                    debug: true,
                    segConfidence: conf,
                    ...(COUNT_MODE ? { countMode: COUNT_MODE } : {}),
                }),
            });
            const raw = await pr.json();
            if (!pr.ok) {
                await api('/api/eval/results', { method: 'POST', body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: 0, error: raw.error, durationMs: Date.now() - started }) });
                return;
            }
            await api('/api/eval/results', { method: 'POST', body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: 0, raw, durationMs: Date.now() - started }) });

            const exp = c.expectedStacks ?? [];
            const act = [...(raw.debug ?? [])].sort((x, y) => x.box.x - y.box.x);
            zeroCount += act.filter((s) => s.count === 0).length;
            if (exp.length === act.length) {
                exp.forEach((e, i) => {
                    const m = Math.min(e.count, act[i].count);
                    if (e.count <= 2) { shortExp += e.count; shortMatched += m; }
                    if (e.count >= 25) { tallExp += e.count; tallMatched += m; }
                });
            }
        } catch (e) {
            await api('/api/eval/results', { method: 'POST', body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: 0, error: String(e.message ?? e) }) }).catch(() => {});
        }
    });

    const { metrics } = await api(`/api/eval/runs/${run.id}?rescore=1`, { method: 'PATCH' });
    const chips = metrics.independent?.chips ?? metrics.chips;
    return {
        conf, runId: run.id, chips, metrics,
        shortRecall: shortExp ? shortMatched / shortExp : null,
        tallRecall: tallExp ? tallMatched / tallExp : null,
        zeroCount,
    };
}

const results = [];
for (const conf of THRESHOLDS) {
    process.stdout.write(`  conf=${String(conf).padEnd(5)} running ${subset.length} images… `);
    const r = await runThreshold(conf);
    results.push(r);
    console.log(`recall ${pctf(r.chips?.countRecall)}  precision ${pctf(r.chips?.countPrecision)}  e2e ${pctf(r.chips?.endToEnd)}`);
}

console.log(`
──────────────────────────────────────────────────────────────────────────────
  conf   recall  precis   under   over   zero  <=2 chips  >=25 chips   e2e
──────────────────────────────────────────────────────────────────────────────`);
for (const r of results) {
    const c = r.chips ?? {};
    console.log(
        `  ${String(r.conf).padEnd(5)}` +
        ` ${pctf(c.countRecall)} ${pctf(c.countPrecision)}` +
        ` ${String(c.under ?? '—').padStart(6)} ${String(c.over ?? '—').padStart(6)}` +
        ` ${String(r.zeroCount).padStart(6)}` +
        ` ${pctf(r.shortRecall)}     ${pctf(r.tallRecall)}` +
        `  ${pctf(c.endToEnd)}`
    );
}
console.log('──────────────────────────────────────────────────────────────────────────────');

// RANK ON ABSOLUTE ERROR, NOT END-TO-END.
//
// endToEnd = denomCorrect / EXPECTED, and matched = min(expected, actual), so an
// invented chip can never lower it — the same is true of valueAccuracy. Both are
// recall-flavoured, both rise monotonically as the threshold falls, and ranking
// on either would drive the recommendation toward zero. Measured: e2e kept
// climbing from 0.75 down to 0.40 while total chip error rose from 107 to 128.
//
// under + over is symmetric: it charges a missed chip and an invented one alike,
// which is the trade a threshold actually makes.
const absErr = (r) => (r.chips ? r.chips.under + r.chips.over : Infinity);
const base = results.find((r) => r.conf === 0.75) ?? results[0];
const best = results.reduce((a, b) => (absErr(b) < absErr(a) ? b : a), results[0]);

const line = (r, tag) =>
    `  ${tag.padEnd(15)}: recall ${pctf(r.chips?.countRecall)} · precision ${pctf(r.chips?.countPrecision)}` +
    ` · |err| ${String(absErr(r)).padStart(4)} · net ${String((r.chips.over - r.chips.under) > 0 ? '+' : '') + (r.chips.over - r.chips.under)}`;

console.log(`
${line(base, `incumbent ${base.conf}`)}
${line(best, `lowest error ${best.conf}`)}

  Ranked on total chip error (under + over), NOT end-to-end: e2e cannot see an
  invented chip, so it favours ever-lower thresholds. Net shows the direction of
  the remaining bias — negative under-counts, positive over-counts.`);

if (best.conf === base.conf) {
    console.log(`
  The incumbent already minimises chip error here. Threshold is not the lever —
  the missed chips are not ones the detector is merely unsure about, so the cheap
  explanation is ruled out and a targeted retrain is the honest next step.`);
} else {
    const dR = (best.chips.countRecall - base.chips.countRecall) * 100;
    const dP = (best.chips.countPrecision - base.chips.countPrecision) * 100;
    const dE = absErr(base) - absErr(best);
    console.log(`
  Moving ${base.conf} → ${best.conf} trades ${Math.abs(dP).toFixed(1)}pp of precision for ${dR >= 0 ? '+' : ''}${dR.toFixed(1)}pp of recall,
  cutting total chip error by ${dE} (${absErr(base)} → ${absErr(best)}).`);
}

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({
        gitSha: sha,
        subset: subset.map((c) => ({ id: c.id, label: c.label, chips: c.expectedTotalChips })),
        results: results.map((r) => ({ conf: r.conf, runId: r.runId, chips: r.chips, shortRecall: r.shortRecall, tallRecall: r.tallRecall, zeroCount: r.zeroCount })),
    }, null, 2));
    console.log(`\n  wrote ${out}\n`);
}
