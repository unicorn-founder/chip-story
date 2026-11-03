#!/usr/bin/env node
//
// Audit `event_chips.color_name` against the hex in `event_chips.color`.
//
//   node scripts/color-name-audit.mjs                  # report only
//   node scripts/color-name-audit.mjs --json out.json  # also dump machine-readable
//   node scripts/color-name-audit.mjs --labelled-only  # events with eval images
//
// WHY THIS EXISTS. `snapByColorName()` matches Claude's read colour name against
// `event_chips.color_name` by lowercase string equality, and only accepts the
// match when the name identifies exactly one denomination in that event. On the
// labelled set, 157 of 657 OCR-read stacks (24%) produced a name that matched
// NOTHING registered for their event. Those stacks lose the colour prior, which
// is the strongest confidence signal in the pipeline (agreement => the OCR read
// is 99.8% correct). See docs/pipeline.md, Open work #1.
//
// This script is the deterministic first pass: no model calls, no network
// beyond reading the table, so it can be re-run freely to size the problem
// before anything is written. It answers "how many registered names disagree
// with the chip's own photo-derived colour", and separates the disagreements it
// is confident about from the ones a photo has to settle.
//
// It never writes. `color-name-fix.mjs` does that.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Same env loading as scripts/eval-run.mjs, including its deliberate dotenv
// quote handling — see the comment there before changing it.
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

// ---------------------------------------------------------------------------
// Colour maths. Duplicated from app/lib/color.ts rather than imported: this is
// a plain .mjs orchestrator with no TypeScript toolchain, same reasoning as
// eval-run.mjs. The two must agree, so keep them in sync if either changes.
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
    let h = String(hex).trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
    };
}

function rgbToLab({ r, g, b }) {
    const lin = [r, g, b].map((v) => {
        const c = v / 255;
        return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92;
    });
    const [rl, gl, bl] = lin;
    let X = rl * 0.4124 + gl * 0.3576 + bl * 0.1805;
    let Y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
    let Z = rl * 0.0193 + gl * 0.1192 + bl * 0.9505;
    X /= 0.95047; Y /= 1.0; Z /= 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(X), fy = f(Y), fz = f(Z);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function deltaE2000(lab1, lab2) {
    const { L: L1, a: a1, b: b1 } = lab1;
    const { L: L2, a: a2, b: b2 } = lab2;
    const kL = 1, kC = 1, kH = 1;
    const deg2rad = Math.PI / 180, rad2deg = 180 / Math.PI;
    const C1 = Math.sqrt(a1 * a1 + b1 * b1);
    const C2 = Math.sqrt(a2 * a2 + b2 * b2);
    const Cbar = (C1 + C2) / 2;
    const Cbar7 = Math.pow(Cbar, 7);
    const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
    const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
    const C1p = Math.sqrt(a1p * a1p + b1 * b1);
    const C2p = Math.sqrt(a2p * a2p + b2 * b2);
    const hpf = (bb, ap) => {
        if (bb === 0 && ap === 0) return 0;
        const angle = Math.atan2(bb, ap) * rad2deg;
        return angle >= 0 ? angle : angle + 360;
    };
    const h1p = hpf(b1, a1p), h2p = hpf(b2, a2p);
    const dLp = L2 - L1, dCp = C2p - C1p;
    const dhpf = () => {
        if (C1p * C2p === 0) return 0;
        const diff = h2p - h1p;
        if (Math.abs(diff) <= 180) return diff;
        return diff > 180 ? diff - 360 : diff + 360;
    };
    const dhp = dhpf();
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * deg2rad) / 2);
    const Lbarp = (L1 + L2) / 2, Cbarp = (C1p + C2p) / 2;
    const ahpf = () => {
        if (C1p * C2p === 0) return h1p + h2p;
        const diff = Math.abs(h1p - h2p), sum = h1p + h2p;
        if (diff <= 180) return sum / 2;
        return sum < 360 ? (sum + 360) / 2 : (sum - 360) / 2;
    };
    const hbarp = ahpf();
    const T = 1 - 0.17 * Math.cos((hbarp - 30) * deg2rad)
        + 0.24 * Math.cos(2 * hbarp * deg2rad)
        + 0.32 * Math.cos((3 * hbarp + 6) * deg2rad)
        - 0.2 * Math.cos((4 * hbarp - 63) * deg2rad);
    const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    const Cbarp7 = Math.pow(Cbarp, 7);
    const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
    const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    const SC = 1 + 0.045 * Cbarp;
    const SH = 1 + 0.015 * Cbarp * T;
    const RT = -Math.sin(2 * dTheta * deg2rad) * RC;
    return Math.sqrt(
        Math.pow(dLp / (kL * SL), 2) + Math.pow(dCp / (kC * SC), 2)
        + Math.pow(dHp / (kH * SH), 2)
        + RT * (dCp / (kC * SC)) * (dHp / (kH * SH))
    );
}

// ---------------------------------------------------------------------------
// Naming.
//
// Anchors, not hue-angle cutoffs: nearest-anchor by CIEDE2000 is the same
// machinery the `colorMatch` tier already uses, so a disagreement here is
// legible in the same terms as the rest of the pipeline, and the runner-up
// distance gives a free ambiguity measure.
//
// VOCABULARY. These are the words the label prompt in count-pipeline.ts offers
// Claude ("Red, Orange, Pink, Gold, Yellow, Green, Blue, Purple, Black, White,
// Gray"), plus Brown — poker chips are commonly brown and the prompt's list is
// an "e.g.", not a closed set. Matching is exact string equality, so a name the
// model rarely produces will rarely match, however well it describes the chip.
// That is why `teal`, `light blue`, `tan`, `silver`, `maroon`, `peach` and the
// slash-separated names in the table today are reported here.
//
// "Rarely", not "never": asked to name reference photos with this same wording,
// the model volunteered `teal` and `tan` unprompted, roughly 1 time in 79. So
// these names are a poor bet rather than a dead one.
//
// Several anchors per name: a poker "red" spans bright cherry to deep burgundy,
// and one centroid per name puts the dark end nearer Brown or Black than Red.
// ---------------------------------------------------------------------------

// Each name carries its pale end as well as its saturated one. Without that, a
// washed-out chip loses to `gray` on chroma before hue is ever considered — a
// light-blue #92d1e4 chip, photographed correctly, was being named gray.
const ANCHORS = [
    ['white',  ['#ffffff', '#f2f0e9', '#e6e4dc']],
    ['gray',   ['#9e9e9e', '#7a7a7a', '#b8b8b8', '#616161']],
    ['black',  ['#000000', '#1c1c1c', '#2e2e2e']],
    ['red',    ['#d32f2f', '#b71c1c', '#e53935', '#8e1616', '#a32020']],
    ['pink',   ['#ec407a', '#f06292', '#f8bbd0', '#e91e63', '#ff8fab']],
    ['orange', ['#ef6c00', '#f57c00', '#ff9800', '#e65100', '#ffb74d']],
    ['brown',  ['#6d4c41', '#5d4037', '#8d6e63', '#4e342e', '#a1887f']],
    ['gold',   ['#d4af37', '#c9a227', '#b8860b', '#e6be5a']],
    ['yellow', ['#fdd835', '#ffeb3b', '#f9d71c', '#ffd600', '#fff59d']],
    ['green',  ['#2e7d32', '#388e3c', '#1b5e20', '#43a047', '#66bb6a', '#a5d6a7']],
    ['blue',   ['#1565c0', '#1976d2', '#0d47a1', '#2196f3', '#42a5f5', '#00838f',
                '#0097a7', '#92d1e4', '#add8e6', '#87ceeb', '#b0c4de', '#4dd0e1']],
    ['purple', ['#6a1b9a', '#7b1fa2', '#4a148c', '#8e24aa', '#9c27b0',
                '#b39ddb', '#ce93d8']],
];

// Precompute Lab for every anchor swatch.
const ANCHOR_LABS = ANCHORS.map(([name, hexes]) => ({
    name,
    labs: hexes.map((h) => rgbToLab(hexToRgb(h))),
}));

/**
 * Nearest colour name for a hex, with the runner-up so a caller can tell a
 * clear call from a coin flip.
 *
 * Returns { name, distance, runnerUp, runnerUpDistance, margin } or null when
 * the hex will not parse.
 */
function nameForHex(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return null;
    const lab = rgbToLab(rgb);
    const scored = ANCHOR_LABS
        .map(({ name, labs }) => ({
            name,
            distance: Math.min(...labs.map((a) => deltaE2000(lab, a))),
        }))
        .sort((a, b) => a.distance - b.distance);
    return {
        name: scored[0].name,
        distance: scored[0].distance,
        runnerUp: scored[1].name,
        runnerUpDistance: scored[1].distance,
        margin: scored[1].distance - scored[0].distance,
    };
}

/** The vocabulary the label prompt actually offers, plus brown. Anything else
 *  cannot survive `snapByColorName`'s string equality. */
const MATCHABLE = new Set(ANCHORS.map(([n]) => n));

/** Below this the runner-up is close enough that the hex alone should not
 *  decide — these are the chips step 2 sends to the reference photo. Chosen so
 *  the classic confusions (brown/orange, gray/blue, gold/yellow) surface rather
 *  than being silently resolved by a fraction of a deltaE. */
const AMBIGUOUS_MARGIN = 6;

// ---------------------------------------------------------------------------

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (apps/backend/.env.local).');
    process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

async function main() {
    const { data: chips, error } = await db
        .from('event_chips')
        .select('id, event_id, value, color, color_name, photo_url')
        .order('event_id')
        .order('value', { ascending: false });
    if (error) throw new Error(`event_chips: ${error.message}`);

    // Which events have independently-labelled eval images — the only ones whose
    // names can move the measured numbers.
    const { data: cases, error: caseErr } = await db
        .from('eval_cases')
        .select('event_id, label_source, ignored_at');
    if (caseErr) throw new Error(`eval_cases: ${caseErr.message}`);
    const labelledEvents = new Set(
        cases
            .filter((c) => !c.ignored_at && c.label_source !== 'ai_confirmed')
            .map((c) => c.event_id)
    );

    const byEvent = new Map();
    for (const c of chips) {
        if (!byEvent.has(c.event_id)) byEvent.set(c.event_id, []);
        byEvent.get(c.event_id).push(c);
    }

    const rows = [];
    for (const [eventId, evChips] of byEvent) {
        // Distinct DENOMINATIONS per name, which is what snapByColorName tests:
        // it builds a Set of values, so three rows all reading `white` / 10,000
        // still resolve to 10,000. Counting rows instead condemns the 43 chips
        // across 9 events that are duplicate registrations of one denomination,
        // and they are fine.
        const nameValues = new Map();
        for (const c of evChips) {
            const n = (c.color_name ?? '').trim().toLowerCase();
            if (!n) continue;
            if (!nameValues.has(n)) nameValues.set(n, new Set());
            nameValues.get(n).add(Number(c.value));
        }

        for (const c of evChips) {
            const registered = (c.color_name ?? '').trim().toLowerCase();
            const derived = c.color ? nameForHex(c.color) : null;
            rows.push({
                id: c.id,
                eventId,
                value: c.value,
                hex: c.color,
                photoUrl: c.photo_url,
                registered,
                derived: derived?.name ?? null,
                distance: derived ? Number(derived.distance.toFixed(1)) : null,
                runnerUp: derived?.runnerUp ?? null,
                margin: derived ? Number(derived.margin.toFixed(1)) : null,
                labelled: labelledEvents.has(eventId),
                unmatchableName: registered !== '' && !MATCHABLE.has(registered),
                duplicateName: registered !== '' && (nameValues.get(registered)?.size ?? 0) > 1,
                agrees: derived ? derived.name === registered : null,
                ambiguous: derived ? derived.margin < AMBIGUOUS_MARGIN : null,
                noHex: !c.color,
            });
        }
    }

    const scope = has('labelled-only') ? rows.filter((r) => r.labelled) : rows;

    // ---- report ----
    const n = scope.length;
    const events = new Set(scope.map((r) => r.eventId)).size;
    const agree = scope.filter((r) => r.agrees === true);
    const disagree = scope.filter((r) => r.agrees === false);
    const unmatchable = scope.filter((r) => r.unmatchableName);
    const duplicate = scope.filter((r) => r.duplicateName);
    const ambiguous = scope.filter((r) => r.ambiguous === true);
    const noHex = scope.filter((r) => r.noHex);

    const pct = (x) => `${((x / n) * 100).toFixed(1)}%`;

    console.log(`\n  event_chips colour-name audit${has('labelled-only') ? ' (labelled events only)' : ''}`);
    console.log(`  ${n} chips across ${events} events\n`);
    console.log(`  registered name == hex-derived name   ${String(agree.length).padStart(4)}  ${pct(agree.length)}`);
    console.log(`  registered name != hex-derived name   ${String(disagree.length).padStart(4)}  ${pct(disagree.length)}`);
    console.log(`    of those, hex call is ambiguous     ${String(disagree.filter((r) => r.ambiguous).length).padStart(4)}   (needs the photo)`);
    console.log(`    of those, hex call is clear         ${String(disagree.filter((r) => !r.ambiguous).length).padStart(4)}   (hex is enough)`);
    console.log(`  no hex to derive from                 ${String(noHex.length).padStart(4)}  ${pct(noHex.length)}`);
    console.log();
    console.log(`  name outside the model's vocabulary   ${String(unmatchable.length).padStart(4)}  ${pct(unmatchable.length)}  (rarely matches)`);
    console.log(`  name spanning two denominations       ${String(duplicate.length).padStart(4)}  ${pct(duplicate.length)}  (no unique prior)`);

    // The bottom line: a name earns its keep only if the model might say it AND
    // it points at exactly one denomination. Disagreeing with the hex is NOT on
    // this list — the hex is not trustworthy enough to condemn a name. See the
    // "Ruled out" entry in docs/pipeline.md.
    const usable = scope.filter((r) => !r.unmatchableName && !r.duplicateName && r.registered);
    console.log(`\n  USABLE PRIOR (in vocab + one denomination)  ${String(usable.length).padStart(4)}  ${pct(usable.length)}`);

    // Which registered names are wrong, and what the photo says instead.
    const confusion = new Map();
    for (const r of disagree) {
        const k = `${r.registered || '(blank)'} -> ${r.derived}`;
        confusion.set(k, (confusion.get(k) ?? 0) + 1);
    }
    console.log('\n  most common disagreements (registered -> derived):');
    [...confusion.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .forEach(([k, v]) => console.log(`    ${String(v).padStart(3)}  ${k}`));

    if (unmatchable.length) {
        const byName = new Map();
        for (const r of unmatchable) byName.set(r.registered, (byName.get(r.registered) ?? 0) + 1);
        console.log('\n  unmatchable registered names:');
        [...byName.entries()]
            .sort((a, b) => b[1] - a[1])
            .forEach(([k, v]) => console.log(`    ${String(v).padStart(3)}  ${k}`));
    }

    const out = flag('json');
    if (out) {
        writeFileSync(out, JSON.stringify({ generatedFrom: 'color-name-audit', rows: scope }, null, 2));
        console.log(`\n  wrote ${out}`);
    }
    console.log();
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
