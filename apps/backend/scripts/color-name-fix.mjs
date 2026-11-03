#!/usr/bin/env node
//
// Turn the reference-photo naming pass into a reviewable plan, then write it.
//
//   node scripts/color-name-fix.mjs --cache photo-names.json --plan plan.json
//   node scripts/color-name-fix.mjs --cache photo-names.json --plan plan.json --apply
//   node scripts/color-name-fix.mjs --collisions-only --plan collisions.json
//
// Dry-run by default. `--apply` writes `event_chips.color_name` and nothing
// else, and only after dumping the current values into the plan file so the
// whole batch can be undone from it.
//
// THREE WIDTHS, narrowest first:
//
//   --collisions-only   Only names shared by two denominations in one event.
//   (default)           Those, plus blanks and names outside the vocabulary.
//   --aggressive        Those, plus overwriting names that already work.
//
// `--collisions-only` exists because the three classes in the conservative set
// do not carry equal evidence. A duplicated name is provably worth zero — it
// yields no prior for EITHER denomination, measured — so any non-colliding
// replacement is a strict improvement and needs no judgement. A blank or an
// out-of-vocabulary name is only PROBABLY worth zero ("teal" came back from the
// model unprompted about 1 in 79 reads), so replacing it is a good bet rather
// than a certainty. Splitting them lets the certain half be written and
// reviewed on its own, which is what you want on the first pass over 135 events.
//
// Measured target for the narrow pass: 18 of 135 events hold a name spanning two
// denominations, trapping 39 denominations. The 58 eval stacks sitting on one
// scored 63.8% on denomination against 86.1% for the rest, and `colorName` fired
// on exactly zero of them.
//
// WHAT THIS IS FOR. `snapByColorName()` accepts a colour name only when it
// matches one registered name for that event by lowercase string equality AND
// that name belongs to exactly one denomination. A name fails, therefore, in
// three different ways, and they need different fixes:
//
//   1. It describes the wrong colour.        -> replace it
//   2. It is a word the model never says     -> replace it ("teal", "tan",
//      ("teal" for a chip it calls green).      "light blue", "salmon/pink")
//   3. It is shared with another             -> cannot be fixed by renaming
//      denomination in the same event.          unless the chips really are
//                                               different colours.
//
// THE RULE THAT MATTERS MOST is that a rename must never create case 3. An
// event holding "teal" (worth nothing) and "green" (working) is made strictly
// WORSE by renaming teal->green: the collision destroys the working name too.
// So proposals are applied strongest-evidence-first and a proposal that would
// collide with a name already standing is dropped, not forced through.
//
// The second rule: never invent a distinction to break an existing collision.
// Two chips the model genuinely calls "blue" stay both "blue" — that yields no
// prior, which is the honest outcome. Giving one of them a name the model will
// not say does not produce a match; it produces a CONFIDENT WRONG one, because
// the other chip's stacks would then snap to this chip's denomination. Losing
// the prior costs a fallback to OCR. Inventing one costs a wrong value.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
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

const CACHE = flag('cache', resolve(BACKEND_DIR, 'color-name-photo-cache.json'));
const PLAN = flag('plan', resolve(BACKEND_DIR, 'color-name-plan.json'));
const APPLY = has('apply');
/**
 * Also overwrite names that are already in the model's vocabulary, on the
 * strength of the reference photo alone.
 *
 * Off by default, and that default is a measurement rather than caution for its
 * own sake: hand-checking disagreements between the stored name and the photo,
 * the STORED name was right most of the time. The conservative set only touches
 * names that cannot work as they stand — blank, outside the vocabulary, or
 * duplicated within their event — where the current value is worth zero and any
 * non-colliding replacement is a strict improvement.
 */
const AGGRESSIVE = has('aggressive');
/**
 * Narrow the conservative set to its one certain class: names shared by two
 * denominations in the same event. Excludes blanks and out-of-vocabulary names,
 * which are good bets rather than certainties — see the header.
 *
 * The collision set is derived from live `event_chips`, not from the naming
 * cache, so this works against a cache produced by any version of
 * color-name-from-photo.mjs.
 */
const COLLISIONS_ONLY = has('collisions-only');

if (COLLISIONS_ONLY && AGGRESSIVE) {
    console.error('--collisions-only and --aggressive are opposites; pass one.');
    process.exit(1);
}

// The words the label prompt in count-pipeline.ts offers the model, plus brown.
//
// The prompt's list is an "e.g.", not a closed set, and measurably so: asked to
// name reference photos with that same wording, the model returned `teal` and
// `tan` on its own. So a stored name outside this set is not IMPOSSIBLE to
// match — it is just unlikely to be the word that comes back, which on the
// sample here was about 1 in 79. Treat membership as "probably matchable",
// which is why leaving such a name in place is a cost rather than a disaster.
const MATCHABLE = new Set([
    'white', 'gray', 'black', 'red', 'pink', 'orange',
    'brown', 'gold', 'yellow', 'green', 'blue', 'purple',
]);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (apps/backend/.env.local).');
    process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

/** How much we trust a proposal, for ordering. Higher wins a contested name. */
function evidenceRank(r) {
    if (r.unusablePhoto) return 0;
    if (r.confidence === 'high') return 3;
    if (r.confidence === 'medium') return 2;
    return 1;
}

/**
 * What we would store for one chip, ignoring the rest of its event.
 * The event-level pass afterwards may refuse it.
 */
function proposeFor(chip, named, dupNames) {
    const registered = (chip.color_name ?? '').trim().toLowerCase();

    if (!named) return { name: registered, reason: 'no-photo-evidence', rank: 0 };
    if (named.unusablePhoto) return { name: registered, reason: 'photo-unusable', rank: 0 };
    // The model could not find a chip printed with this denomination, so
    // whatever it named is some OTHER chip in the frame. Its colour says
    // nothing about this row. See the note on `denominationFound`.
    if (named.denominationFound === false) {
        return { name: registered, reason: 'denomination-not-in-photo', rank: 0 };
    }

    const photo = named.photoName;
    const alt = named.alternativeName;
    const rank = evidenceRank(named);

    if (!registered) {
        // A blank cannot collide, so filling it is never a collision fix.
        return COLLISIONS_ONLY
            ? { name: registered, reason: 'kept-blank-collisions-only', rank }
            : { name: photo, reason: 'filled-blank', rank };
    }
    if (photo === registered) return { name: registered, reason: 'agrees', rank };

    // Shared with another denomination in the same event, so it yields no prior
    // for either chip as it stands. Nothing is lost by moving it, and the
    // event-level repair pass refuses the move if it would land on a name that
    // IS working.
    //
    // Tested BEFORE the vocabulary check so `--collisions-only` can keep this
    // class while dropping the other two. For a name that is both duplicated and
    // out-of-vocabulary the proposal is identical either way — same photo name,
    // same rank — so only the reported `reason` changes, and duplication is the
    // stronger of the two justifications.
    if (dupNames.has(registered)) {
        return { name: photo, reason: 'registered-name-duplicated', rank };
    }

    // A name the model never says is worth nothing today, so replacing it can
    // only help — provided the event-level pass does not find a collision.
    if (!MATCHABLE.has(registered)) {
        return COLLISIONS_ONLY
            ? { name: registered, reason: 'kept-unmatchable-collisions-only', rank }
            : { name: photo, reason: 'registered-name-unmatchable', rank };
    }

    // Everything past here is overwriting a name that is ALREADY matchable —
    // i.e. one that may well be working. That is a gamble, and the evidence
    // does not obviously support it: on this data the stored names are right
    // far more often than the reference photos are trustworthy. Photos turned
    // out to contain several chips at once, to be pictures of a computer
    // screen, and in at least one event to carry two rows for the same
    // denomination. So this class is off by default and reported separately.
    if (!AGGRESSIVE) {
        return { name: registered, reason: 'kept-matchable-name-conservative', rank };
    }

    // The model disagrees but offers the stored name as its own second choice,
    // and is not certain. Keeping what is there avoids churn on a coin flip,
    // and the stored name is already matchable.
    if (rank < 3 && alt && alt === registered) {
        return { name: registered, reason: 'arguable-kept-registered', rank };
    }

    if (rank === 3) return { name: photo, reason: 'photo-high-confidence', rank };
    return { name: photo, reason: 'photo-disagrees', rank };
}

async function main() {
    if (!existsSync(CACHE)) {
        console.error(`No naming cache at ${CACHE}. Run color-name-from-photo.mjs first.`);
        process.exit(1);
    }
    const named = JSON.parse(readFileSync(CACHE, 'utf8'));

    const { data: chips, error } = await db
        .from('event_chips')
        .select('id, event_id, value, color, color_name, photo_url')
        .order('event_id')
        .order('value', { ascending: false });
    if (error) throw new Error(`event_chips: ${error.message}`);

    const byEvent = new Map();
    for (const c of chips) {
        if (!byEvent.has(c.event_id)) byEvent.set(c.event_id, []);
        byEvent.get(c.event_id).push(c);
    }

    const decisions = [];
    // Events holding a name that spans two denominations, before and after. This
    // is the number the narrow pass exists to move, so it is counted rather than
    // inferred from the per-chip reasons.
    let eventsCollidingBefore = 0, eventsCollidingAfter = 0;

    for (const [eventId, evChips] of byEvent) {
        /**
         * Distinct DENOMINATIONS carrying each name — the quantity
         * `snapByColorName` actually tests. It builds a Set of values, not of
         * rows, so a name held by three rows that all say 10,000 still resolves
         * to 10,000 and is perfectly usable. 43 chips across 9 events are
         * duplicate registrations of exactly that shape, and counting rows
         * would have condemned every one of them as broken. Only a name
         * spanning two different values yields nothing.
         */
        const valuesFor = (nameOf) => {
            const m = new Map();
            for (const c of evChips) {
                const n = nameOf(c);
                if (!n) continue;
                if (!m.has(n)) m.set(n, new Set());
                m.get(n).add(Number(c.value));
            }
            return m;
        };

        const beforeValues = valuesFor((c) => (c.color_name ?? '').trim().toLowerCase());
        const dupNames = new Set(
            [...beforeValues.entries()].filter(([, vs]) => vs.size > 1).map(([k]) => k)
        );

        const proposals = evChips.map((c) => ({
            chip: c,
            registered: (c.color_name ?? '').trim().toLowerCase(),
            named: named[c.id] ?? null,
            ...proposeFor(c, named[c.id], dupNames),
        }));

        // Start from every proposal accepted, then withdraw the ones that do
        // harm. Greedy first-come assignment is not enough on its own: a rename
        // that gets refused falls back to its registered name, which another
        // rename may already have taken, creating exactly the collision the
        // refusal was meant to avoid. So accept everything and repair to a
        // fixpoint instead.
        const accepted = new Map(proposals.map((p) => [p.chip.id, p.name]));

        for (;;) {
            const after = new Map();
            for (const p of proposals) {
                const n = accepted.get(p.chip.id);
                if (!n) continue;
                if (!after.has(n)) after.set(n, new Set());
                after.get(n).add(Number(p.chip.value));
            }

            // A name is harmed when it now spans more denominations than it did
            // before: 1 -> 2 destroys a working prior, 0 -> 2 wastes two renames.
            let repaired = false;
            for (const [name, values] of after) {
                if (values.size < 2) continue;
                if (values.size <= (beforeValues.get(name)?.size ?? 0)) continue; // no worse

                // Withdraw the weakest-evidence chip that MOVED INTO this name.
                const movers = proposals
                    .filter((p) => accepted.get(p.chip.id) === name && p.registered !== name)
                    .sort((a, b) => a.rank - b.rank || b.chip.value - a.chip.value);
                if (!movers.length) continue; // pre-existing collision, nothing to undo

                const loser = movers[0];
                accepted.set(loser.chip.id, loser.registered);
                loser.reason = `rejected-would-collide-with-${name}`;
                loser.name = loser.registered;
                repaired = true;
                break;
            }
            if (!repaired) break;
        }

        const settled = accepted;
        const afterValues = new Map();
        for (const p of proposals) {
            const n = settled.get(p.chip.id);
            if (!n) continue;
            if (!afterValues.has(n)) afterValues.set(n, new Set());
            afterValues.get(n).add(Number(p.chip.value));
        }

        if (dupNames.size > 0) eventsCollidingBefore++;
        if ([...afterValues.values()].some((vs) => vs.size > 1)) eventsCollidingAfter++;

        for (const p of proposals) {
            const final = settled.get(p.chip.id) ?? p.registered;
            // A stored name earns its keep only if the model might say it AND it
            // points at exactly one denomination. Either half missing and
            // snapByColorName returns null.
            const wasUsable = !!p.registered
                && MATCHABLE.has(p.registered)
                && (beforeValues.get(p.registered)?.size ?? 0) === 1;
            const isUsable = !!final
                && MATCHABLE.has(final)
                && (afterValues.get(final)?.size ?? 0) === 1;
            decisions.push({
                id: p.chip.id,
                eventId,
                value: p.chip.value,
                from: p.registered,
                to: final,
                changed: final !== p.registered,
                reason: p.reason,
                confidence: p.named?.confidence ?? null,
                photoName: p.named?.photoName ?? null,
                alternativeName: p.named?.alternativeName ?? null,
                denominationFound: p.named?.denominationFound ?? null,
                hex: p.chip.color,
                photoUrl: p.chip.photo_url,
                wasMatchable: !!p.registered && MATCHABLE.has(p.registered),
                isMatchable: !!final && MATCHABLE.has(final),
                wasUsable,
                isUsable,
            });
        }
    }

    // ---- report ----
    const changed = decisions.filter((d) => d.changed);
    const rejected = decisions.filter((d) => d.reason.startsWith('rejected-'));
    const matchableBefore = decisions.filter((d) => d.wasMatchable).length;
    const matchableAfter = decisions.filter((d) => d.isMatchable).length;
    const usableBefore = decisions.filter((d) => d.wasUsable).length;
    const usableAfter = decisions.filter((d) => d.isUsable).length;
    const broke = decisions.filter((d) => d.wasUsable && !d.isUsable);

    const mode = COLLISIONS_ONLY ? ' (collisions only)' : AGGRESSIVE ? ' (aggressive)' : ' (conservative)';
    console.log(`\n  colour-name fix plan${mode}`);
    console.log(`  ${decisions.length} chips across ${byEvent.size} events\n`);
    console.log(`  changing                       ${String(changed.length).padStart(4)}`);
    console.log(`  unchanged                      ${String(decisions.length - changed.length).padStart(4)}`);
    console.log(`  renames refused (would collide)${String(rejected.length).padStart(4)}`);
    console.log();
    console.log(`  name in model vocabulary   ${String(matchableBefore).padStart(4)} -> ${matchableAfter}`);
    console.log(`  USABLE PRIOR (in vocab + one denomination)  ${String(usableBefore).padStart(4)} -> ${usableAfter}`);
    console.log(`  priors broken by this plan ${String(broke.length).padStart(4)}   (must be 0)`);
    // The narrow pass is judged on this line, not on the chip counts: a
    // collision resolved is a prior recovered for the OTHER denomination too.
    console.log(`  EVENTS with a name spanning 2 denominations ${String(eventsCollidingBefore).padStart(4)} -> ${eventsCollidingAfter}`);

    const reasons = new Map();
    for (const d of decisions) reasons.set(d.reason, (reasons.get(d.reason) ?? 0) + 1);
    console.log('\n  by reason:');
    [...reasons.entries()].sort((a, b) => b[1] - a[1])
        .forEach(([k, v]) => console.log(`    ${String(v).padStart(4)}  ${k}`));

    const moves = new Map();
    for (const d of changed) {
        const k = `${d.from || '(blank)'} -> ${d.to}`;
        moves.set(k, (moves.get(k) ?? 0) + 1);
    }
    console.log('\n  most common changes:');
    [...moves.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
        .forEach(([k, v]) => console.log(`    ${String(v).padStart(4)}  ${k}`));

    writeFileSync(PLAN, JSON.stringify({
        generatedBy: 'color-name-fix',
        cache: CACHE,
        applied: false,
        // Every prior value, so this file alone can undo the batch.
        decisions,
    }, null, 2));
    console.log(`\n  plan written to ${PLAN}`);

    if (!APPLY) {
        console.log('  dry run — re-run with --apply to write.\n');
        return;
    }

    const writes = changed;
    console.log(`\n  applying ${writes.length} updates...`);
    let ok = 0, fail = 0;
    const queue = [...writes];
    const workers = Array.from({ length: Math.min(8, queue.length || 1) }, async () => {
        while (queue.length) {
            const d = queue.shift();
            const { error: upErr } = await db
                .from('event_chips')
                .update({ color_name: d.to })
                .eq('id', d.id);
            if (upErr) { fail++; console.error(`  ! ${d.id}: ${upErr.message}`); }
            else ok++;
        }
    });
    await Promise.all(workers);

    writeFileSync(PLAN, JSON.stringify({
        generatedBy: 'color-name-fix',
        cache: CACHE,
        applied: true,
        appliedAt: new Date().toISOString(),
        decisions,
    }, null, 2));

    console.log(`  ${ok} written, ${fail} failed`);
    console.log(`  plan (with prior values for undo): ${PLAN}\n`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
