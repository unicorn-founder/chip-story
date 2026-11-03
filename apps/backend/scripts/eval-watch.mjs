#!/usr/bin/env node
//
// Watch a running eval and compare it, line for line, against a finished one.
//
//   node scripts/eval-watch.mjs --log run.log --baseline baseline.log
//   node scripts/eval-watch.mjs --log run.log                 # no comparison
//
// WHY NOT `tail -f`. The per-case lines scroll past faster than they can be read
// and none of them answers the only question that matters mid-run: is this
// better than what it is replacing? This tails the same file but keeps running
// totals, and scores the BASELINE OVER THE SAME PREFIX — the first N cases of
// both runs, never N against the baseline's full 258. Comparing a partial run to
// a complete one reads as a catastrophe every time, because the early cases in
// this suite are harder than its average: the baseline itself sits at 23% pass
// over its first 43 and finishes at 50%.
//
// Deltas inside the noise band are shown in grey rather than as wins. Measured
// run-to-run noise on identical code is ~0.6pp denomination, ~0.4pp value-exact,
// and 0 on counting, so on a few dozen cases a two-image difference means
// nothing.

import { readFileSync, existsSync } from 'node:fs';

const argv = process.argv.slice(2);
const flag = (n, d = null) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const LOG = flag('log');
const BASELINE = flag('baseline');
const INTERVAL = Number(flag('interval', '3')) * 1000;
if (!LOG) { console.error('Pass --log <path>.'); process.exit(1); }

const C = {
    dim: (s) => `\x1b[2m${s}\x1b[0m`,
    good: (s) => `\x1b[32m${s}\x1b[0m`,
    bad: (s) => `\x1b[31m${s}\x1b[0m`,
    head: (s) => `\x1b[1m${s}\x1b[0m`,
    warn: (s) => `\x1b[33m${s}\x1b[0m`,
};

/** One per-case line: "  43/258  PASS  label  85.7% of 21 chips · −1 +0 · both" */
const LINE = /^\s+(\d+)\/(\d+)\s+(PASS|FAIL|ERROR)\s+(.{1,28}?)\s\s+(?:([\d.]+)% of\s+(\d+) chips · −\s*(\d+) \+\s*(\d+) · (\w+))?/;

function parse(path) {
    if (!existsSync(path)) return { rows: [], total: 0 };
    const rows = [];
    let total = 0;
    for (const line of readFileSync(path, 'utf8').split('\n')) {
        const m = LINE.exec(line);
        if (!m) continue;
        total = Number(m[2]);
        rows.push({
            verdict: m[3],
            e2e: m[5] ? Number(m[5]) : null,
            chips: m[6] ? Number(m[6]) : 0,
            under: m[7] ? Number(m[7]) : 0,
            over: m[8] ? Number(m[8]) : 0,
            bucket: m[9] ?? null,
        });
    }
    return { rows, total };
}

function summarise(rows) {
    const n = rows.length || 1;
    const scored = rows.filter((r) => r.e2e != null);
    const buckets = {};
    for (const r of rows) if (r.bucket) buckets[r.bucket] = (buckets[r.bucket] ?? 0) + 1;
    return {
        n: rows.length,
        pass: rows.filter((r) => r.verdict === 'PASS').length,
        passPct: (100 * rows.filter((r) => r.verdict === 'PASS').length) / n,
        e2e: scored.length ? scored.reduce((s, r) => s + r.e2e, 0) / scored.length : null,
        under: rows.reduce((s, r) => s + r.under, 0),
        over: rows.reduce((s, r) => s + r.over, 0),
        chips: rows.reduce((s, r) => s + r.chips, 0),
        buckets,
        denomInvolved: (buckets.denomOnly ?? 0) + (buckets.both ?? 0),
        countInvolved: (buckets.countOnly ?? 0) + (buckets.both ?? 0),
    };
}

/** Grey when the gap is small enough to be noise at this sample size. */
function delta(now, base, { pp = false, lowerBetter = false, noise = 0 } = {}) {
    if (base == null || now == null) return C.dim('    —');
    const d = now - base;
    const shown = pp ? `${d >= 0 ? '+' : ''}${d.toFixed(1)}pp` : `${d >= 0 ? '+' : ''}${d}`;
    if (Math.abs(d) <= noise) return C.dim(shown.padStart(9));
    const better = lowerBetter ? d < 0 : d > 0;
    return (better ? C.good : C.bad)(shown.padStart(9));
}

function render() {
    const cur = parse(LOG);
    const done = cur.rows.length;
    const total = cur.total || 258;
    const a = summarise(cur.rows);
    // Same prefix, never the baseline's full set — see the header note.
    const base = BASELINE ? summarise(parse(BASELINE).rows.slice(0, done)) : null;

    const bar = (() => {
        const w = 40, filled = Math.round((done / total) * w);
        return `[${'#'.repeat(filled)}${'.'.repeat(w - filled)}]`;
    })();

    const out = [];
    out.push('');
    out.push(C.head(`  eval watch   ${done}/${total}  ${bar}  ${((100 * done) / total).toFixed(0)}%`));
    if (BASELINE) out.push(C.dim(`  vs baseline over the SAME first ${done} case(s)`));
    out.push('');
    const row = (label, now, cmp) => out.push(`  ${label.padEnd(22)} ${String(now).padStart(9)}   ${cmp}`);

    row('pass', `${a.pass} (${a.passPct.toFixed(1)}%)`,
        base ? delta(a.passPct, base.passPct, { pp: true, noise: 3 }) : '');
    row('mean end-to-end', a.e2e == null ? '—' : `${a.e2e.toFixed(1)}%`,
        base ? delta(a.e2e, base.e2e, { pp: true, noise: 1 }) : '');
    out.push('');
    row('chips under-counted', a.under, base ? delta(a.under, base.under, { lowerBetter: true, noise: 2 }) : '');
    row('chips over-counted', a.over, base ? delta(a.over, base.over, { lowerBetter: true, noise: 2 }) : '');
    out.push('');
    row('denomination failures', a.denomInvolved, base ? delta(a.denomInvolved, base.denomInvolved, { lowerBetter: true, noise: 2 }) : '');
    row('counting failures', a.countInvolved, base ? delta(a.countInvolved, base.countInvolved, { lowerBetter: true, noise: 2 }) : '');
    row('clean images', a.buckets.clean ?? 0, base ? delta(a.buckets.clean ?? 0, base.buckets.clean ?? 0, { noise: 2 }) : '');
    out.push('');
    out.push(C.dim('  grey = inside the noise band for this sample size'));
    out.push(C.dim(`  buckets: ${Object.entries(a.buckets).map(([k, v]) => `${k} ${v}`).join(' · ') || '—'}`));

    if (done >= total) {
        out.push('');
        out.push(C.warn('  run complete — read the real summary at the end of the log.'));
    }
    process.stdout.write('\x1b[2J\x1b[H' + out.join('\n') + '\n');
    return done >= total;
}

if (render()) process.exit(0);
const timer = setInterval(() => { if (render()) { clearInterval(timer); process.exit(0); } }, INTERVAL);
