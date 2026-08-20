#!/usr/bin/env node
//
// Sweep STACK_SEG_OVERLAP — the last constant in count-pipeline.ts that has
// never been measured — without paying one inference per threshold.
//
//   node scripts/overlap-sweep.mjs                       # full labelled set
//   node scripts/overlap-sweep.mjs --limit 60            # quick look
//   node scripts/overlap-sweep.mjs --thresholds 0.80,0.84,0.88
//
// WHY IT IS NOT LIKE THE CONFIDENCE SWEEP. `eval:probe` sweeps confidence from a
// single pass because every detection above 0.25 comes back with its score and
// the filter is a comparison. NMS is different: it runs SERVER-SIDE at Roboflow
// and the suppressed boxes are simply absent from the response, so no amount of
// local filtering recovers them.
//
// The way round it is to ask for the candidate set with suppression almost off
// (`overlap` 0.99) and re-run NMS here, at every threshold, from the geometry.
// One inference per image sweeps the whole curve — and unlike buying a real run
// per value, it can sweep in 0.01 steps, which matters because the interesting
// region is narrow: 0.80 gives 206 undercounted chips and 77 over, 0.90 gives 73
// under and 1,260 over. The cliff is somewhere in between.
//
// THE REPLAY IS VALIDATED, NOT ASSUMED. Local NMS is only useful if it matches
// Roboflow's. Two real runs exist at known thresholds — f370d26e at 0.8 and
// a44d809c at 0.9 — so `--validate` replays both and reports how closely the
// reconstructed per-stack counts match the stored ones. Treat a sweep whose
// validation is poor as a description of this script's NMS, not the model's.
//
// Roboflow-only: no gateway spend, so it cannot be poisoned by an outage.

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
const has = (n) => argv.includes(`--${n}`);
const flag = (n, d = null) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const LIMIT = flag('limit') ? Number(flag('limit')) : Infinity;
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '4')));
const OUT = flag('out');
const VALIDATE = has('validate');
/** The probe fetch itself: suppression as close to off as the API allows, so the
 *  candidate set is complete and every threshold below it is reconstructable. */
const FETCH_OVERLAP = Number(flag('fetch-overlap', '0.99'));
/** Confidence is held at the shipped value; this sweep is about NMS alone.
 *  One variable per run — the rule this document learned the hard way. */
const CONFIDENCE = Number(flag('confidence', '0.6'));
const THRESHOLDS = (flag('thresholds') ?? '0.70,0.75,0.78,0.80,0.82,0.84,0.86,0.88,0.90')
    .split(',').map(Number).filter((n) => n > 0 && n <= 1);

if (!KEY) { console.error('No eval key. Pass --key or set EVAL_KEY / EVAL_SECRET / REVIEW_SECRET.'); process.exit(1); }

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

/** IoU of two axis-aligned boxes given centre + size. */
function iou(a, b) {
    const ax1 = a.cx - a.w / 2, ax2 = a.cx + a.w / 2, ay1 = a.cy - a.h / 2, ay2 = a.cy + a.h / 2;
    const bx1 = b.cx - b.w / 2, bx2 = b.cx + b.w / 2, by1 = b.cy - b.h / 2, by2 = b.cy + b.h / 2;
    const iw = Math.min(ax2, bx2) - Math.max(ax1, bx1);
    const ih = Math.min(ay2, by2) - Math.max(ay1, by1);
    if (iw <= 0 || ih <= 0) return 0;
    const inter = iw * ih;
    const union = a.w * a.h + b.w * b.h - inter;
    return union > 0 ? inter / union : 0;
}

/**
 * Greedy NMS, the standard formulation: take detections by descending
 * confidence, keep each one, and suppress any later box overlapping it by more
 * than the threshold. Applied per stack, because that is the unit being counted
 * and two chips in DIFFERENT stacks never suppress each other.
 */
function nms(dets, threshold) {
    const kept = [];
    for (const d of [...dets].sort((x, y) => y.confidence - x.confidence)) {
        if (kept.every((k) => iou(k, d) <= threshold)) kept.push(d);
    }
    return kept;
}

/** Counts per stack index after NMS at `threshold` and the confidence filter. */
function countsAt(detections, threshold, minConf) {
    const byStack = new Map();
    for (const d of detections) {
        if (d.stack == null || d.stack < 0) continue;
        if (d.confidence < minConf) continue;
        byStack.set(d.stack, [...(byStack.get(d.stack) ?? []), d]);
    }
    const out = new Map();
    for (const [stack, dets] of byStack) out.set(stack, nms(dets, threshold).length);
    return out;
}

async function pool(items, limit, worker) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, async () => {
        while (true) {
            const i = next++;
            if (i >= items.length) return;
            out[i] = await worker(items[i], i);
        }
    }));
    return out;
}

// ---- gather cases -------------------------------------------------------
const cases = (await api('/api/eval/cases?labeled=1')).cases ?? [];
const usable = cases
    .filter((c) => !c.ignored && Array.isArray(c.expectedStacks) && c.expectedStacks.length > 0)
    .slice(0, LIMIT);

console.log(`\n  overlap sweep`);
console.log(`  ${usable.length} labelled cases · confidence held at ${CONFIDENCE}`);
console.log(`  fetching candidates at overlap ${FETCH_OVERLAP} (suppression nearly off), replaying NMS locally`);
console.log(`  thresholds: ${THRESHOLDS.join(', ')}\n`);

let done = 0;
const probes = await pool(usable, CONCURRENCY, async (c) => {
    try {
        const p = await api('/api/eval/count-probe', {
            method: 'POST',
            body: JSON.stringify({ imageUrl: c.imageUrl, overlap: FETCH_OVERLAP, probeConfidence: 0.25 }),
        });
        done++;
        if (done % 25 === 0) console.log(`  ${done}/${usable.length}`);
        return { c, p };
    } catch (e) {

        console.error(`  ! ${c.label ?? c.id}: ${(e.message ?? e).slice(0, 90)}`);
        return null;
    }
});

const ok = probes.filter(Boolean).filter(
    // Alignment is index-based, so only images where framing found exactly the
    // labelled stacks can be scored. Anything else is dropped, not guessed at.
    ({ c, p }) => (p.boxes?.length ?? 0) === c.expectedStacks.length
);
console.log(`\n  ${ok.length} of ${usable.length} usable (${usable.length - ok.length} dropped: framing shape mismatch or fetch error)\n`);

// ---- sweep --------------------------------------------------------------
const rows = [];
for (const t of THRESHOLDS) {
    let stacks = 0, exact = 0, under = 0, over = 0, absErr = 0, imagesExact = 0;
    for (const { c, p } of ok) {
        const counts = countsAt(p.detections ?? [], t, CONFIDENCE);
        /**
         * Left-to-right, because `expectedStacks` is in that order and the probe's
         * boxes are in the framing detector's order, which is not the same thing.
         * `order[k]` is the box index of the k-th leftmost stack.
         *
         * Zipping the two by raw index instead reads every count against the
         * wrong stack and produces a plausible, entirely fictional curve — it
         * scored 0.80 at 40.5% stacks-exact against the real run's 84.5%. The
         * same index-zip mistake is on record in pipeline.md for inventing a
         * "tall stacks are occluded" finding that did not exist.
         */
        const order = (p.boxes ?? [])
            .map((b, i) => ({ i, x: b.x }))
            .sort((a, b) => a.x - b.x)
            .map((o) => o.i);
        let imageOk = true;
        c.expectedStacks.forEach((e, k) => {
            const a = counts.get(order[k]) ?? 0;
            stacks++;
            if (a === e.count) exact++; else imageOk = false;
            under += Math.max(0, e.count - a);
            over += Math.max(0, a - e.count);
            absErr += Math.abs(a - e.count);
        });
        if (imageOk) imagesExact++;
    }
    rows.push({
        t, stacks,
        stacksExactPct: (100 * exact / stacks),
        imagesExactPct: (100 * imagesExact / ok.length),
        under, over, net: over - under,
        mae: absErr / stacks,
    });
}

console.log('  thr    stacks exact   images exact    under    over     net    MAE');
for (const r of rows) {
    console.log(
        `  ${r.t.toFixed(2)}   ${r.stacksExactPct.toFixed(1).padStart(11)}%  ${r.imagesExactPct.toFixed(1).padStart(11)}%  ` +
        `${String(r.under).padStart(7)} ${String(r.over).padStart(7)} ${String(r.net >= 0 ? '+' + r.net : r.net).padStart(7)}  ${r.mae.toFixed(3)}`
    );
}

const best = [...rows].sort((a, b) => b.stacksExactPct - a.stacksExactPct)[0];
const leastBias = [...rows].sort((a, b) => Math.abs(a.net) - Math.abs(b.net))[0];
console.log(`\n  most stacks exact   ${best.t.toFixed(2)}  (${best.stacksExactPct.toFixed(1)}%)`);
console.log(`  least count bias    ${leastBias.t.toFixed(2)}  (net ${leastBias.net >= 0 ? '+' : ''}${leastBias.net} chips)`);
console.log(`\n  Shipped value is 0.80. A winner here is a CANDIDATE: confirm it with one`);
console.log(`  real run before moving the constant — server-side NMS over a larger`);
console.log(`  candidate set is not guaranteed identical to this replay.\n`);

if (OUT) {
    writeFileSync(OUT, JSON.stringify({ confidence: CONFIDENCE, fetchOverlap: FETCH_OVERLAP, rows }, null, 2));
    console.log(`  written to ${OUT}\n`);
}

// ---- validation ---------------------------------------------------------
if (VALIDATE) {
    console.log('  validating the NMS replay against stored real runs...\n');
    const runs = (await api('/api/eval/runs')).runs ?? [];
    const anchors = [
        { label: 'overlap 0.8', t: 0.80, run: runs.find((r) => (r.notes ?? '').includes('colorMatch setting values again')) },
        { label: 'overlap 0.9', t: 0.90, run: runs.find((r) => (r.notes ?? '').includes('overlap 0.9')) },
    ].filter((a) => a.run);

    for (const a of anchors) {
        const detail = await api(`/api/eval/runs/${a.run.id}`);
        const byCase = new Map((detail.results ?? []).map((r) => [r.caseId, r]));
        let n = 0, same = 0, diff = 0;
        for (const { c, p } of ok) {
            const stored = byCase.get(c.id);
            const dbg = stored?.raw?.debug;
            if (!Array.isArray(dbg) || dbg.length !== c.expectedStacks.length) continue;
            const sorted = [...dbg].sort((x, y) => (x.box?.x ?? 0) - (y.box?.x ?? 0));
            const counts = countsAt(p.detections ?? [], a.t, CONFIDENCE);
            sorted.forEach((d, i) => {
                n++;
                if ((counts.get(i) ?? 0) === Number(d.count)) same++; else diff++;
            });
        }
        console.log(`    ${a.label.padEnd(12)} ${n} stacks compared · replay matches ${n ? (100 * same / n).toFixed(1) : '—'}%  (${diff} differ)`);
    }
    console.log('\n    A high match means the sweep above describes the model. A low one means');
    console.log('    it describes this script, and the curve should not be acted on.\n');
}
