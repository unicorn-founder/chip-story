// components/editor/data.ts
//
// Everything the editor draws from: the event with its chips and every stack
// in it, oldest first. Opened from a snapshot (story) or an event (chart and
// recap); either way the whole event is loaded so stickers can show deltas,
// the stack graph and averages. Screenshot builds use the demo fixtures.

import { formatDate, formatNumber, t } from '@/lib/i18n';
import { supabase } from '@/services/supabase';
import type { EventResult, GameType } from '@/services/events';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { demoEvent, demoSnapshot, demoSnapshotsFor } from '@/services/screenshot-fixtures';

export type EditorEvent = {
    id: string;
    name: string;
    location: string | null;
    date: string | null;
    currency: string | null;
    buy_in: number | null;
    starting_stack: number | null;
    game_type: GameType;
    field_size: number | null;
    result: EventResult | null;
    finish_place: number | null;
    payout: number | null;
    finished_at: string | null;
    event_chips: { id: string; value: number; color: string | null }[];
};

export type EditorSnap = {
    id: string;
    total_value: number;
    chip_counts: { chip_id: string; value: number; count: number }[] | null;
    created_at: string;
    photo_url: string | null;
    big_blind: number | null;
    players_remaining: number | null;
    total_players: number | null;
    notes: string | null;
};

export type EditorData = { event: EditorEvent; snapshots: EditorSnap[] };

const EVENT_COLUMNS = 'id, name, location, date, currency, buy_in, starting_stack, game_type, field_size, result, finish_place, payout, finished_at, event_chips(id, value, color)';
const SNAP_COLUMNS = 'id, total_value, chip_counts, created_at, photo_url, big_blind, players_remaining, total_players, notes';

export async function loadEditorData({ snapshotId, eventId }: { snapshotId?: string; eventId?: string }): Promise<EditorData> {
    if (SCREENSHOT_MODE) return demoData(snapshotId, eventId);

    let id = eventId;
    if (!id && snapshotId) {
        const { data, error } = await supabase.from('stack_snapshots').select('event_id').eq('id', snapshotId).single();
        if (error) throw error;
        id = data.event_id as string;
    }
    if (!id) throw new Error(t.editor.errors.nothingToEdit);

    const [ev, snaps] = await Promise.all([
        supabase.from('events').select(EVENT_COLUMNS).eq('id', id).single(),
        supabase.from('stack_snapshots').select(SNAP_COLUMNS).eq('event_id', id).order('created_at', { ascending: true }),
    ]);
    if (ev.error) throw ev.error;
    if (snaps.error) throw snaps.error;
    return { event: ev.data as unknown as EditorEvent, snapshots: (snaps.data ?? []) as EditorSnap[] };
}

function demoData(snapshotId?: string, eventId?: string): EditorData {
    const ev = demoEvent(eventId ?? demoSnapshot(snapshotId).event_id);
    return {
        event: {
            id: ev.id, name: ev.name, location: ev.location, date: ev.date, currency: ev.currency,
            buy_in: ev.buy_in, starting_stack: ev.starting_stack, game_type: 'tournament', field_size: 1850,
            result: null, finish_place: null, payout: null, finished_at: null,
            event_chips: ev.event_chips.map((c) => ({ id: c.id, value: c.value, color: c.color })),
        },
        snapshots: demoSnapshotsFor(ev.id),
    };
}

// ── Derived numbers ───────────────────────────────────────────────────

export function previous(data: EditorData, snap: EditorSnap): EditorSnap | null {
    const i = data.snapshots.findIndex((s) => s.id === snap.id);
    return i > 0 ? data.snapshots[i - 1] : null;
}

export function bigBlinds(snap: EditorSnap): number | null {
    return snap.big_blind ? snap.total_value / snap.big_blind : null;
}

export function averageStack(data: EditorData, snap: EditorSnap): number | null {
    const field = snap.total_players ?? data.event.field_size;
    if (!field || !snap.players_remaining || !data.event.starting_stack) return null;
    return (field * data.event.starting_stack) / snap.players_remaining;
}

/** The stack history up to and including `snap`, for graphs. */
export function historyTo(data: EditorData, snap: EditorSnap | null): number[] {
    const end = snap ? data.snapshots.findIndex((s) => s.id === snap.id) + 1 : data.snapshots.length;
    const values = data.snapshots.slice(0, end).map((s) => s.total_value);
    return data.event.starting_stack ? [data.event.starting_stack, ...values] : values;
}

export function dateRange(data: EditorData): string {
    const days = data.snapshots.map((s) => s.created_at.slice(0, 10));
    const first = days[0] ?? data.event.date;
    const last = days[days.length - 1] ?? first;
    if (!first) return '';
    const fmt = (d: string, opts: Intl.DateTimeFormatOptions) => formatDate(new Date(`${d}T12:00:00`), opts);
    const full: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
    if (first === last) return fmt(first, full);
    if (first.slice(0, 7) !== last.slice(0, 7)) return `${fmt(first, full)} – ${fmt(last, full)}`;
    // One month, written once: "Mar 3 – 5" where the month leads, "3–5 mars" / "3.–5. März" where the day does.
    const dayFirst = fmt(first, full).match(/^\d+\.?/);
    return dayFirst
        ? `${dayFirst[0]}–${fmt(last, full)}`
        : `${fmt(first, full)} – ${fmt(last, { day: 'numeric' })}`;
}

/** A finishing place in the app's language: 1st · 1. · 1.º · 1er. */
export function place(n: number): string {
    return `${formatNumber(n)}${t.editor.art.ordinalSuffix(n)}`;
}

export function daysPlayed(data: EditorData): number {
    return new Set(data.snapshots.map((s) => s.created_at.slice(0, 10))).size || 1;
}
