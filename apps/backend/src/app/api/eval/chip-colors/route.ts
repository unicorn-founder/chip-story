// Registered chip colours — read for review, PATCH to correct.
//
// WHY THIS EXISTS. `snapByColorName` resolves a denomination by matching the
// label model's read colour name against `event_chips.color_name`, and accepts it
// only when that name identifies exactly ONE denomination in the event. On the
// first clean-gateway run the colour-name tier scored 91.1% against colour
// matching's 64.6%, so a name that cannot match costs a stack its best remaining
// prior. 39 chips currently carry a name shared with another denomination and are
// worth nothing as they stand.
//
// Correcting those is a judgement call on a photograph, which is a human task —
// hence a UI rather than another script. What the endpoint adds on top of a bare
// UPDATE is the two rules that make an edit safe:
//
//   1. NEVER CREATE A COLLISION. An event holding "teal" (worth nothing) and
//      "green" (working) is made strictly WORSE by renaming teal->green: the
//      collision destroys the working name too. A PATCH that would land on a name
//      already held by a different denomination is rejected, not applied.
//   2. WARN, DO NOT BLOCK, on a name outside the label prompt's vocabulary. The
//      prompt's list is an "e.g." and the model has returned `teal` and `tan`
//      unprompted, so such a name is unlikely-to-match rather than impossible.
//      That is the operator's call to make with the photo in front of them.
//
// The hex in `event_chips.color` is deliberately editable too: it is sampled from
// the reference photo's pixels under table lighting and is often badly wrong — a
// light blue chip under a warm lamp samples as #f3c17d. It only feeds the colour
// MATCH tier, which no longer sets a value (see COLOR_MATCH_SETS_VALUE), so a
// correction here is cosmetic for now and honest data later.
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The words the label prompt in count-pipeline.ts offers the model, plus brown.
 *  Kept in sync with the same list in color-name-fix.mjs. */
const MATCHABLE = new Set([
    'white', 'gray', 'black', 'red', 'pink', 'orange',
    'brown', 'gold', 'yellow', 'green', 'blue', 'purple',
]);

const HEX = /^#[0-9a-fA-F]{6}$/;

interface ChipRow {
    id: string;
    event_id: string;
    value: number;
    color: string | null;
    color_name: string | null;
    photo_url: string | null;
}

/**
 * Distinct DENOMINATIONS carrying each name within one event — the quantity
 * snapByColorName actually tests. It builds a Set of values, not of rows, so a
 * name held by three rows that all say 10,000 still resolves to 10,000 and is
 * perfectly usable; 43 chips across 9 events are duplicate registrations of
 * exactly that shape. Only a name spanning two different values yields nothing.
 */
function valuesByName(chips: ChipRow[]): Map<string, Set<number>> {
    const m = new Map<string, Set<number>>();
    for (const c of chips) {
        const n = (c.color_name ?? '').trim().toLowerCase();
        if (!n) continue;
        if (!m.has(n)) m.set(n, new Set());
        m.get(n)!.add(Number(c.value));
    }
    return m;
}

export async function GET(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const db = getSupabaseAdmin();
        const { data: chips, error } = await db
            .from('event_chips')
            .select('id, event_id, value, color, color_name, photo_url')
            .order('event_id')
            .order('value', { ascending: false });
        if (error) throw new Error(error.message);

        // Event names make the list navigable. `events` is the authoritative
        // source; an eval label is a fallback for events with no name set.
        const { data: events } = await db.from('events').select('id, name');
        const nameById = new Map((events ?? []).map((e) => [e.id, e.name as string | null]));
        const { data: cases } = await db.from('eval_cases').select('event_id, label');
        for (const c of cases ?? []) {
            if (c.event_id && !nameById.get(c.event_id)) nameById.set(c.event_id, c.label as string | null);
        }

        const rows = (chips ?? []) as ChipRow[];
        const byEvent = new Map<string, ChipRow[]>();
        for (const c of rows) byEvent.set(c.event_id, [...(byEvent.get(c.event_id) ?? []), c]);

        const out = [...byEvent.entries()].map(([eventId, list]) => {
            const vbn = valuesByName(list);
            return {
                eventId,
                eventName: nameById.get(eventId) ?? null,
                chips: list.map((c) => {
                    const name = (c.color_name ?? '').trim().toLowerCase();
                    const shared = name ? (vbn.get(name)?.size ?? 0) > 1 : false;
                    return {
                        id: c.id,
                        value: Number(c.value),
                        color: c.color,
                        colorName: c.color_name,
                        photoUrl: c.photo_url,
                        /** Shared with another denomination — yields no prior. */
                        collides: shared,
                        /** Probably not a word the model will say. */
                        unmatchable: !!name && !MATCHABLE.has(name),
                        blank: !name,
                    };
                }),
            };
        });

        return NextResponse.json({ vocabulary: [...MATCHABLE].sort(), events: out });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }
}

export async function PATCH(req: NextRequest) {
    if (!evalAuthed(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const body = await req.json();
        const id = typeof body?.id === 'string' ? body.id : null;
        if (!id) return NextResponse.json({ error: 'id is required.' }, { status: 400 });

        const hasName = Object.prototype.hasOwnProperty.call(body, 'colorName');
        const hasColor = Object.prototype.hasOwnProperty.call(body, 'color');
        if (!hasName && !hasColor) {
            return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
        }

        const db = getSupabaseAdmin();
        const { data: target, error: findErr } = await db
            .from('event_chips')
            .select('id, event_id, value, color, color_name, photo_url')
            .eq('id', id)
            .single();
        if (findErr || !target) return NextResponse.json({ error: 'Chip not found.' }, { status: 404 });

        const update: { color_name?: string | null; color?: string | null } = {};
        const warnings: string[] = [];

        if (hasName) {
            const raw = body.colorName == null ? '' : String(body.colorName).trim().toLowerCase();
            if (raw.length > 40) {
                return NextResponse.json({ error: 'Colour name is too long (40 max).' }, { status: 400 });
            }

            if (raw) {
                // Rule 1: a rename must never land on a name another denomination
                // in this event already holds. Rejected rather than applied —
                // silently destroying a working prior is the one outcome worse
                // than leaving a bad name in place.
                const { data: siblings, error: sibErr } = await db
                    .from('event_chips')
                    .select('id, event_id, value, color, color_name, photo_url')
                    .eq('event_id', target.event_id);
                if (sibErr) throw new Error(sibErr.message);

                const clash = (siblings ?? []).find(
                    (s) =>
                        s.id !== target.id &&
                        Number(s.value) !== Number(target.value) &&
                        (s.color_name ?? '').trim().toLowerCase() === raw
                );
                if (clash) {
                    return NextResponse.json(
                        {
                            error:
                                `"${raw}" is already the name for ${Number(clash.value).toLocaleString('en-US')} ` +
                                `in this event. Two denominations sharing a name makes BOTH unusable — ` +
                                `pick a name that separates them, or rename that one first.`,
                            conflictsWith: { id: clash.id, value: Number(clash.value) },
                        },
                        { status: 409 }
                    );
                }

                if (!MATCHABLE.has(raw)) {
                    warnings.push(
                        `"${raw}" is outside the vocabulary the label prompt offers, so the model is ` +
                        `unlikely to return it — the name may never match at count time. Saved anyway.`
                    );
                }
            } else {
                warnings.push('Cleared the name — this chip now has no colour prior at all.');
            }

            update.color_name = raw || null;
        }

        if (hasColor) {
            const raw = body.color == null ? '' : String(body.color).trim();
            if (raw && !HEX.test(raw)) {
                return NextResponse.json({ error: 'Colour must be #rrggbb.' }, { status: 400 });
            }
            update.color = raw ? raw.toLowerCase() : null;
        }

        const { error: upErr } = await db.from('event_chips').update(update).eq('id', id);
        if (upErr) throw new Error(upErr.message);

        return NextResponse.json({
            ok: true,
            id,
            previous: { colorName: target.color_name, color: target.color },
            applied: update,
            warnings,
        });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }
}
