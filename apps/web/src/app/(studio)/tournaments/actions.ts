'use server';

// src/app/(studio)/tournaments/actions.ts
//
// Every tournament write the web app makes, as Server Actions. They mirror the
// mobile app's writes column for column (app/add-event.tsx, services/events.ts:
// insertTypedSnapshot, updateSnapshot, deleteSnapshot, finishEvent;
// app/chip-detail.tsx for a counted stack; components/event/chip-capture.ts
// and app/event-chips.tsx for chips; services/moments.ts for notes) and go
// through the user's session, so RLS checks ownership on every row.
//
// The form actions take the previous form state and the FormData
// (useActionState), return { error, values } to show on the form, or redirect
// on success. The rest (a scanned stack, a note, the chips set) are called from
// client code with plain arguments and answer { error } instead, so the page
// can toast and stay where it is.

import { redirect } from 'next/navigation';
import { stillPath, type StillKind } from '@/lib/stills';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { safeNextPath } from '@/lib/safe-redirect';
import { CURRENCIES } from '@/lib/format';
import type { EventResult, GameType } from '@/lib/events';
import { normalizeColorName } from '@/components/tournaments/lib';

/**
 * A failed action's message, and what was submitted: React resets a form's
 * fields after its action runs, so the forms put these back as their defaults
 * rather than make someone retype everything over one bad field.
 */
export type FormState = { error: string; values: Record<string, string> } | null;

const fail = (error: string, form: FormData): FormState => ({
    error,
    // React's own `$ACTION_…` fields ride along in the FormData; leave them out.
    values: Object.fromEntries([...form.entries()].filter(([k, v]) => typeof v === 'string' && !k.startsWith('$'))) as Record<string, string>,
});

const GAME_TYPES: GameType[] = ['tournament', 'cash', 'home'];
const RESULTS: EventResult[] = ['busted', 'cashed', 'won'];

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

/** "68,200" / "68 200" / "68200" → 68200; empty or not a whole number → null. */
function count(form: FormData, key: string): number | null {
    const digits = text(form, key).replace(/[\s,.'’]/g, '');
    if (!/^\d+$/.test(digits)) return null;
    const n = parseInt(digits, 10);
    return Number.isSafeInteger(n) ? n : null;
}

/** The chips set a form sends as JSON in `chips`: whole positive values, a colour name or none. */
function chipRows(raw: string): { value: number; color_name: string | null }[] {
    let parsed: unknown;
    try { parsed = JSON.parse(raw || '[]'); } catch { return []; }
    if (!Array.isArray(parsed)) return [];
    return parsed
        .map((c) => ({ value: Number((c as { value?: unknown }).value), color_name: String((c as { colorName?: unknown }).colorName ?? '').trim() }))
        .filter((c) => Number.isSafeInteger(c.value) && c.value > 0)
        .map((c) => ({ value: c.value, color_name: c.color_name ? normalizeColorName(c.color_name).slice(0, 40) : null }));
}

async function signedIn() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect('/login');
    return { supabase, user };
}

export async function createEvent(_: FormState, form: FormData): Promise<FormState> {
    const name = text(form, 'name');
    const gameType = text(form, 'game_type') as GameType;
    const date = text(form, 'date');
    const currency = text(form, 'currency');
    const startingStack = count(form, 'starting_stack');
    const playingNow = form.get('playing_now') === 'on';

    if (!name) return fail('Give the tournament a name.', form);
    if (!GAME_TYPES.includes(gameType)) return fail('Choose what you are playing.', form);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Choose the date.', form);
    if (!CURRENCIES.includes(currency)) return fail('Choose a currency.', form);
    if (playingNow && !startingStack) return fail('Add your starting stack to start tracking it now.', form);

    const { supabase, user } = await signedIn();
    const { data: event, error } = await supabase
        .from('events')
        .insert({
            user_id: user.id,
            name,
            location: text(form, 'location') || null,
            date,
            currency,
            buy_in: count(form, 'buy_in'),
            starting_stack: startingStack,
            game_type: gameType,
            field_size: gameType === 'tournament' ? count(form, 'field_size') || null : null,
        })
        .select('id')
        .single();
    if (error || !event) {
        console.error('[web] create event failed', error);
        return fail('Could not create the tournament. Try again.', form);
    }

    // The chips set, as the phone's saveEventChips writes it for a chip typed
    // in by hand: the colour's English name, no photo, and `color` left for the
    // backend to derive.
    const chips = chipRows(text(form, 'chips'));
    if (chips.length > 0) {
        const { error: chipsError } = await supabase.from('event_chips').insert(
            chips.map((c) => ({ event_id: event.id, value: c.value, color: null, color_name: c.color_name, photo_url: null })),
        );
        if (chipsError) console.error('[web] event chips failed', chipsError);
    }

    if (playingNow && startingStack) {
        const { error: snapError } = await supabase.from('stack_snapshots').insert({
            event_id: event.id, user_id: user.id, total_value: startingStack, chip_counts: [], notes: 'Starting stack', source: 'typed',
        });
        if (snapError) console.error('[web] starting stack failed', snapError);
    }

    revalidatePath('/tournaments');
    // A past result goes straight on to how it ended.
    redirect(form.get('past') === '1' ? `/tournaments/${event.id}/finish` : `/tournaments/${event.id}`);
}

/** Logs a typed stack, or edits a saved one when `snapshotId` is set. */
export async function saveStack(eventId: string, snapshotId: string | null, _: FormState, form: FormData): Promise<FormState> {
    const total = count(form, 'total');
    if (total == null) return fail('Enter your stack as a number of chips.', form);
    const fields = {
        total_value: total,
        big_blind: count(form, 'big_blind') || null,
        players_remaining: count(form, 'players_remaining') || null,
        total_players: count(form, 'total_players') || null,
        notes: text(form, 'notes') || null,
    };

    const { supabase, user } = await signedIn();
    const { error } = snapshotId
        ? await supabase.from('stack_snapshots').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', snapshotId)
        : await supabase.from('stack_snapshots').insert({ ...fields, event_id: eventId, user_id: user.id, chip_counts: [], source: 'typed' });
    if (error) {
        console.error('[web] save stack failed', error);
        return fail('Could not save the stack. Try again.', form);
    }

    revalidatePath(`/tournaments/${eventId}`);
    redirect(safeNextPath(text(form, 'back') || `/tournaments/${eventId}`));
}

export async function deleteStack(eventId: string, snapshotId: string): Promise<void> {
    const { supabase } = await signedIn();
    const { error } = await supabase.from('stack_snapshots').delete().eq('id', snapshotId);
    if (error) throw error;
    revalidatePath(`/tournaments/${eventId}`);
    redirect(`/tournaments/${eventId}`);
}

/**
 * Records how an event ended, as the mobile app's app/finish-event.tsx does: a
 * cash game's result follows from its cash-out, a tournament's is chosen, and
 * a bust also logs a final 0-chip stack so the chart ends where the event did.
 */
export async function finishEvent(eventId: string, _: FormState, form: FormData): Promise<FormState> {
    const { supabase, user } = await signedIn();
    const { data: event } = await supabase
        .from('events')
        .select('game_type, stack_snapshots(total_value, created_at)')
        .eq('id', eventId)
        .order('created_at', { referencedTable: 'stack_snapshots', ascending: true })
        .maybeSingle();
    if (!event) return fail('Tournament not found.', form);
    const cash = event.game_type === 'cash';

    const chosen = text(form, 'result') as EventResult;
    if (!cash && !RESULTS.includes(chosen)) return fail('Choose how it ended.', form);
    const busted = !cash && chosen === 'busted';
    const payout = busted ? 0 : count(form, 'payout');
    if (payout == null) return fail(cash ? 'Enter your cash-out, or 0.' : 'Enter your payout, or 0.', form);
    const result: EventResult = cash ? (payout > 0 ? 'cashed' : 'busted') : chosen;

    const { error } = await supabase
        .from('events')
        .update({
            result,
            finish_place: busted || cash ? null : count(form, 'finish_place') || null,
            payout,
            field_size: count(form, 'field_size') || null,
            finished_at: new Date().toISOString(),
        })
        .eq('id', eventId);
    if (error) {
        console.error('[web] finish event failed', error);
        return fail('Could not save the result. Try again.', form);
    }

    const snaps = (event.stack_snapshots ?? []) as { total_value: number }[];
    if (result === 'busted' && snaps[snaps.length - 1]?.total_value !== 0) {
        const { error: snapError } = await supabase.from('stack_snapshots').insert({
            event_id: eventId, user_id: user.id, total_value: 0, chip_counts: [], notes: 'Busted out', source: 'typed',
        });
        if (snapError) console.error('[web] final stack failed', snapError);
    }

    revalidatePath('/tournaments');
    redirect(`/tournaments/${eventId}`);
}

// ---- Called from client code -----------------------------------------------------

export type ActionResult = { error: string | null };

/** The session for actions that answer instead of redirecting (demo mode has none). */
async function session() {
    try {
        const supabase = await createClient();
        const { data: { user } } = await supabase.auth.getUser();
        return user ? { supabase, user } : null;
    } catch {
        return null;
    }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const whole = (n: unknown): number | null => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null);

/** What the count dialog confirms, in the shape app/chip-detail.tsx saves. */
export interface ScanSave {
    /** The capture id: names the photo's file and becomes the snapshot's id, as on the phone. */
    id: string;
    photoUrl: string;
    total: number;
    bigBlind: number | null;
    playersRemaining: number | null;
    totalPlayers: number | null;
    chipCounts: { chip_id: string; value: number; count: number; subtotal: number }[];
    aiTotal: number | null;
    aiChipCounts: { value: number; count: number }[];
    corrections: { value: number; ai_count: number; final_count: number; needs_review: boolean }[];
}

/**
 * Saves a counted stack photo. Like the phone it keeps the AI's answer next to
 * the confirmed one (ai_total, ai_chip_counts, count_correct, corrections) so
 * counting mistakes can be measured.
 */
export async function saveScannedStack(eventId: string, scan: ScanSave): Promise<ActionResult> {
    const total = whole(scan.total);
    if (total == null) return { error: 'Enter the stack as a number of chips.' };
    if (!UUID.test(scan.id)) return { error: 'Something went wrong with the photo. Count it again.' };
    if (!scan.photoUrl.startsWith('https://') || !scan.photoUrl.includes(`/chip-photos/${eventId}/snapshots/`)) {
        return { error: 'Something went wrong with the photo. Count it again.' };
    }
    const s = await session();
    if (!s) return { error: 'Sign in to save stacks.' };

    const chipCounts = (scan.chipCounts ?? []).filter((c) => whole(c.count) && whole(c.value) != null);
    const { error } = await s.supabase.from('stack_snapshots').insert({
        id: scan.id,
        event_id: eventId,
        user_id: s.user.id,
        total_value: total,
        chip_counts: chipCounts.length > 0 ? chipCounts : null,
        big_blind: whole(scan.bigBlind) || null,
        players_remaining: whole(scan.playersRemaining) || null,
        total_players: whole(scan.totalPlayers) || null,
        photo_url: scan.photoUrl,
        source: 'scan',
        ai_total: whole(scan.aiTotal),
        ai_chip_counts: scan.aiTotal != null ? scan.aiChipCounts : null,
        count_correct: scan.aiTotal != null ? scan.corrections.length === 0 : null,
        corrections: scan.corrections.length > 0 ? scan.corrections : null,
    });
    if (error) {
        console.error('[web] save scanned stack failed', error);
        return { error: 'Could not save the stack. Try again.' };
    }
    revalidatePath(`/tournaments/${eventId}`);
    revalidatePath('/tournaments');
    return { error: null };
}

/** A note on the event's timeline (event_moments, kind 'note'). */
export async function addNote(eventId: string, body: string): Promise<ActionResult> {
    const note = body.trim().slice(0, 2000);
    if (!note) return { error: 'Write the note first.' };
    const s = await session();
    if (!s) return { error: 'Sign in to add notes.' };
    const { error } = await s.supabase.from('event_moments').insert({ event_id: eventId, user_id: s.user.id, kind: 'note', body: note });
    if (error) {
        console.error('[web] add note failed', error);
        return { error: 'Could not add the note. Try again.' };
    }
    revalidatePath(`/tournaments/${eventId}`);
    return { error: null };
}

/**
 * A Stack story or Stack update was made (drawn and saved in the browser), for
 * the tournament's Post from today card, Home's Last 7 days and the Reels
 * library. `snapshotId` is the newest stack it showed; `stillId` names the row
 * and its image; `path` is where the browser uploaded it in the stills bucket
 * (lib/stills.ts), or null when that failed. The image is already saved, so a
 * failure here only leaves the row unticked; it's logged, not shown.
 */
export async function recordStill(eventId: string, kind: StillKind, snapshotId: string | null, stillId: string, path: string | null): Promise<ActionResult> {
    if (!UUID.test(eventId) || !UUID.test(stillId) || (kind !== 'stack_story' && kind !== 'stack_update') || (snapshotId != null && !UUID.test(snapshotId))) return { error: 'Unknown still.' };
    const s = await session();
    if (!s) return { error: 'Sign in to keep track of what you made.' };
    if (path != null && path !== stillPath(s.user.id, eventId, stillId)) return { error: 'Unknown still.' };
    const { error } = await s.supabase.from('event_stills').insert({ id: stillId, event_id: eventId, user_id: s.user.id, kind, snapshot_id: snapshotId, path });
    if (error) {
        console.error('[web] record still failed', error);
        return { error: 'Could not record it.' };
    }
    revalidatePath('/', 'layout'); // the tournament, Home's count and the library
    return { error: null };
}

/** Edit chips: removes the chips given by id and adds the new ones (value and colour name). */
export async function saveChips(eventId: string, change: { add: { value: number; colorName: string }[]; remove: string[] }): Promise<ActionResult> {
    const add = chipRows(JSON.stringify(change.add ?? []));
    const remove = (change.remove ?? []).filter((id) => typeof id === 'string' && id.length > 0);
    if (add.length === 0 && remove.length === 0) return { error: null };
    const s = await session();
    if (!s) return { error: 'Sign in to change chips.' };

    if (remove.length > 0) {
        const { error } = await s.supabase.from('event_chips').delete().eq('event_id', eventId).in('id', remove);
        if (error) {
            console.error('[web] remove chips failed', error);
            return { error: 'Could not remove the chips. Try again.' };
        }
    }
    if (add.length > 0) {
        const { error } = await s.supabase.from('event_chips').insert(
            add.map((c) => ({ event_id: eventId, value: c.value, color: null, color_name: c.color_name, photo_url: null })),
        );
        if (error) {
            console.error('[web] add chips failed', error);
            return { error: 'Could not add the chips. Try again.' };
        }
    }
    revalidatePath(`/tournaments/${eventId}`);
    return { error: null };
}
