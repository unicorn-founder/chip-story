#!/usr/bin/env node
//
// Name every registered chip's colour by showing the model its own reference
// photo, using the same wording the counting pipeline uses at count time.
//
//   node scripts/color-name-from-photo.mjs                    # all events
//   node scripts/color-name-from-photo.mjs --events a,b       # just these events
//   node scripts/color-name-from-photo.mjs --ids a,b,c        # events owning these chips
//   node scripts/color-name-from-photo.mjs --limit 20         # first N events
//   node scripts/color-name-from-photo.mjs --cache out.json   # where to cache
//
// WHY NOT THE HEX. `event_chips.color` is sampled from the reference photo's
// pixels, and on this data it is badly contaminated by ambient light: a
// light-blue ARIA chip photographed under a red table lamp samples as #f3c17d,
// a plainly yellow WSOP chip as #ca9702 ("gold"), a red one as #b34859
// ("pink"). Spot-checking six disagreements between the stored name and the
// hex-derived one, the stored NAME was right five times. Renaming from the hex
// would have replaced correct names with lighting artefacts.
//
// The model is not fooled the same way — it names the object, not the pixel —
// and, more to the point, it is the thing whose output has to match. What
// `snapByColorName` compares is Claude's read against this stored string, by
// lowercase equality. Asking the same model, with the same vocabulary line,
// what colour this chip is makes the stored name a prediction of what it will
// say when it meets that chip in a stack. That is the property we actually
// need; "accurate to a human" is only a proxy for it.
//
// WHY ONE CALL PER EVENT, NOT PER CHIP (2026-08-17). `snapByColorName` accepts a
// name only when it identifies exactly ONE denomination in that event, so a name
// shared by two denominations is worth nothing — the stack loses the colour
// prior entirely and falls to `colorMatch`, which runs 70.7% against
// colorName's 91.6%. Naming each chip from its own photo in isolation cannot
// prevent that: two genuinely different blues are each, independently, "Blue".
//
// Measured on the labelled set before this change: 18 of 135 events had a name
// mapping to two or more denominations, trapping 39 denominations. The 58 eval
// stacks sitting on a trapped denomination scored 63.8% on denomination against
// 86.1% for the rest — and `colorName` fired on exactly ZERO of them, which is
// the mechanism, not a coincidence. Almost every collision is a factor-of-ten
// pair (blue = 100/1000, pink = 100/500, white = 100/10000), so a wrong pick
// costs an order of magnitude on the total.
//
// Distinguishability is a property of the SET, so the set is what gets named:
// one call per event, every reference photo in the message, and the model is
// told the names must separate these denominations from each other.
//
// IMPORTANT — the base vocabulary is preferred over a qualifier. `snapByColorName`
// matches by exact lowercase equality against what the pipeline says at COUNT
// time, and the count-time prompt offers the simple vocabulary in VOCAB_LINE. A
// stored "Navy" that the pipeline will always read as "Blue" matches nothing, so
// qualifying a name is a last resort: the first ask is to separate the chips
// using two DIFFERENT base names (a pink/pink pair is usually really Red and
// Pink, and a model seeing both photos at once can say so). Qualified names only
// start paying off once the count-time read is given the event's registered
// names as a closed vocabulary; until then they are inert, not harmful.
//
// Results are cached by CHIP id — unchanged, so `color-name-fix.mjs` reads this
// file exactly as before. This script never writes to the database.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import sharp from 'sharp';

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

const CACHE = flag('cache', resolve(BACKEND_DIR, 'color-name-photo-cache.json'));
const LIMIT = Number(flag('limit', '0')) || 0;
const ONLY_IDS = flag('ids') ? new Set(flag('ids').split(',').map((s) => s.trim())) : null;
const ONLY_EVENTS = flag('events') ? new Set(flag('events').split(',').map((s) => s.trim())) : null;
const CONCURRENCY = Number(flag('concurrency', '4'));

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (apps/backend/.env.local).');
    process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

// The vocabulary line is copied verbatim from readLabel() in count-pipeline.ts.
// If that line changes, this must change with it — the whole point is that the
// stored name is drawn from the same vocabulary the pipeline will produce.
const VOCAB_LINE = `a simple English name for the chip's dominant edge/rim colour (e.g. Red, Orange, Pink, Gold, Yellow, Green, Blue, Purple, Black, White, Gray)`;

/** The base vocabulary as a set, so a qualified name ("light blue") can be told
 *  apart from a plain one ("blue") when reporting how many chips needed one. */
const BASE_VOCAB = new Set(
    ['red', 'orange', 'pink', 'gold', 'yellow', 'green', 'blue', 'purple', 'black', 'white', 'gray']
);

const chipSchema = z.object({
    /** Which denomination this entry is for. The join key back to the chip row —
     *  the model is given the list, so it echoes one value per entry. */
    value: z.number().int().positive(),
    colorName: z.string(),
    /** The next most defensible name. Kept for `color-name-fix.mjs`, which uses
     *  it to break a tie the primary names could not. */
    alternativeName: z.string().optional(),
    /** The model's own read of how clear-cut this is. Low confidence is a
     *  request for a human to look, not a reason to discard the answer. */
    confidence: z.enum(['high', 'medium', 'low']),
    /**
     * Whether a chip printed with THIS denomination was actually located.
     *
     * This is the load-bearing field. Many of these "reference" photos are not
     * a single centred chip at all — they are table shots with three or four
     * chips in frame, and several are photographs of a computer screen showing
     * another photo. An earlier version of this script told the model the
     * subject was "the chip in the centre"; on a Grand Casino event that
     * centred a blue 1,000 while the registered 10,000 chip sat at the top
     * right, it dutifully named the wrong chip and would have overwritten a
     * CORRECT stored name with it. The denomination is printed on the face, so
     * anchoring on the number rather than the position is what makes the answer
     * about the right chip.
     */
    denominationFound: z.boolean(),
    /** Set when the photo cannot settle the question at all — nothing in view,
     *  hopelessly blurred, too dark. A data problem, not a naming problem. */
    unusablePhoto: z.boolean(),
});

const eventSchema = z.object({
    /** One entry per denomination shown, in any order. */
    chips: z.array(chipSchema),
    /** Set when two denominations in this event genuinely cannot be separated by
     *  colour — identical chips, or both unusable photos. An honest admission is
     *  worth more than two names invented to satisfy the uniqueness rule, since
     *  a wrong unique name is silently wrong where a collision is at least
     *  visible as a collision. */
    inseparable: z.boolean().optional(),
});

async function fetchChipImage(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    // Same normalisation the pipeline applies before inference: bake EXIF
    // rotation in, then shrink. 768px is plenty for naming a colour and keeps
    // the whole run cheap.
    const out = await sharp(buf)
        .rotate()
        .resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
    return out.toString('base64');
}

const fmt = (v) => Number(v).toLocaleString('en-US');

/** Build the interleaved image+caption content for one event's chips. */
function buildContent(chips, images, extraNote) {
    const content = [];
    chips.forEach((chip, i) => {
        content.push({ type: 'image', image: images[i], mediaType: 'image/jpeg' });
        content.push({
            type: 'text',
            text: `The photo above is the registered reference for the ${fmt(chip.value)} chip.`,
        });
    });

    const list = chips.map((c) => fmt(c.value)).join(', ');
    content.push({
        type: 'text',
        text: `
These ${chips.length} photos are the registered reference photos for the ${chips.length}
chip denominations in ONE poker event: ${list}. Name the colour of each.

FIRST, in each photo, find the chip it is the reference for. Several chips are
often in frame, and the one you want is NOT necessarily the largest or the most
central — it is the one whose printed face value matches that photo's caption. It
may be printed with or without a thousands separator, or with the digits partly
hidden by glare or another chip. Some of these photos are pictures of a computer
screen showing another photo; read them the same way.

For each denomination return an entry with "value" set to that denomination, so
the entries can be matched back. Return exactly one entry per denomination listed
above, and no entries for anything else.

Set "denominationFound": true if you located a chip printed with that entry's
value, false if you did not. If false, name the most prominent chip in that photo
instead and say so with low confidence — do not guess which one was meant.

Return "colorName" for each: ${VOCAB_LINE}. Do NOT return a hex colour.

Name the colour of the CHIP ITSELF, not the colour the light is painting on it.
These photos are taken at real tables, often under strong warm or coloured
lighting, and the raw pixels are frequently misleading — a light blue chip under
a red lamp samples as orange. Judge each chip's own colour the way a person
handing it to you would name it. Ignore the small printed inlay in the middle,
any white or contrasting edge spots, and any glare.

THE NAMES MUST SEPARATE THESE DENOMINATIONS FROM EACH OTHER. Downstream, a
colour name is only usable when it identifies exactly one denomination in the
event, so two chips sharing a name makes BOTH useless. You are seeing all of
them together precisely so you can tell them apart.

Resolve any clash in this order:

1. PREFER TWO DIFFERENT BASE NAMES. Look at the pair side by side and pick the
   more accurate name for each from the vocabulary above. A pair that a
   one-at-a-time pass called "Pink" and "Pink" is usually really Red and Pink,
   or Pink and Purple — seen together, the warmer or darker one is nameable.
   This is by far the best outcome: both names stay in the vocabulary the reader
   already uses.
2. ONLY IF no two base names are honest for the pair, qualify the weaker one
   with a plain modifier — "Light Blue" and "Navy", "Dark Red" and "Red". Use
   this sparingly; a qualifier is less useful downstream than a base name.
3. If two denominations genuinely cannot be separated by colour — the chips
   really are the same colour, or their photos are unusable — set
   "inseparable": true and give your honest names even though they repeat. Do
   NOT invent a difference you cannot see. A wrong unique name is silently
   wrong; a repeat is at least visibly a repeat.

Also return "alternativeName" for each: the next most defensible name for the
same chip. If the colour is unmistakable, repeat the primary name.

Return "confidence": "high" if the colour is unmistakable, "medium" if lighting
or wear makes it arguable, "low" if you are close to guessing.

Return "unusablePhoto": true only for a photo that cannot settle the question at
all — no chip in view, hopelessly blurred, or so dark nothing is discernible.
${extraNote ? `\n${extraNote}` : ''}
`.trim(),
    });
    return content;
}

async function nameEvent(chips, images, extraNote = null) {
    const { output } = await generateText({
        model: 'anthropic/claude-sonnet-4.6',
        messages: [{ role: 'user', content: buildContent(chips, images, extraNote) }],
        output: Output.object({ schema: eventSchema }),
    });
    return output;
}

/** Names that identify more than one denomination in the returned set. */
function collisions(entries) {
    const byName = new Map();
    for (const e of entries) {
        const k = (e.colorName ?? '').trim().toLowerCase();
        if (!k) continue;
        byName.set(k, [...(byName.get(k) ?? []), e.value]);
    }
    return [...byName.entries()].filter(([, vals]) => new Set(vals).size > 1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, label, tries = 3) {
    let lastErr;
    for (let i = 0; i < tries; i++) {
        try {
            return await fn();
        } catch (e) {
            lastErr = e;
            const msg = e instanceof Error ? e.message : String(e);
            // A dead AI Gateway (402, out of credit) is not a transient error and
            // retrying it just burns time — see the root CLAUDE.md. Surface it.
            if (/402|payment|credit/i.test(msg)) throw new Error(`AI Gateway looks unfunded: ${msg}`);
            if (i < tries - 1) await sleep(500 * 2 ** i);
        }
    }
    throw new Error(`${label}: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

/**
 * Name one event, then CHECK the uniqueness rule the whole change exists to
 * satisfy rather than assuming the instruction was followed. A surviving clash
 * gets one targeted second attempt naming the offending pair; if it survives
 * that too it is reported, not written silently.
 */
async function resolveEvent(chips, images) {
    let out = await withRetry(() => nameEvent(chips, images), 'name');
    let clashes = collisions(out.chips ?? []);

    if (clashes.length && !out.inseparable) {
        const detail = clashes
            .map(([name, vals]) => `"${name}" was returned for ${vals.map(fmt).join(' and ')}`)
            .join('; ');
        const note = `
Your previous answer for this event reused a name across denominations: ${detail}.
That makes those denominations unusable downstream. Look at those photos again
side by side and separate them — two different base names if you honestly can,
a plain qualifier on one if you cannot. If they truly are the same colour, keep
the repeat and set "inseparable": true.`.trim();
        out = await withRetry(() => nameEvent(chips, images, note), 'name-retry');
        clashes = collisions(out.chips ?? []);
    }
    return { out, clashes };
}

async function main() {
    const { data: chips, error } = await db
        .from('event_chips')
        .select('id, event_id, value, color, color_name, photo_url')
        .order('event_id')
        .order('value', { ascending: false });
    if (error) throw new Error(`event_chips: ${error.message}`);

    const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};

    // Group by event. A chip with no reference photo cannot be named, but its
    // siblings still can — and its denomination is still listed in the prompt so
    // the model knows what else is in play.
    const byEvent = new Map();
    for (const c of chips) {
        if (ONLY_EVENTS && !ONLY_EVENTS.has(c.event_id)) continue;
        byEvent.set(c.event_id, [...(byEvent.get(c.event_id) ?? []), c]);
    }
    if (ONLY_IDS) {
        const keep = new Set(chips.filter((c) => ONLY_IDS.has(c.id)).map((c) => c.event_id));
        for (const k of [...byEvent.keys()]) if (!keep.has(k)) byEvent.delete(k);
    }

    let events = [...byEvent.entries()]
        .map(([eventId, all]) => ({ eventId, all, withPhoto: all.filter((c) => c.photo_url) }))
        .filter((e) => e.withPhoto.length > 0)
        // An event is done when every photographed chip in it is cached. Naming
        // is joint, so it is all-or-nothing per event, not per chip.
        .filter((e) => !e.withPhoto.every((c) => cache[c.id]));
    if (LIMIT) events = events.slice(0, LIMIT);

    const noPhoto = chips.filter((c) => !c.photo_url).length;
    console.log(`  ${chips.length} chips in ${byEvent.size} events, ${noPhoto} without a photo`);
    console.log(`  ${Object.keys(cache).length} chips cached`);
    console.log(`  naming ${events.length} event(s) at concurrency ${CONCURRENCY}\n`);

    let done = 0, failed = 0, unresolved = 0, qualified = 0, inseparable = 0;
    const queue = [...events];
    const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length || 1) }, async () => {
        while (queue.length) {
            const ev = queue.shift();
            try {
                const images = [];
                for (const c of ev.withPhoto) images.push(await fetchChipImage(c.photo_url));

                const { out, clashes } = await resolveEvent(ev.withPhoto, images);
                const byValue = new Map((out.chips ?? []).map((e) => [Number(e.value), e]));

                // Which of the CURRENTLY REGISTERED names collided. A rename on a
                // colliding chip is justified by construction — the old name was
                // provably unusable. A rename on a non-colliding chip is the model
                // disagreeing with a stored name that was already fine, and on this
                // data the stored name has usually won. Review needs to tell them
                // apart, so the distinction is recorded rather than left implicit.
                const registeredClashes = new Set(
                    collisions(
                        ev.withPhoto.map((c) => ({
                            colorName: (c.color_name ?? '').trim().toLowerCase(),
                            value: Number(c.value),
                        }))
                    ).map(([name]) => name)
                );

                let missing = 0;
                for (const chip of ev.withPhoto) {
                    const e = byValue.get(Number(chip.value));
                    if (!e) { missing++; continue; }
                    const name = (e.colorName ?? '').trim().toLowerCase();
                    if (name && !BASE_VOCAB.has(name)) qualified++;
                    // Cache shape is per chip and unchanged, so color-name-fix.mjs
                    // reads this file exactly as it did before.
                    cache[chip.id] = {
                        eventId: chip.event_id,
                        value: chip.value,
                        registered: (chip.color_name ?? '').trim().toLowerCase(),
                        hex: chip.color,
                        photoUrl: chip.photo_url,
                        photoName: name,
                        alternativeName: (e.alternativeName ?? '').trim().toLowerCase() || null,
                        confidence: e.confidence,
                        denominationFound: e.denominationFound,
                        unusablePhoto: e.unusablePhoto,
                        // Joint-naming provenance. Extra keys only — nothing that
                        // color-name-fix.mjs reads has changed.
                        namedJointly: true,
                        eventDenominations: ev.withPhoto.map((c) => Number(c.value)),
                        collisionUnresolved: clashes.length > 0,
                        eventInseparable: out.inseparable === true,
                        /** The registered name was shared with another denomination,
                         *  so it was provably unusable and a rename here is safe. */
                        wasCollidingRegistered: registeredClashes.has((chip.color_name ?? '').trim().toLowerCase()),
                    };
                }
                if (out.inseparable === true) inseparable++;
                if (clashes.length) {
                    unresolved++;
                    const detail = clashes.map(([n, v]) => `${n} -> ${v.map(fmt).join('/')}`).join(', ');
                    console.error(`  ! ${ev.eventId}: name still shared after retry (${detail})`);
                }
                if (missing) console.error(`  ! ${ev.eventId}: ${missing} denomination(s) missing from the reply`);
            } catch (e) {
                failed++;
                const msg = e instanceof Error ? e.message : String(e);
                console.error(`  ! ${ev.eventId}: ${msg}`);
                if (/unfunded/.test(msg)) { queue.length = 0; break; }
            }
            done++;
            if (done % 10 === 0) {
                writeFileSync(CACHE, JSON.stringify(cache, null, 2));
                console.log(`  ${done}/${events.length} events`);
            }
        }
    });
    await Promise.all(workers);
    writeFileSync(CACHE, JSON.stringify(cache, null, 2));

    console.log(`\n  done: ${done - failed} event(s) named, ${failed} failed`);
    console.log(`  cache: ${CACHE}\n`);

    const rows = Object.values(cache);
    const agree = rows.filter((r) => r.photoName === r.registered).length;
    const unusable = rows.filter((r) => r.unusablePhoto).length;
    const notFound = rows.filter((r) => r.denominationFound === false).length;
    const lowConf = rows.filter((r) => r.confidence === 'low').length;
    console.log(`  photo name == registered name   ${agree}/${rows.length}  (${((agree / rows.length) * 100).toFixed(1)}%)`);
    console.log(`  denomination not found in photo ${notFound}   (naming an unknown chip — do not write)`);
    console.log(`  unusable photos                 ${unusable}`);
    console.log(`  low confidence                  ${lowConf}`);

    // The uniqueness rule, checked over the CACHE rather than trusted per call —
    // this is the number the change exists to move.
    const perEvent = new Map();
    for (const r of rows) perEvent.set(r.eventId, [...(perEvent.get(r.eventId) ?? []), r]);
    let stillColliding = 0;
    for (const [, rs] of perEvent) if (collisions(rs.map((r) => ({ colorName: r.photoName, value: r.value }))).length) stillColliding++;
    console.log(`\n  events with a name shared by 2+ denominations   ${stillColliding}/${perEvent.size}`);
    console.log(`  events the model called inseparable             ${inseparable}`);
    console.log(`  events unresolved after the retry               ${unresolved}`);
    console.log(`  chips needing a qualifier (not base vocabulary) ${qualified}`);

    // Split the renames the way review needs them. Fixing a collision is the
    // point of this pass; disagreeing with a name that was already unique is a
    // separate, weaker claim, and on this data the stored name usually won.
    const renames = rows.filter((r) => r.photoName && r.photoName !== r.registered);
    const justified = renames.filter((r) => r.wasCollidingRegistered).length;
    console.log(`\n  renames that fix a collision (safe)             ${justified}`);
    console.log(`  renames on an already-unique name (REVIEW)      ${renames.length - justified}`);
    console.log(`    of those, low/medium confidence               ${renames.filter((r) => !r.wasCollidingRegistered && r.confidence !== 'high').length}`);
    console.log(`\n  Next: review and write with scripts/color-name-fix.mjs --cache ${CACHE}\n`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
