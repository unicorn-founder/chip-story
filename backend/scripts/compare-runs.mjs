#!/usr/bin/env node
//
// Compare two eval runs on the images they share.
//
//   npm run eval:compare -- --a "post-OCR-restore baseline" --b "v51 baseline"
//
// Built for model A/Bs. A retrain that improves the slice it targeted while
// quietly regressing everything else looks fine in a headline and is a
// regression in fact — v50 gained 12pp on 1-2 chip stacks and lost 6.4pp on 3-5,
// for a net 127 more chips wrong. Only a paired, per-slice comparison shows that.
//
// STRICTLY PAIRED. Only cases present and alignable in BOTH runs are counted, so
// a difference can never come from one run having scored a different set of
// images. That matters when the labelled set grows between runs.
//
// Reports the direction of every change, not just the totals: a model can shed
// invented chips and miss more real ones and end up "about the same" on paper
// while being materially worse for a product that reports a value.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require_ = createRequire(resolve(BACKEND_DIR, 'package.json'));
const { createClient } = require_('@supabase/supabase-js');

function env(key) {
    for (const name of ['.env.local', '.env']) {
        const p = resolve(BACKEND_DIR, name);
        if (!existsSync(p)) continue;
        const m = readFileSync(p, 'utf8').match(new RegExp(`^${key}=(.*)$`, 'm'));
        if (m) {
            let v = m[1].trim();
            const q = v[0];
            if ((q === '"' || q === "'") && v.length > 1 && v.endsWith(q)) v = v.slice(1, -1);
            return v;
        }
    }
    return process.env[key];
}

const argv = process.argv.slice(2);
const flag = (n, d = null) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

if (argv.includes('--help') || !flag('a') || !flag('b')) {
    console.log(`
Usage: node scripts/compare-runs.mjs --a <run> --b <run>

  --a <label|id>   baseline run (the one you are comparing against)
  --b <label|id>   candidate run
  --out <path>     write the full JSON
  --list           show recent runs and exit

Matches on run label (most recent wins) or exact run id.
`);
    if (!argv.includes('--list')) process.exit(argv.includes('--help') ? 0 : 1);
}

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
});

const { data: runs } = await db
    .from('eval_runs')
    .select('id,label,started_at,git_sha')
    .order('started_at', { ascending: false })
    .limit(50);

if (argv.includes('--list')) {
    console.log('\nrecent runs:\n');
    for (const r of runs) console.log(`  ${r.started_at.slice(0, 19)}  ${(r.label ?? '—').padEnd(34)} ${r.id}`);
    console.log('');
    process.exit(0);
}

const pick = (key) => runs.find((r) => r.id === key) ?? runs.find((r) => r.label === key);
const runA = pick(flag('a'));
const runB = pick(flag('b'));
if (!runA || !runB) {
    console.error(`Could not find ${!runA ? `--a "${flag('a')}"` : `--b "${flag('b')}"`}. Try --list.`);
    process.exit(1);
}

const { data: cases } = await db
    .from('eval_cases')
    .select('id,label,expected_stacks,labeled_at,ignored_at');
const byCase = new Map(cases.map((c) => [c.id, c]));

/** Per-case chip tallies for one run, keyed by case id. Only labelled, active,
 *  length-aligned cases — a framing mismatch has no per-stack pairing and would
 *  otherwise contribute noise attributable to neither model. */
async function tally(run) {
    const { data: rows } = await db.from('eval_results').select('case_id,raw').eq('run_id', run.id);
    const out = new Map();
    for (const x of rows) {
        const c = byCase.get(x.case_id);
        if (!c || !c.labeled_at || c.ignored_at || !x.raw?.debug) continue;
        const E = c.expected_stacks ?? [];
        const A = [...x.raw.debug].sort((p, q) => p.box.x - q.box.x);
        if (!E.length || E.length !== A.length) continue;
        const t = { exp: 0, det: 0, mat: 0, under: 0, over: 0, zero: 0, valExp: 0, valErr: 0, buckets: {} };
        E.forEach((e, i) => {
            const a = A[i];
            const m = Math.min(e.count, a.count);
            t.exp += e.count; t.det += a.count; t.mat += m;
            t.under += e.count - m; t.over += Math.max(0, a.count - e.count);
            if (a.count === 0 && e.count > 0) t.zero++;
            const v = e.value ?? 0;
            t.valExp += v * e.count;
            t.valErr += Math.abs((a.value ?? 0) * a.count - v * e.count);
            const k = e.count <= 2 ? '1–2' : e.count <= 5 ? '3–5' : e.count <= 10 ? '6–10' : e.count <= 20 ? '11–20' : '21+';
            (t.buckets[k] ??= { e: 0, m: 0 }).e += e.count;
            t.buckets[k].m += m;
        });
        out.set(x.case_id, t);
    }
    return out;
}

const A = await tally(runA);
const B = await tally(runB);
const shared = [...A.keys()].filter((id) => B.has(id));

if (!shared.length) {
    console.error('No images in common between those runs.');
    process.exit(1);
}

const BUCKETS = ['1–2', '3–5', '6–10', '11–20', '21+'];
function sum(map) {
    const s = { exp: 0, det: 0, mat: 0, under: 0, over: 0, zero: 0, valExp: 0, valErr: 0, buckets: {} };
    for (const id of shared) {
        const t = map.get(id);
        for (const k of ['exp', 'det', 'mat', 'under', 'over', 'zero', 'valExp', 'valErr']) s[k] += t[k];
        for (const b of BUCKETS) {
            if (!t.buckets[b]) continue;
            (s.buckets[b] ??= { e: 0, m: 0 }).e += t.buckets[b].e;
            s.buckets[b].m += t.buckets[b].m;
        }
    }
    return s;
}
const a = sum(A);
const b = sum(B);

const pc = (x) => (x == null || !isFinite(x) ? '   —  ' : `${(x * 100).toFixed(1)}%`.padStart(6));
/** Delta in percentage points, B − A. `higherBetter` only controls the colour —
 *  the number always reads B − A, so the sign never disagrees with the verdict
 *  line. (An earlier version swapped the operands to flip the colour and printed
 *  value error with the wrong sign.) */
const dpp = (x, y, higherBetter = true) => {
    const v = (y - x) * 100;
    const s = `${v > 0 ? '+' : ''}${v.toFixed(2)}pp`;
    if (Math.abs(v) <= 0.05) return s;
    const good = higherBetter ? v > 0 : v < 0;
    return good ? `\x1b[32m${s}\x1b[0m` : `\x1b[31m${s}\x1b[0m`;
};
const dn = (x, y, lowerBetter = true) => {
    const v = y - x;
    const s = `${v > 0 ? '+' : ''}${v}`;
    const good = lowerBetter ? v < 0 : v > 0;
    return v === 0 ? s : good ? `\x1b[32m${s}\x1b[0m` : `\x1b[31m${s}\x1b[0m`;
};

console.log(`
  A  ${runA.label ?? runA.id}   ${runA.started_at.slice(0, 19)}${runA.git_sha ? `  ${runA.git_sha.slice(0, 7)}` : ''}
  B  ${runB.label ?? runB.id}   ${runB.started_at.slice(0, 19)}${runB.git_sha ? `  ${runB.git_sha.slice(0, 7)}` : ''}

  paired on ${shared.length} images · ${a.exp} chips
  ${'─'.repeat(58)}
  metric                    A          B        delta
  count recall          ${pc(a.mat / a.exp)}     ${pc(b.mat / b.exp)}    ${dpp(a.mat / a.exp, b.mat / b.exp)}
  count precision       ${pc(a.mat / a.det)}     ${pc(b.mat / b.det)}    ${dpp(a.mat / a.det, b.mat / b.det)}
  chips missed          ${String(a.under).padStart(6)}     ${String(b.under).padStart(6)}    ${dn(a.under, b.under)}
  chips invented        ${String(a.over).padStart(6)}     ${String(b.over).padStart(6)}    ${dn(a.over, b.over)}
  TOTAL chip error      ${String(a.under + a.over).padStart(6)}     ${String(b.under + b.over).padStart(6)}    ${dn(a.under + a.over, b.under + b.over)}
  zero-chip stacks      ${String(a.zero).padStart(6)}     ${String(b.zero).padStart(6)}    ${dn(a.zero, b.zero)}
  value error           ${pc(a.valErr / a.valExp)}     ${pc(b.valErr / b.valExp)}    ${dpp(a.valErr / a.valExp, b.valErr / b.valExp, false)}

  recall by stack height`);
for (const k of BUCKETS) {
    if (!a.buckets[k] || !b.buckets[k]) continue;
    const ra = a.buckets[k].m / a.buckets[k].e;
    const rb = b.buckets[k].m / b.buckets[k].e;
    console.log(`    ${k.padEnd(8)}(${String(a.buckets[k].e).padStart(4)} chips) ${pc(ra)}     ${pc(rb)}    ${dpp(ra, rb)}`);
}

let better = 0, worse = 0, same = 0;
for (const id of shared) {
    const ea = A.get(id).under + A.get(id).over;
    const eb = B.get(id).under + B.get(id).over;
    if (eb < ea) better++; else if (eb > ea) worse++; else same++;
}
console.log(`
  paired per-image: ${better} improved · ${worse} regressed · ${same} unchanged`);

// A retrain that moves one slice and costs more elsewhere is the failure mode
// this script exists to catch, so say it outright rather than leaving it in the
// table.
const netChips = (b.under + b.over) - (a.under + a.over);
const netValue = (b.valErr / b.valExp) - (a.valErr / a.valExp);
console.log(`
  VERDICT  ${
    netChips < 0 && netValue < 0 ? '\x1b[32mB is better on both chip error and value error.\x1b[0m'
    : netChips > 0 && netValue > 0 ? '\x1b[31mB is worse on both chip error and value error.\x1b[0m'
    : 'mixed — B wins on one of chip error / value error and loses the other.'
  }
           ${netChips > 0 ? '+' : ''}${netChips} chips wrong, value error ${netValue > 0 ? '+' : ''}${(netValue * 100).toFixed(2)}pp.
           Note both models were run at whatever threshold was live for each; a
           more conservative model wants a lower one, so a loss here is not yet
           proof of a worse model. Sweep before concluding.
`);

const out = flag('out');
if (out) {
    writeFileSync(out, JSON.stringify({
        a: { id: runA.id, label: runA.label }, b: { id: runB.id, label: runB.label },
        pairedImages: shared.length, totals: { a, b }, perImage: { better, worse, same },
    }, null, 2));
    console.log(`  wrote ${out}\n`);
}
