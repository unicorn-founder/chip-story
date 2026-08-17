#!/usr/bin/env node
//
// Evaluate the STRICT FRAMING decision — the gate the public API applies before
// it will count anything.
//
//   npm run eval:framing
//
// This is a binary classifier, not a counting task, so it gets its own script
// and its own metrics. Two populations, both drawn from the eval set:
//
//   EXPECT REJECT  cases ignored with reason `illegal_layout` — an operator
//                  looked at them and said this is not a single row of
//                  side-by-side stacks. The API is supposed to refuse these.
//   EXPECT ACCEPT  cases that are labelled and not ignored. Somebody counted
//                  them, so refusing one means the API turns away a photo a
//                  human considers perfectly countable.
//
// Everything else is excluded: `unreadable` and `not_chip_photo` carry no
// expectation either way, and unlabelled cases have not been judged at all.
//
// The two errors are not equally bad and are reported separately:
//   a MISSED REJECTION is the API confidently counting a photo it should have
//   refused — a wrong number presented as fact;
//   a FALSE REJECTION is a usable photo turned away — friction, not fiction.
//
// Cost: one framing inference per image. No segmentation, no OCR.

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
Usage: node scripts/framing-check.mjs [options]

Measures the strict framing gate against operator judgement.

  --base <url>       Server                (default http://localhost:3000)
  --key <secret>     Eval key              (default $EVAL_KEY / $EVAL_SECRET / $REVIEW_SECRET)
  --concurrency <n>  Images in flight      (default 4)
  --limit <n>        Cap each population    (default all)
  --no-auto-fit      Judge the UNPADDED frame, as the gate did before
                     2026-08-17. The pad is what this arm isolates: run
                     with and without to attribute a change to it, since
                     the illegal population has grown and the figures in
                     pipeline.md are not a comparable baseline.
  --out <path>       Write full JSON results
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '4')));
const LIMIT = flag('limit') ? Number(flag('limit')) : Infinity;
const AUTO_FIT = !argv.includes('--no-auto-fit');

if (!KEY) {
    console.error('No eval key. Pass --key or set EVAL_KEY / EVAL_SECRET / REVIEW_SECRET.');
    process.exit(1);
}

async function api(path, init = {}) {
    const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'x-eval-key': KEY, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
    const text = await res.text();
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch { body = { error: text.slice(0, 300) }; }
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status} on ${path}`);
    return body;
}

async function pool(items, limit, worker) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (true) {
                const i = next++;
                if (i >= items.length) return;
                out[i] = await worker(items[i], i);
            }
        })
    );
    return out;
}

const pctf = (r) => (r == null ? '   —  ' : `${(r * 100).toFixed(1)}%`.padStart(6));

let sha = null;
try { sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}

console.log(`framing gate → ${BASE}`);
console.log(`  commit    ${sha ? sha.slice(0, 12) : 'unknown'}\n`);

const [ignored, active] = await Promise.all([
    api('/api/eval/cases?ignored=only'),
    api('/api/eval/cases?labeled=1'),
]);

const expectReject = (ignored.cases ?? []).filter((c) => c.ignoreReason === 'illegal_layout').slice(0, LIMIT);
const expectAccept = (active.cases ?? []).slice(0, LIMIT);

if (!expectReject.length && !expectAccept.length) {
    console.error('Nothing to evaluate. Mark some cases `illegal_layout`, or label some images.');
    process.exit(1);
}

console.log(`  expect REJECT  ${expectReject.length}  (ignored as illegal_layout)`);
console.log(`  expect ACCEPT  ${expectAccept.length}  (labelled, not ignored)\n`);

const jobs = [
    ...expectReject.map((c) => ({ c, expect: 'reject' })),
    ...expectAccept.map((c) => ({ c, expect: 'accept' })),
];

const results = await pool(jobs, CONCURRENCY, async ({ c, expect }) => {
    try {
        const r = await api('/api/eval/framing', {
            method: 'POST',
            body: JSON.stringify({ imageUrl: c.imageUrl, autoFit: AUTO_FIT }),
        });
        const got = r.valid ? 'accept' : 'reject';
        const ok = got === expect;
        if (!ok) {
            const kind = expect === 'reject' ? 'MISSED REJECTION' : 'FALSE REJECTION ';
            console.log(`  ${kind}  ${(c.label ?? c.id).slice(0, 40).padEnd(40)} stacks=${r.stackCount}${r.reason ? ` · ${r.reason.slice(0, 50)}` : ''}`);
        }
        return { id: c.id, label: c.label, expect, got, ok, stackCount: r.stackCount, reason: r.reason };
    } catch (e) {
        console.log(`  ERROR             ${(c.label ?? c.id).slice(0, 40)} — ${e.message}`);
        return { id: c.id, label: c.label, expect, got: 'error', ok: false, error: String(e.message ?? e) };
    }
});

const ok = results.filter((r) => r.got !== 'error');
const errored = results.length - ok.length;

// Confusion matrix on the REJECT decision.
const truePos = ok.filter((r) => r.expect === 'reject' && r.got === 'reject').length;   // correctly refused
const falseNeg = ok.filter((r) => r.expect === 'reject' && r.got === 'accept').length;  // missed rejection
const trueNeg = ok.filter((r) => r.expect === 'accept' && r.got === 'accept').length;   // correctly allowed
const falsePos = ok.filter((r) => r.expect === 'accept' && r.got === 'reject').length;  // false rejection

const recall = truePos + falseNeg > 0 ? truePos / (truePos + falseNeg) : null;
const precision = truePos + falsePos > 0 ? truePos / (truePos + falsePos) : null;
const specificity = trueNeg + falsePos > 0 ? trueNeg / (trueNeg + falsePos) : null;

// Which rule fired on the rejections it did make — says whether the gate is
// working for the intended reason or tripping on stack count alone.
const byReason = {};
for (const r of ok) {
    if (r.got !== 'reject' || !r.reason) continue;
    const k = r.reason.slice(0, 60);
    byReason[k] = (byReason[k] ?? 0) + 1;
}

console.log(`
─────────────────────────────────────────────────────────────
  ${ok.length} images checked${errored ? ` · ${errored} errored` : ''}

                        rejected   accepted
  should reject   ${String(truePos).padStart(8)}   ${String(falseNeg).padStart(8)}   ← ${falseNeg} MISSED
  should accept   ${String(falsePos).padStart(8)}   ${String(trueNeg).padStart(8)}   ← ${falsePos} turned away

  Rejection recall     ${pctf(recall)}   of illegal layouts, how many were refused
  Rejection precision  ${pctf(precision)}   of refusals, how many were really illegal
  Accept specificity   ${pctf(specificity)}   of good photos, how many got through

  MISSED REJECTIONS    ${String(falseNeg).padStart(6)}   the API would count these and present a number as fact
  FALSE REJECTIONS     ${String(falsePos).padStart(6)}   usable photos turned away — friction, not fiction
─────────────────────────────────────────────────────────────`);

if (Object.keys(byReason).length) {
    console.log('\n  rejections by rule:');
    for (const [k, n] of Object.entries(byReason).sort((a, b) => b[1] - a[1])) {
        console.log(`    ${String(n).padStart(4)}  ${k}`);
    }
}

console.log(
    falseNeg > 0
        ? `\n  ${falseNeg} photo(s) the gate should have refused would be counted anyway. That is the\n  failure that reaches a user as a confident wrong total.\n`
        : '\n  No missed rejections: every layout an operator called illegal was refused.\n'
);

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({ gitSha: sha, matrix: { truePos, falseNeg, trueNeg, falsePos }, results }, null, 2));
    console.log(`  wrote ${out}\n`);
}

process.exit(falseNeg > 0 || errored > 0 ? 1 : 0);
