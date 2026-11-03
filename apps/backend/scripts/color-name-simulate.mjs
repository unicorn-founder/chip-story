#!/usr/bin/env node
//
// Score a colour-name plan against a STORED eval run, without writing to
// `event_chips` and without spending a single inference call.
//
//   node scripts/color-name-simulate.mjs --plan color-name-plan.json --run bb687256
//   node scripts/color-name-simulate.mjs --plan plan.json --run bb687256 --list
//
// WHY THIS EXISTS. `/api/chips/count` takes an `eventId` and reads denominations
// from `event_chips`, so an end-to-end eval of a rename requires mutating the
// live table first — you cannot try a name set and then decide. That is the wrong
// order for a change that can turn an inert name into a CONFIDENT WRONG value
// (see rule 2 in color-name-fix.mjs).
//
// It does not have to be measured that way. Every stored run records, per stack,
// the colour name the model actually read (`debug[].colorName`), its OCR status,
// and the value the pipeline settled on. `snapByColorName` is a pure function of
// (that name, the event's registered names) — so replaying it under a proposed
// name set reproduces exactly what the pipeline would have returned, offline and
// deterministically. This is the technique pipeline.md recommends and that
// settled the zero-count floor and the hex re-derivation for free.
//
// WHAT IT CANNOT TELL YOU. Only the colour-NAME tier is simulated. A rename also
// feeds `checkOcrColor`, which flags OCR/colour disagreement for review; that is
// not modelled here, so `needsReview` counts are unaffected by these numbers. And
// it replays the names the model produced under the OLD prompt — if the count-time
// prompt later takes the registered names as a closed vocabulary, reads change and
// this simulation stops being predictive. It is exact for the change in front of
// us, not for that one.
//
// REPLICATED LOGIC. snapByColorName() below is a copy of the one in
// count-pipeline.ts. It is twelve lines and has no dependencies, but it is still a
// copy: if the real one changes, this must change with it, or the simulation
// quietly measures a different function than production runs.

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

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

const PLAN = flag('plan', resolve(BACKEND_DIR, 'color-name-plan.json'));
const RUN_PREFIX = flag('run');
const LIST = has('list');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (apps/backend/.env.local).');
    process.exit(1);
}
if (!RUN_PREFIX) {
    console.error('Pass --run <run id or prefix>. Use the newest clean run.');
    process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

/** COPY of count-pipeline.ts snapByColorName — keep in sync. */
function snapByColorName(name, eventChips) {
    if (!name) return null;
    const target = name.trim().toLowerCase();
    const values = new Set(
        eventChips
            .filter((c) => (c.color_name ?? '').trim().toLowerCase() === target)
            .map((c) => Number(c.value))
    );
    return values.size === 1 ? [...values][0] : null;
}

async function main() {
    if (!existsSync(PLAN)) {
        console.error(`No plan at ${PLAN}. Run color-name-fix.mjs first.`);
        process.exit(1);
    }
    const plan = JSON.parse(readFileSync(PLAN, 'utf8'));

    // The plan carries every chip with both its prior name (`from`) and its
    // planned name (`to`), so both name sets come from the file — no second read
    // of event_chips, and no risk of scoring against a table that moved.
    const before = new Map(), after = new Map();
    for (const d of plan.decisions) {
        if (!before.has(d.eventId)) { before.set(d.eventId, []); after.set(d.eventId, []); }
        before.get(d.eventId).push({ value: d.value, color_name: d.from });
        after.get(d.eventId).push({ value: d.value, color_name: d.to });
    }

    const { data: runs, error: runErr } = await db
        .from('eval_runs').select('id, label, started_at').order('started_at', { ascending: false });
    if (runErr) throw new Error(`eval_runs: ${runErr.message}`);
    const run = runs.find((r) => r.id.startsWith(RUN_PREFIX));
    if (!run) { console.error(`No run matching "${RUN_PREFIX}".`); process.exit(1); }

    const { data: results, error: resErr } = await db
        .from('eval_results').select('case_id, raw, score').eq('run_id', run.id);
    if (resErr) throw new Error(`eval_results: ${resErr.message}`);

    const { data: cases, error: caseErr } = await db
        .from('eval_cases').select('id, event_id, label, expected_stacks');
    if (caseErr) throw new Error(`eval_cases: ${caseErr.message}`);
    const caseById = new Map(cases.map((c) => [c.id, c]));

    const rows = [];
    let skippedFraming = 0, skippedShape = 0, skippedNoPlan = 0;

    for (const r of results) {
        const c = caseById.get(r.case_id);
        if (!c || !Array.isArray(c.expected_stacks)) continue;
        if (!before.has(c.event_id)) { skippedNoPlan++; continue; }
        // Alignment is only trustworthy when framing found exactly the labelled
        // stacks: scoreCase sorts actual stacks by box.x and, at equal counts, its
        // DP alignment reduces to an index zip. Anything else and the pairing is a
        // guess, so it is dropped rather than measured wrongly.
        if (r.score?.framing?.ok !== true) { skippedFraming++; continue; }

        const debug = [...(r.raw?.debug ?? [])].sort((a, b) => (a.box?.x ?? 0) - (b.box?.x ?? 0));
        if (debug.length !== c.expected_stacks.length) { skippedShape++; continue; }

        debug.forEach((d, i) => {
            const exp = c.expected_stacks[i];
            rows.push({
                event: c.event_id,
                label: c.label,
                expected: Number(exp?.value),
                chips: Number(exp?.count ?? 0),
                readName: d.colorName ?? null,
                source: d.source ?? null,
                got: d.value == null ? null : Number(d.value),
                oldSnap: snapByColorName(d.colorName, before.get(c.event_id)),
                newSnap: snapByColorName(d.colorName, after.get(c.event_id)),
            });
        });
    }

    console.log(`\n  simulating ${PLAN}`);
    console.log(`  against run ${run.id.slice(0, 8)} "${run.label}"`);
    console.log(`  ${rows.length} stacks aligned  (skipped: ${skippedFraming} framing-broken, ${skippedShape} shape-mismatch, ${skippedNoPlan} no-plan-event)\n`);

    // A rename can only change the VALUE of a stack the OCR tier did not settle —
    // snapByColorName is tier 2. OCR-tier stacks are reported but not scored.
    const tier2 = rows.filter((r) => r.source !== 'ocr');
    const changed = tier2.filter((r) => r.oldSnap !== r.newSnap);

    const cls = (r) => {
        const oldOk = r.got === r.expected;              // what the run actually returned
        const newVal = r.newSnap ?? r.got;               // name wins if it resolves, else unchanged
        const newOk = newVal === r.expected;
        if (oldOk && newOk) return 'both right';
        if (!oldOk && newOk) return 'FIXED';
        if (oldOk && !newOk) return 'BROKEN';
        return 'both wrong';
    };

    const buckets = new Map();
    for (const r of changed) {
        const k = cls(r);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(r);
    }

    console.log(`  stacks the OCR tier already settled (rename cannot move the value)  ${rows.length - tier2.length}`);
    console.log(`  stacks reaching the colour tier                                     ${tier2.length}`);
    console.log(`  of those, stacks whose NAME LOOKUP CHANGES under the plan           ${changed.length}\n`);

    const order = ['FIXED', 'BROKEN', 'both right', 'both wrong'];
    for (const k of order) {
        const b = buckets.get(k) ?? [];
        const chips = b.reduce((s, r) => s + r.chips, 0);
        const value = b.reduce((s, r) => s + r.chips * (r.expected || 0), 0);
        console.log(`    ${k.padEnd(12)} ${String(b.length).padStart(4)} stacks  ${String(chips).padStart(5)} chips  ${value.toLocaleString('en-US').padStart(12)} value`);
    }

    const fixed = buckets.get('FIXED') ?? [], broken = buckets.get('BROKEN') ?? [];
    const netStacks = fixed.length - broken.length;
    const netChips = fixed.reduce((s, r) => s + r.chips, 0) - broken.reduce((s, r) => s + r.chips, 0);
    console.log(`\n  NET  ${netStacks >= 0 ? '+' : ''}${netStacks} stacks  ${netChips >= 0 ? '+' : ''}${netChips} chips correctly valued`);
    console.log(`  fix : break = ${fixed.length} : ${broken.length}`);

    // Newly-resolving names are the point of the change; newly-DIFFERENT ones are
    // the danger, because a name that used to resolve and now resolves elsewhere
    // moves a working prior onto another denomination.
    const newlyResolving = changed.filter((r) => r.oldSnap == null && r.newSnap != null).length;
    const nowSilent = changed.filter((r) => r.oldSnap != null && r.newSnap == null).length;
    const redirected = changed.filter((r) => r.oldSnap != null && r.newSnap != null).length;
    console.log(`\n  name now resolves where it did not   ${newlyResolving}`);
    console.log(`  name stops resolving                 ${nowSilent}`);
    console.log(`  name resolves to a DIFFERENT value   ${redirected}   (inspect these)`);

    if (LIST) {
        console.log('\n  per stack:');
        for (const k of order) {
            for (const r of buckets.get(k) ?? []) {
                console.log(`    ${k.padEnd(11)} ${String(r.chips).padStart(3)}ch  read "${(r.readName ?? '-').padEnd(11)}"  ` +
                    `expected ${String(r.expected).padStart(6)}  run gave ${String(r.got ?? '-').padStart(6)}  ` +
                    `snap ${String(r.oldSnap ?? '-').padStart(6)} -> ${String(r.newSnap ?? '-').padStart(6)}  ${r.label}`);
            }
        }
    }
    console.log();
}

main().catch((e) => { console.error(e); process.exit(1); });
